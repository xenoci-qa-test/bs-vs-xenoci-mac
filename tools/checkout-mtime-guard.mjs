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
const LINK = 'link';
const UNTRACKED = 'untracked';
const OUTPUT = 'output';
const BUILD_OUTPUT = /(?:^|\/)(?:\.build|[^/]+\.noindex|Build\/Products)\//;
const SCRIPT_IN_PACKAGE = /(?:^|\/)node_modules\/.*\.(?:[cm]?[jt]sx?|map|md|flow)$/;
const folderKeys = (files) => {
  const folders = new Set();
  for (const file of files) for (let dir = path.dirname(file); dir !== '.'; dir = path.dirname(dir)) folders.add(`${dir}/`);
  return folders;
};
const sourceKind = (st, mode) => (mode === FOLDER ? st?.isDirectory() : mode === LINK ? st?.isSymbolicLink() : st?.isFile()) === true;
const linkTarget = async (top, file) => {
  const real = await fsPromises.realpath(file).catch(() => null);
  return { real: real && path.relative(top, real), folder: real !== null && (await fsPromises.stat(real)).isDirectory(), text: await fsPromises.readlink(file) };
};
const sourceId = async (top, rel, mode, size) => {
  const file = path.join(top, rel);
  if (mode === LINK) return JSON.stringify(await linkTarget(top, file));
  if (mode === FOLDER) {
    const entries = await Promise.all((await fsPromises.readdir(file, { withFileTypes: true })).map(async (e) => (e.isSymbolicLink() ? `l${e.name}\n${await fsPromises.readlink(path.join(file, e.name))}` : `${e.isDirectory() ? 'd' : 'f'}${e.name}`)));
    return createHash('sha256').update(entries.sort().join('\0')).digest('hex');
  }
  const hash = createHash('sha256').update(`${mode} ${size}\0`);
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
};
const newTime = (id, ms) => Math.floor(ms) + Number.parseInt(id.slice(0, 8), 16) % 1000 / 1000;
const eachSource = async (names, visit) => {
  const queue = names.values();
  await Promise.all(Array.from({ length: SOURCE_WORKERS }, async () => { for (const name of queue) await visit(name); }));
};
async function trackedFiles(top) {
  const modes = new Map();
  for (const record of splitNul(await defaultRun('git', ['-C', top, 'ls-files', '-s', '-z']))) {
    const match = /^([0-7]{6}) [0-9a-f]{40,64} \d\t(.+)$/s.exec(record);
    if (match) modes.set(match[2], match[1]);
  }
  const linked = [];
  await eachSource([...folderKeys([...modes.keys()])], async (folder) => {
    if ((await fsPromises.lstat(path.join(top, folder.slice(0, -1))).catch(() => null))?.isSymbolicLink()) linked.push(folder);
  });
  for (const file of modes.keys()) if (linked.some((folder) => file.startsWith(folder))) modes.delete(file);
  for (const folder of linked) if (!linked.some((outer) => outer !== folder && folder.startsWith(outer))) modes.set(folder.slice(0, -1), LINK);
  return modes;
}
async function untrackedFiles(top) {
  const tracked = await trackedFiles(top), modes = new Map();
  for (let folders = ['']; folders.length;) {
    const inside = [];
    await eachSource(folders, async (folder) => {
      for (const entry of await fsPromises.readdir(path.join(top, folder), { withFileTypes: true }).catch(() => [])) {
        const rel = folder + entry.name;
        if (entry.name === '.git') continue;
        if (entry.isSymbolicLink()) modes.set(rel, LINK);
        else if (entry.isDirectory()) inside.push(`${rel}/`);
        else if (entry.isFile() && !tracked.has(rel) && !SCRIPT_IN_PACKAGE.test(rel)) modes.set(rel, BUILD_OUTPUT.test(rel) ? OUTPUT : UNTRACKED);
      }
    });
    folders = inside;
  }
  return modes;
}
const stampOf = (st) => `${st.mtimeNs} ${st.ctimeNs}`;
const setTime = async (file, ms) => {
  await fsPromises.utimes(file, ms / 1000, ms / 1000);
  return stampOf(await fsPromises.lstat(file, { bigint: true }));
};

export async function applySourceTimes({ top, previous = {}, savedAtMs = 0, untracked = false, noted = {}, notedElsewhere = {} }) {
  const modes = await (untracked ? untrackedFiles : trackedFiles)(top);
  for (const folder of folderKeys([...modes.keys()])) if (!untracked || !BUILD_OUTPUT.test(folder)) modes.set(folder, FOLDER);
  const sameAsSaved = (rel, id) => Object.hasOwn(previous, rel) && previous[rel][0] === id;
  const sources = {}, movedTo = new Set(), inodes = new Map(), notedMs = new Map();
  let folderMoved = false, reused = 0;
  const inodeOf = (st) => `${st.dev} ${st.ino}`;
  const earlier = [...Object.entries(noted).filter(([rel]) => !modes.has(rel)).map(([rel, [, ms]]) => [path.join(top, rel), ms]), ...Object.entries(notedElsewhere).flatMap(([other, files]) => Object.entries(files).map(([rel, [, ms]]) => [path.join(other, rel), ms]))];
  await eachSource(earlier, async ([file, ms]) => {
    const st = await fsPromises.lstat(file, { bigint: true }).catch(() => null);
    if (st?.isFile()) notedMs.set(inodeOf(st), ms);
  });
  await eachSource([...modes.keys()], async (rel) => {
    const st = await fsPromises.lstat(path.join(top, rel), { bigint: true }).catch(() => null);
    const mode = st?.isSymbolicLink() ? LINK : modes.get(rel);
    if (!sourceKind(st, mode) || (mode === OUTPUT && st.nlink === 1n)) return;
    if (mode !== LINK) {
      inodes.set(inodeOf(st), [...inodes.get(inodeOf(st)) ?? [], { rel, mode, st }]);
      return;
    }
    const id = await sourceId(top, rel, mode).catch(() => null);
    if (!id) return;
    sources[rel] = [id, 0, stampOf(st), mode];
    if (sameAsSaved(rel, id)) return;
    const { real, folder } = JSON.parse(id);
    if (real && BUILD_OUTPUT.test(`${real}/`)) return;
    if (folder) folderMoved = true;
    else if (real) movedTo.add(real);
  });
  const mayBeOld = (rel) => folderMoved || movedTo.has(rel);
  await eachSource([...inodes.keys()], async (inode) => {
    const paths = inodes.get(inode);
    if (paths.every(({ mode }) => mode === OUTPUT)) return;
    for (const entry of paths) entry.id = await sourceId(top, entry.rel, entry.mode, entry.st.size).catch(() => null);
    const known = paths.every(({ rel, id }) => id && !mayBeOld(rel) && sameAsSaved(rel, id) && (notedMs.get(inode) ?? previous[rel][1]) === previous[rel][1]);
    const ms = Math.max(...paths.map(({ rel, id, st }) => (known ? previous[rel][1] : newTime(id ?? '0', Math.max(Number(st.mtimeMs), savedAtMs + 1)))));
    const stamp = await setTime(path.join(top, paths[0].rel), ms).catch(() => null);
    if (!stamp) return;
    for (const { rel, id, mode } of paths) {
      if (id) sources[rel] = [id, ms, stamp, mode];
      if (known && mode !== FOLDER) reused++;
    }
  });
  await eachSource(Object.keys(noted), async (rel) => {
    const [id, ms, stamp, mode] = noted[rel];
    if (Object.hasOwn(sources, rel) || mode === LINK || !mayBeOld(rel) || previous[rel]?.[1] !== ms) return;
    const file = path.join(top, rel), st = await fsPromises.lstat(file, { bigint: true }).catch(() => null);
    if (!st || stampOf(st) !== stamp) return;
    const fresh = newTime(id, Date.now());
    sources[rel] = [id, fresh, await setTime(file, fresh), mode];
  });
  await eachSource(Object.keys(notedElsewhere).flatMap((other) => Object.keys(notedElsewhere[other]).map((rel) => path.join(other, rel))), async (file) => {
    if (!mayBeOld(path.relative(top, file)) || Object.hasOwn(sources, path.relative(top, file))) return;
    if ((await fsPromises.lstat(file).catch(() => null))?.isFile()) await setTime(file, Date.now());
  });
  return { sources, reused };
}

export async function releaseSourceTimes(top, sources, { untrackedOnly = false } = {}) {
  const now = Date.now();
  const tracked = Object.keys(sources).filter((rel) => ![FOLDER, LINK, UNTRACKED, OUTPUT].includes(sources[rel][3]));
  const kept = untrackedOnly ? new Set([...tracked, ...folderKeys(tracked)]) : new Set();
  await eachSource(Object.keys(sources).filter((rel) => !kept.has(rel)), async (rel) => {
    const file = path.join(top, rel);
    if (sources[rel][3] !== LINK && sourceKind(await fsPromises.lstat(file).catch(() => null), sources[rel][3])) await setTime(file, now);
  });
}

let remade = 0;
export async function untouchedSources(top, sources) {
  const kept = [];
  await eachSource(Object.keys(sources), async (rel) => {
    const [id, ms, stamp, mode] = sources[rel];
    const file = path.join(top, rel);
    const st = await fsPromises.lstat(file, { bigint: true }).catch(() => null);
    if (!sourceKind(st, mode)) return;
    if (stampOf(st) !== stamp && mode !== LINK) { if (mode === FOLDER || !process.env.KEEP_REMADE) return; if (await sourceId(top, rel, mode, st.size).catch(() => null) === id) { kept.push([rel, [id, Number(st.mtimeNs) / 1e6]]); remade++; } return; }
    if (await sourceId(top, rel, mode, st.size).catch(() => null) === id) kept.push([rel, [id, ms]]);
  });
  console.log('X100T remade files kept', remade);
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
