// Tests a model that hears and speaks, through the app and its public API: node tests/real/omni.mjs <model id> [app address] [voice file]
// A model that cannot speak needs a WAV file in which someone asks for the capital city of France.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const id = process.argv[2];
const url = process.argv[3] ?? 'http://127.0.0.1:5173';
const gpu = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString());
const call = async (name, ...args) => {
  const body = await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })).json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
};
const result = { id };
const step = async (name, work) => {
  const began = Date.now();
  try { result[name] = { ...(await work()), seconds: (Date.now() - began) / 1000 }; } catch (error) { result[name] = { failed: String(error.message ?? error).slice(0, 300) }; }
};
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
await page.setContent('<body style="margin:0;background:#fff"><svg width="480" height="320"><circle cx="120" cy="160" r="80" fill="red"/><rect x="260" y="80" width="160" height="160" fill="blue"/><text x="180" y="305" font-size="40" font-family="Arial">TERN 42</text></svg>');
const picture = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
await browser.close();
try {
  await step('load', async () => { await call('load', id); return { memory: gpu() }; });
  const { port, key } = await call('settings');
  const api = `http://127.0.0.1:${port}/v1`;
  const headers = { Authorization: `Bearer ${key}` };
  const chat = async (content, system) => {
    const r = await (await fetch(`${api}/chat/completions`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ temperature: 0, max_tokens: 1500, messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }] }) })).json();
    if (r.error) throw new Error(r.error.message);
    return { text: r.choices[0].message.content, speed: +r.timings.predicted_per_second.toFixed(1) };
  };
  await step('text', () => chat('Explain in three sentences how tides work.'));
  await step('image', () => chat([{ type: 'image_url', image_url: { url: picture } }, { type: 'text', text: 'Name the shapes, their colours and the text in this image.' }]));
  const post = async (path, body) => {
    const r = await (await fetch(`${api}${path}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    if (r.error) throw new Error(r.error.message);
    return r;
  };
  const parameters = { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] };
  const description = 'Get the current weather in a city';
  await step('toolCallChat', async () => {
    const messages = [{ role: 'user', content: 'What is the weather in Oslo right now?' }];
    const tools = [{ type: 'function', function: { name: 'weather', description, parameters } }];
    const { message } = (await post('/chat/completions', { temperature: 0, messages, tools })).choices[0];
    const call = message.tool_calls?.[0];
    if (!call) return { noCall: message.content };
    const done = await post('/chat/completions', { temperature: 0, tools, messages: [...messages, message, { role: 'tool', tool_call_id: call.id, content: 'Snow, -4 C' }] });
    return { call: call.function, answer: done.choices[0].message.content };
  });
  await step('toolCallResponses', async () => {
    const tools = [{ type: 'function', name: 'weather', description, parameters }];
    const first = await post('/responses', { temperature: 0, input: 'What is the weather in Oslo right now?', tools });
    const call = first.output.find((o) => o.type === 'function_call');
    if (!call) return { noCall: first.output.at(-1).content?.[0]?.text };
    const done = await post('/responses', { temperature: 0, tools, previous_response_id: first.id, input: [{ type: 'function_call_output', call_id: call.call_id, output: 'Snow, -4 C' }] });
    return { call: { name: call.name, arguments: call.arguments }, answer: done.output.at(-1).content?.[0]?.text };
  });
  let speech = process.argv[4] && readFileSync(process.argv[4]);
  if (!speech) await step('speak', async () => {
    const r = await fetch(`${api}/audio/speech`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: id, input: 'What is the capital city of France?', voice: 'female', response_format: 'wav' }) });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    speech = Buffer.from(await r.arrayBuffer());
    writeFileSync('tests/real/results/speech.wav', speech);
    return { type: r.headers.get('content-type'), bytes: speech.length, audioSeconds: +((speech.length - 44) / speech.readUInt32LE(28)).toFixed(1) };
  });
  if (speech) {
    await step('transcribe', async () => {
      const form = new FormData();
      form.append('file', new Blob([speech], { type: 'audio/wav' }), 'speech.wav');
      form.append('model', id);
      const r = await (await fetch(`${api}/audio/transcriptions`, { method: 'POST', headers, body: form })).json();
      if (r.error) throw new Error(r.error.message);
      return { text: r.text };
    });
    await step('responsesSound', async () => {
      const r = await post('/responses', { temperature: 0, input: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: speech.toString('base64'), format: 'wav' } }] }] });
      const next = await post('/responses', { temperature: 0, previous_response_id: r.id, input: 'Which country did I ask about? One word.' });
      const events = await (await fetch(`${api}/responses`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ temperature: 0, stream: true, store: false, input: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: speech.toString('base64'), format: 'wav' } }] }] }) })).text();
      const streamed = [...events.matchAll(/^data: (.*output_text\.delta.*)$/gm)].map((m) => JSON.parse(m[1]).delta).join('');
      return { text: r.output.at(-1).content?.[0]?.text, next: next.output.at(-1).content?.[0]?.text, streamed };
    });
    await step('answerSpokenQuestion', () => chat([{ type: 'input_audio', input_audio: { data: speech.toString('base64'), format: 'wav' } }]));
  }
  result.memoryPeak = gpu();
} finally {
  await call('unload').catch(() => {});
}
result.memoryAfter = gpu();
console.log(JSON.stringify(result, null, 2));
writeFileSync(`tests/real/results/omni-${id.split('/').at(-1)}.json`, JSON.stringify(result, null, 2));
