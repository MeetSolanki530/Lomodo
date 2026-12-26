// Loads and switches models as an impatient user would, with the real engine: node tests/real/safety.mjs [app address]
// The second model is a link to the first file, so it takes no space. It is removed at the end.
import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { freemem } from 'node:os';
import { dirname, join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5173';
const send = async (name, ...args) => (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json();
const call = async (name, ...args) => (await send(name, ...args)).result;
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script]).toString().trim();
const engines = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq llama-server.exe', '/FO', 'CSV', '/NH']).toString().split('\n').filter((l) => l.includes('llama-server')).length;
const gpu = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString());
const { folder, port, key } = await call('settings');
const api = (path, body) => fetch(`http://127.0.0.1:${port}/v1${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const loaded = async () => (await (await api('/models')).json()).data[0].id;

await send('unload');
const [name] = readdirSync(folder, { recursive: true }).map(String).filter((f) => f.endsWith('.gguf') && !/mmproj/i.test(f));
const first = name.split('\\').join('/');
const second = 'test-second/second.gguf';
if (existsSync(join(folder, 'test-second'))) throw new Error('The folder test-second already exists.');
mkdirSync(join(folder, dirname(second)));
linkSync(join(folder, name), join(folder, second));
const results = [];
const check = (what, passed, detail) => { results.push(passed); console.log(passed ? 'ok  ' : 'FAIL', what, '|', JSON.stringify(detail)); };
try {
  await send('load', first);
  const one = gpu();
  check('one model', engines() === 1 && (await loaded()) === first, { gpuMb: one });
  check('engine gives way to other programs', ps('(Get-Process llama-server).PriorityClass') === 'BelowNormal', ps('(Get-Process llama-server).PriorityClass'));

  await send('load', second);
  check('second model: the first is unloaded', engines() === 1 && (await loaded()) === second && gpu() <= one + 100, { engines: engines(), gpuMb: gpu() });

  const answer = api('/chat/completions', { stream: true, messages: [{ role: 'user', content: 'Write a very long story.' }] }).then((r) => r.text()).then(() => 'finished', () => 'ended');
  await new Promise((r) => setTimeout(r, 1000));
  await send('load', first);
  check('switch during an answer', engines() === 1 && (await loaded()) === first, { answer: await answer, engines: engines() });

  let most = 0;
  const watch = setInterval(() => { most = Math.max(most, engines()); }, 150);
  await Promise.all([first, second, first, second, first, second].map((id) => send('load', id)));
  clearInterval(watch);
  check('six quick clicks: last one wins', most <= 1 && engines() === 1 && (await loaded()) === second, { mostEnginesAtOnce: most, gpuMb: gpu() });

  const text = await (await api('/chat/completions', { max_tokens: 20, messages: [{ role: 'user', content: 'What is 2+2? Only the number.' }] })).json();
  check('still answers', /4/.test(text.choices[0].message.content), text.choices[0].message.content);
  await send('unload');
  check('all memory is free again', engines() === 0 && gpu() < 50, { gpuMb: gpu(), freeRamGb: +(freemem() / 1024 ** 3).toFixed(1) });
} finally {
  await send('unload');
  rmSync(join(folder, 'test-second'), { recursive: true });
}
if (results.includes(false)) process.exit(1);
