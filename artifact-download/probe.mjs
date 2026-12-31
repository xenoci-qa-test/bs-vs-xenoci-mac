import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

export const SIZES = Object.freeze({ 'download-100mb': 100_000_000, 'download-1gb': 1_000_000_000 });
export const TIMES = 10;
const PARALLEL_TIMES = 3;
export const PARTS = 4;
const ONE_DOWNLOAD_SECONDS = 1200;
const run = promisify(execFile);

export function rangesOf(bytes, parts) {
  const step = Math.ceil(bytes / parts);
  return Array.from({ length: parts }, (_, at) => [at * step, Math.min((at + 1) * step, bytes) - 1]);
}

async function curl(...args) {
  try {
    return (await run('curl', ['-sS', '--fail', '--max-time', String(ONE_DOWNLOAD_SECONDS), ...args])).stdout;
  } catch (error) {
    throw new Error(`curl ended with ${error.code}`);
  }
}

async function sha256(files) {
  const hash = createHash('sha256');
  for (const file of files) await pipeline(createReadStream(file), hash, { end: false });
  return hash.digest('hex');
}

async function signedUrl({ api, token, artifact }) {
  const url = await curl('-o', '/dev/null', '-w', '%{redirect_url}', '-H', `authorization: Bearer ${token}`, `${api}/actions/artifacts/${artifact.id}/zip`);
  if (!url) throw new Error('GitHub gave no download address');
  return url;
}

export async function download(from, { folder, parts }) {
  const url = await signedUrl(from);
  const files = Array.from({ length: parts }, (_, at) => join(folder, `part-${at}`));
  const ranges = rangesOf(from.artifact.size_in_bytes, parts);
  const began = performance.now();
  await Promise.all(files.map((file, at) => curl('-o', file, ...(parts > 1 ? ['-r', ranges[at].join('-')] : []), url)));
  const seconds = (performance.now() - began) / 1000;
  const sizes = await Promise.all(files.map(async (file) => {
    const opened = await open(file);
    try {
      return (await opened.stat()).size;
    } finally {
      await opened.close();
    }
  }));
  return { host: new URL(url).host, bytes: sizes.reduce((sum, size) => sum + size, 0), seconds, sha256: await sha256(files), parts };
}

async function main(env) {
  const { INPUT_SOURCE: source, INPUT_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_API_URL: github } = env;
  const api = `${github}/repos/${repository}`;
  const { artifacts } = JSON.parse(await curl('-H', `authorization: Bearer ${token}`, `${api}/actions/runs/${source}/artifacts`));
  const folder = await mkdtemp(join(tmpdir(), 'artifact-download-'));
  try {
    for (const name of Object.keys(SIZES)) {
      const artifact = artifacts.find((one) => one.name === name);
      if (!artifact) throw new Error(`run ${source} has no artifact ${name}`);
      const plan = [...Array(TIMES).fill(1), ...Array(PARALLEL_TIMES).fill(PARTS)];
      for (const parts of plan) {
        const got = await download({ api, token, artifact }, { folder, parts });
        console.log(`ARTIFACT_DOWNLOAD ${JSON.stringify({ name, size: artifact.size_in_bytes, proxied: Boolean(env.HTTPS_PROXY || env.https_proxy), ...got })}`);
      }
    }
  } finally {
    await rm(folder, { recursive: true });
  }
}

if (process.env.INPUT_SOURCE) await main(process.env);
