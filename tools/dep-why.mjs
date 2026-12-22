import fs from 'node:fs/promises';
import path from 'node:path';
const [mode, top, label] = process.argv.slice(2);
const local = JSON.parse(await fs.readFile('/tmp/local.json', 'utf8'));
const kind = (rel) => { const p = rel.split('/'); const i = p.findIndex((x) => ['node_modules', 'Pods', 'build'].includes(x)); return i < 0 ? 'other' : p.slice(0, i + 1).join('/'); };
const tally = {}, sample = {};
const add = (why, rel, extra) => { const key = why + ' ' + kind(rel); tally[key] = (tally[key] ?? 0) + 1; (sample[key] ??= []).length < 2 && sample[key].push(rel + ' ' + (extra ?? '')); };
if (mode === 'stamps') for (const [rel, [id, ms, stamp, m]] of Object.entries(local)) {
  const st = await fs.lstat(path.join(top, rel), { bigint: true }).catch(() => null);
  if (!st) { add('gone', rel); continue; }
  const [mt, ct] = stamp.split(' ');
  add((m === 'folder' ? 'folder ' : m === 'link' ? 'link ' : 'file ') + (String(st.mtimeNs) === mt ? '' : 'mtime-moved ') + (String(st.ctimeNs) === ct ? 'ctime-same' : 'ctime-moved'), rel, stamp + ' now ' + st.mtimeNs + ' ' + st.ctimeNs + ' nlink ' + st.nlink);
}
else { const saved = JSON.parse(await fs.readFile('/tmp/saved.json', 'utf8')).tops;
  for (const [rel, [id, ms, , m]] of Object.entries(local)) add((m === 'folder' ? 'folder ' : m === 'link' ? 'link ' : 'file ') + (!saved[rel] ? 'not-saved' : saved[rel][0] !== id ? 'other-content' : saved[rel][1] !== ms ? 'same-content-new-time' : 'kept'), rel);
}
for (const [k, n] of Object.entries(tally).sort()) console.log('X100W', label, k, n, n > 5 ? JSON.stringify(sample[k][0]) : JSON.stringify(sample[k]));
