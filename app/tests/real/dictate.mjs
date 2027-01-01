// The whole way of the dictation with a real speech model, without keys, microphone or typing into a window:
// a stand-in for the key listener sends a recording as it would come from the microphone, and writes down what would be typed.
// Node.js alone cannot read the code of the dictation, so it is packed first: npx rolldown tests/real/dictate.mjs --platform node --format esm -o dictate.bundle.mjs
// node dictate.bundle.mjs <address of the page> <page key> <address with /v1> <key> <model id> <its name in the API> <recording.wav> <words, with commas>
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Dictation } from '../../bridge/dictation.ts';

const [page, key, api, apiKey, id, name, file, words] = process.argv.slice(2);
const call = async (what, ...args) => { const r = await fetch(`${page}/app/call/${what}`, { method: 'POST', headers: { 'x-lomodo-page': key, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const j = await r.json(); if (!r.ok) throw new Error(j.error.message); return j.result; };
const folder = mkdtempSync(join(tmpdir(), 'dictate-'));
const wav = readFileSync(file);
const [rate, at] = [wav.readUInt32LE(24), wav.indexOf('data') + 8];
const given = Float32Array.from({ length: (wav.length - at) >> 1 }, (_, i) => wav.readInt16LE(at + 2 * i));
// The listener sends 16,000 samples in a second, and somebody breathes before letting go.
const sound = Int16Array.from({ length: Math.floor((given.length / rate) * 16_000) + 16_000 }, (_, i) => given[Math.floor((i * rate) / 16_000)] ?? 0);
writeFileSync(join(folder, 'sound.raw'), new Uint8Array(sound.buffer));
writeFileSync(join(folder, 'keys.mjs'), `
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const sound = readFileSync(${JSON.stringify(join(folder, 'sound.raw'))});
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let ready; const loaded = new Promise((done) => { ready = done; });
createInterface({ input: process.stdin }).on('line', (line) => { appendFileSync(${JSON.stringify(join(folder, 'said.txt'))}, Date.now() + ' ' + line + '\\n'); if (line === 'ready') ready(); });
await loaded;
process.stdout.write('begin\\n');
if (process.argv[2] === 'live') process.stdout.write('free\\n');
const size = 16000;
for (let i = 0; i < sound.length; i += size) { await wait(500); const part = sound.subarray(i, i + size); process.stdout.write('part ' + part.length + '\\n'); process.stdout.write(part); }
process.stdout.write('sound 0\\n');
setInterval(() => {}, 1000);
`);
let loaded = null;
let failed = 0;
for (const way of ['held', 'live']) {
  writeFileSync(join(folder, 'said.txt'), '');
  const dictation = new Dictation({
    settings: () => ({ dictation: true, dictationKeys: 'ctrl+win', dictationModel: id, dictationLanguage: 'en', accent: '', iconAccent: '', season: '' }),
    models: () => [{ id, name, short: name, transcribes: true, whisper: true }],
    current: () => loaded, loaded: () => loaded, busy: () => false,
    load: async () => { await call('load', id); loaded = id; }, leave: async () => {},
    async transcribe(part, language, before) {
      const form = new FormData();
      form.set('file', new Blob([part], { type: 'audio/wav' }), 'speech.wav');
      form.set('model', name);
      form.set('language', language);
      if (before) form.set('prompt', before);
      const answer = await (await fetch(`${api}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form })).json();
      if (answer.error) throw new Error(answer.error.message);
      return answer.text;
    },
  }, () => [process.execPath, join(folder, 'keys.mjs'), way]);
  dictation.follow();
  const lines = () => readFileSync(join(folder, 'said.txt'), 'utf8').split('\n').map((l) => l.replace(/^\d+ /, ''));
  const end = Date.now() + 90_000;
  const over = (l) => (way === 'held' ? l.startsWith('type ') : l === 'hide') || (l.startsWith('show ') && /failed|Nothing/i.test(l));
  while (!lines().some(over) && Date.now() < end) await new Promise((done) => setTimeout(done, 100));
  const typed = lines().filter((l) => l.startsWith('type ')).map((l) => l.slice(5));
  const all = typed.join(' ');
  const missing = words.split(',').filter((w) => !all.toLowerCase().includes(w));
  if (missing.length) failed++;
  console.log(missing.length ? 'FAIL' : 'ok  ', way, JSON.stringify(typed), missing.length ? `missing ${missing}; ${lines().filter((l) => l.startsWith('show ')).join(' / ')}` : '');
  dictation.close();
}
rmSync(folder, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
