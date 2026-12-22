import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const st = async (f) => { const s = await fs.lstat(f, { bigint: true }); return [s.mtimeNs, s.ctimeNs, s.atimeNs]; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const root = '/tmp/ctime-probe'; await fs.rm(root, { recursive: true, force: true }); await fs.mkdir(root + '/d/Versions/A', { recursive: true });
const show = (label, a, b) => console.log('X100C', label, 'mtime', a[0] === b[0] ? 'same' : 'MOVED', 'ctime', a[1] === b[1] ? 'same' : 'MOVED', 'atime', a[2] === b[2] ? 'same' : 'MOVED');
const past = Date.now() / 1000 - 5000;
const actions = {
  nothing: async () => {}, read: async (f) => { await fs.readFile(f); }, clone: async (f) => execFileSync('cp', ['-c', f, f + '.clone']), copy: async (f) => execFileSync('cp', ['-p', f, f + '.copy']),
  ditto: async (f) => execFileSync('ditto', [f, f + '.ditto']), hardlink: async (f) => fs.link(f, f + '.hard'), rsync: async (f) => execFileSync('rsync', ['-a', f, f + '.rs']), clang: async (f) => execFileSync('xcrun', ['clang', '-x', 'objective-c', '-fsyntax-only', f]), mmapped: async (f) => execFileSync('grep', ['-c', 'x', f]),
};
for (const atime of ['past', 'now']) for (const [name, act] of Object.entries(actions)) {
  const f = root + '/' + name + atime + '.m'; await fs.writeFile(f, 'int x;\n'.repeat(4000).replace(/x;/g, () => 'x' + Math.random().toString(36).slice(2, 9) + ';'));
  await fs.utimes(f, atime === 'past' ? past : Date.now() / 1000, past); const a = await st(f); await wait(300); await act(f); await wait(1500); show('file atime=' + atime + ' ' + name, a, await st(f));
}
await fs.writeFile(root + '/d/Versions/A/h', 'x'); await fs.symlink('Versions/A', root + '/d/L'); const l = root + '/d/L';
for (const [name, act] of Object.entries({ nothing: async () => {}, readlink: async () => { await fs.readlink(l); }, realpath: async () => { await fs.realpath(l); }, through: async () => { await fs.readFile(l + '/h'); }, copy: async () => execFileSync('ditto', [root + '/d', root + '/e']) })) { const a = await st(l); await wait(300); await act(); await wait(1500); show('link ' + name, a, await st(l)); }
