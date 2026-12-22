import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const defaultRun = async (command, args, { timeout = 120000 } = {}) => (await exec(command, args, { timeout, maxBuffer: 64 * 1024 * 1024 })).stdout;

export const WORKSPACE_PATH_CHANGED = 'workspace_path_changed';
export const RECOMPILE_RATIO_EXCEEDED = 'recompile_ratio_exceeded';
export const RECOMPILE_MIN_SOURCE_FILES = 10;
export const RECOMPILE_RATIO_THRESHOLD = 0.8;
const SOURCE_WORKERS = 16;
const DEPENDENCY_FOLDERS = new Set(['node_modules', '.npm', '.yarn', '.pnpm-store', 'Pods', 'CocoaPods', '.cocoapods', 'SourcePackages', 'org.swift.swiftpm', '.gem', '.bundle', '.pub-cache', '.gradle', 'Homebrew']);

const splitNul = (value) => String(value ?? '').split('\0').filter(Boolean);

const FOLDER = 'folder';
const UNTRACKED = 'untracked';
const NEVER_COMPILED = /(?:^|\/)(?:\.build|[^/]+\.noindex|Build\/Products)\/|(?:^|\/)node_modules\/.*\.(?:[cm]?[jt]sx?|map|md|flow)$/;
const trackedFiles = async (top) => splitNul(await defaultRun('git', ['-C', top, 'ls-files', '-s', '-z'])).flatMap((record) => {
  const match = /^(100644|100755) [0-9a-f]{40,64} 0\t(.+)$/s.exec(record);
  return match ? [[match[2], match[1]]] : [];
});
const untrackedFiles = async (top) => splitNul(await defaultRun('git', ['-C', top, 'ls-files', '-o', '-z'])).filter((file) => !file.endsWith('/') && !NEVER_COMPILED.test(file)).map((file) => [file, UNTRACKED]);
const folderKeys = (files) => {
  const folders = new Set();
  for (const file of files) for (let dir = path.dirname(file); dir !== '.'; dir = path.dirname(dir)) folders.add(`${dir}/`);
  return folders;
};
const sourceKind = (st, mode) => (mode === FOLDER ? st?.isDirectory() : st?.isFile()) === true;
const sourceId = async (file, mode, size) => {
  if (mode === FOLDER) {
    const entries = (await fsPromises.readdir(file, { withFileTypes: true })).map((e) => `${e.isDirectory() ? 'd' : e.isSymbolicLink() ? 'l' : 'f'}${e.name}`);
    return createHash('sha256').update(entries.sort().join('\0')).digest('hex');
  }
  const hash = createHash('sha256').update(`${mode} ${size}\0`);
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
};
const eachSource = async (names, visit) => {
  const queue = names.values();
  await Promise.all(Array.from({ length: SOURCE_WORKERS }, async () => { for (const name of queue) await visit(name); }));
};
const stampOf = (st) => `${st.mtimeNs} ${st.ctimeNs}`;
const setTime = async (file, ms) => {
  await fsPromises.utimes(file, ms / 1000, ms / 1000);
  return stampOf(await fsPromises.lstat(file, { bigint: true }));
};

export async function applySourceTimes({ top, previous = {}, savedAtMs = 0, untracked = false }) {
  const modes = new Map(await (untracked ? untrackedFiles : trackedFiles)(top));
  for (const folder of folderKeys([...modes.keys()])) modes.set(folder, FOLDER);
  const sources = {};
  let reused = 0;
  await eachSource([...modes.keys()], async (rel) => {
    const file = path.join(top, rel);
    const st = await fsPromises.lstat(file).catch(() => null);
    if (!sourceKind(st, modes.get(rel))) return;
    const id = await sourceId(file, modes.get(rel), st.size).catch(() => null);
    if (!id) return;
    const known = Object.hasOwn(previous, rel) && previous[rel][0] === id;
    const ms = known ? previous[rel][1] : Math.max(Math.floor(st.mtimeMs), savedAtMs + 1);
    const stamp = await setTime(file, ms).catch(() => null);
    if (!stamp) return;
    sources[rel] = [id, ms, stamp, modes.get(rel)];
    if (known && modes.get(rel) !== FOLDER) reused++;
  });
  return { sources, reused };
}

export async function releaseSourceTimes(top, sources) {
  const now = Date.now();
  await eachSource(Object.keys(sources), async (rel) => {
    const file = path.join(top, rel);
    if (sourceKind(await fsPromises.lstat(file).catch(() => null), sources[rel][3])) await setTime(file, now);
  });
}

export async function untouchedSources(top, sources) {
  const kept = [];
  await eachSource(Object.keys(sources), async (rel) => {
    const [id, ms, stamp, mode] = sources[rel];
    const file = path.join(top, rel);
    const st = await fsPromises.lstat(file, { bigint: true }).catch(() => null);
    if (!sourceKind(st, mode) || stampOf(st) !== stamp) return;
    if (await sourceId(file, mode, st.size).catch(() => null) === id) kept.push([rel, [id, ms]]);
  });
  return Object.fromEntries(kept.sort(([x], [y]) => (x < y ? -1 : 1)));
}

export function mayHoldBuildOutputs(paths) {
  const listed = String(paths ?? '').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('!'));
  return listed.length === 0 || listed.some((line) => !line.split('/').some((part) => DEPENDENCY_FOLDERS.has(part)));
}

const normalizePathText = (value) => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '') || '/';
};

export function detectCacheInvalidation({ cacheHit, compiledFiles, totalSourceFiles, workspacePath, prevWorkspacePath } = {}) {
  if (cacheHit !== true) return { invalidated: false, reasons: [], cause: null, guidance: null };
  const current = normalizePathText(workspacePath);
  const previous = normalizePathText(prevWorkspacePath);
  const pathChanged = Boolean(current && previous && current !== previous);
  const total = Number(totalSourceFiles);
  const compiled = Number(compiledFiles);
  const ratioExceeded = Number.isFinite(total) && Number.isFinite(compiled) && total >= RECOMPILE_MIN_SOURCE_FILES && compiled >= 0 && compiled / total >= RECOMPILE_RATIO_THRESHOLD;
  const reasons = [];
  const causes = [];
  const guides = [];
  if (pathChanged) {
    reasons.push(WORKSPACE_PATH_CHANGED);
    causes.push('The working folder path differs from the previous build.');
    guides.push('Use the same working folder path as the previous build and build again.');
  }
  if (ratioExceeded) {
    reasons.push(RECOMPILE_RATIO_EXCEEDED);
    causes.push('Most source files were compiled again after a cache hit.');
    guides.push('Check that the Xcode version and build settings match the previous build, then save the build cache again.');
  }
  return {
    invalidated: reasons.length > 0,
    reasons,
    cause: causes.length ? causes.join(' ') : null,
    guidance: guides.length ? guides.join(' ') : null,
  };
}

const normalizeVersionToken = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/(\d+(?:\.\d+)*)/);
  return match ? match[0] : null;
};

const normalizeKeyToken = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const token = String(value).trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return token || null;
};

const normalizeXcodeBuild = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const stripped = String(value).trim().replace(/^build\s+version\s+/i, '');
  return normalizeKeyToken(stripped);
};

const normalizeOsMajor = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/\d+/);
  return match ? String(Number.parseInt(match[0], 10)) : null;
};

export function buildXcodeCacheKeyMeta({ xcodeVersion, xcodeBuild, arch, osMajor } = {}) {
  const version = normalizeVersionToken(xcodeVersion);
  const build = normalizeXcodeBuild(xcodeBuild);
  const architecture = normalizeKeyToken(arch);
  const os = normalizeOsMajor(osMajor);
  const complete = Boolean(version && build && architecture && os);
  return {
    keySuffix: complete ? `xcode-${version}-build-${build}-${architecture}-macos${os}` : null,
    complete,
    xcodeVersion: version,
    xcodeBuild: build,
    arch: architecture,
    osMajor: os,
  };
}
