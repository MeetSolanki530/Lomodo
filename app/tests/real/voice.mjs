// Speaks different texts with the real model through the public API, then listens to the result:
// node tests/real/voice.mjs <model id> [app address]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [id, url = 'http://127.0.0.1:5173'] = process.argv.slice(2);
const call = async (name, ...args) => {
  const r = await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json();
  if (r.error) throw new Error(JSON.stringify(r.error));
  return r.result;
};
const words = (text) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).filter(Boolean);
const result = { id, date: new Date().toISOString(), voice: {}, image: {} };
const settings = await call('settings');
const api = `http://127.0.0.1:${settings.port}/v1`;
const headers = { Authorization: `Bearer ${settings.key}` };
const post = (path, body) => fetch(api + path, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
const problem = async (r) => ({ status: r.status, error: (await r.text()).slice(0, 200) });
async function speak(name, body) {
  const began = Date.now();
  const r = await post('/audio/speech', { model: id, response_format: 'wav', ...body });
  if (!r.ok) return void (result.voice[name] = await problem(r));
  const wav = Buffer.from(await r.arrayBuffer());
  const seconds = (Date.now() - began) / 1000;
  const form = new FormData();
  form.append('model', id);
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'a.wav');
  const heard = (await (await fetch(`${api}/audio/transcriptions`, { method: 'POST', headers, body: form })).json()).text ?? '';
  const wanted = words(body.input);
  const got = words(heard);
  writeFileSync(`tests/real/results/voice-${name}.wav`, wav);
  result.voice[name] = {
    type: r.headers.get('content-type'), header: wav.toString('latin1', 0, 4), bytes: wav.length, audioSeconds: +((wav.length - 44) / wav.readUInt32LE(28)).toFixed(1), seconds,
    wordsHeard: `${wanted.filter((w) => got.includes(w)).length}/${wanted.length}`, heard,
  };
}
try {
  await call('load', id);
  for (let i = 0; i < 60 && !(await fetch(`${api}/models`, { headers }).catch(() => ({}))).ok; i++) await new Promise((r) => setTimeout(r, 1000));
  await speak('short', { input: 'Good morning.' });
  await speak('question', { input: 'Can you hear me clearly, or should I speak louder?' });
  await speak('numbers', { input: 'The train leaves at 7:45 and costs 23 dollars.' });
  await speak('long', { input: 'The river rises in the hills north of the town. It runs past two old mills and a stone bridge. In spring the water is high, and the fields beside it flood. By summer it is shallow enough to cross on foot.' });
  await speak('openai-voice', { input: 'This request uses a voice name from OpenAI.', voice: 'alloy' });
  await speak('spanish', { input: 'Buenos días, ¿dónde está la estación?' });
  await speak('mp3', { input: 'Good morning.', response_format: 'mp3' });
  await speak('empty', { input: '' });
  // Is there any way to get an image from this model?
  result.image.generations = await problem(await post('/images/generations', { model: id, prompt: 'A red circle', size: '512x512' }));
  const chat = await (await post('/chat/completions', { model: id, modalities: ['text', 'image'], max_tokens: 200, messages: [{ role: 'user', content: 'Create a photo of a cat.' }] })).json();
  result.image.chat = chat.error ?? { parts: Object.keys(chat.choices[0].message), content: String(chat.choices[0].message.content).slice(0, 300) };
} catch (error) {
  result.failed = String(error);
} finally {
  await call('unload');
}
result.memoryAfter = Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString());
console.log(JSON.stringify(result, null, 2));
writeFileSync('tests/real/results/voice.json', JSON.stringify(result, null, 2));
if (result.failed) process.exit(1);
