// Writes down every sound file of a folder, in every way the API offers: node tests/real/samples.mjs <address with /v1> <key> <model> <folder or files...>
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

const [, , address, key, model, ...given] = process.argv;
const files = given.flatMap((g) => (statSync(g).isDirectory() ? readdirSync(g).map((n) => join(g, n)) : [g])).filter((f) => /\.(wav|mp3|flac|ogg|webm|mp4|m4a)$/i.test(f));
const send = async (file, fields = {}) => {
  const form = new FormData();
  form.append('model', model);
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append('file', new Blob([readFileSync(file)]), basename(file));
  const began = performance.now();
  const answer = await fetch(`${address}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
  return { status: answer.status, text: await answer.text(), ms: Math.round(performance.now() - began), type: answer.headers.get('content-type') };
};
for (const file of files) {
  const { status, text, ms } = await send(file, { response_format: 'verbose_json' });
  const said = JSON.parse(text);
  if (status === 200) console.log(`${basename(file)}: ${said.language}, ${said.duration.toFixed(1)} s in ${ms} ms, ${said.segments.length} parts\n   ${said.text.slice(0, 260)}`);
  else {
    const plain = await send(file);
    console.log(`${basename(file)}: ${plain.status} in ${plain.ms} ms\n   ${plain.text.slice(0, 260)}`);
  }
}
