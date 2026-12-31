// Asks the helper of the app to write down recordings with TinyASR, without the app:
// node tests/real/tiny.mjs <folder of the packs> <folder of the common files> <sound.wav or sound.wav=language> ...
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

const [folder, common, ...sounds] = process.argv.slice(2);
const helper = resolve(import.meta.dirname, '../../../core/target', process.env.RELEASE ? 'release/cli.exe' : 'debug/cli.exe');
const port = await new Promise((done) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => done(p)); }); });
const first = process.env.PACK ?? readdirSync(folder).find((n) => n.endsWith('.tzf.gz'));
const began = performance.now();
const child = spawn(helper, ['--hear', String(port), 'key', common, join(folder, first)], { stdio: ['ignore', 'inherit', 'inherit'] });
try {
  for (let i = 0; i < 100; i++) { if ((await fetch(`http://127.0.0.1:${port}/key/health`).catch(() => null))?.ok) break; await new Promise((r) => setTimeout(r, 50)); }
  console.log(`ready after ${Math.round(performance.now() - began)} ms with ${first}`);
  for (const one of sounds) {
    const [file, language = ''] = one.split('=');
    const form = new FormData();
    form.set('file', new Blob([readFileSync(file)], { type: 'audio/wav' }), 'a.wav');
    if (language) form.set('language', language);
    const from = performance.now();
    const answer = await fetch(`http://127.0.0.1:${port}/key/inference`, { method: 'POST', body: form });
    const said = await answer.json();
    console.log(`${file.split(/[\\/]/).at(-1)}: ${answer.status} ${said.language ?? ''} ${said.duration?.toFixed(1) ?? ''} s in ${Math.round(performance.now() - from)} ms: ${said.text ?? said.error}`);
    if (process.env.TIMES) for (const s of said.segments) console.log(`   ${s.start} - ${s.end} ${s.text}`);
  }
} finally { child.kill(); }
