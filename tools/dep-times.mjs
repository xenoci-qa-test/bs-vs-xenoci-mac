import fs from 'node:fs/promises';
import { applySourceTimes, untouchedSources } from './checkout-mtime-guard.mjs';
const [mode, top] = process.argv.slice(2), at = Date.now();
const saved = JSON.parse(await fs.readFile('/tmp/saved.json', 'utf8').catch(() => 'null'));
if (mode === 'apply') {
  const all = {}; let reused = 0;
  for (const untracked of [false, true]) { const r = await applySourceTimes({ top, previous: saved?.tops ?? {}, savedAtMs: saved?.savedAtMs, untracked, noted: all }); Object.assign(all, r.sources); reused += r.reused; }
  await fs.writeFile('/tmp/local.json', JSON.stringify(all));
  console.log('X100T apply files', Object.keys(all).length, 'reused', reused, 'ms', Date.now() - at);
} else {
  const tops = await untouchedSources(top, JSON.parse(await fs.readFile('/tmp/local.json', 'utf8')));
  const text = JSON.stringify({ savedAtMs: Date.now(), tops });
  await fs.writeFile('/tmp/saved.json', text);
  console.log('X100T finish kept', Object.keys(tops).length, 'bytes', text.length, 'ms', Date.now() - at);
}
