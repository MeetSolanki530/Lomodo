// Loads and unloads a chat model and a model for images in turn, as a person and as another program, and looks whether the memory comes back.
// node tests/real/memory.mjs <service.mjs> <empty folder> <folder with the packed engines> <chat model file> <image model file>   (IDLE=1 also waits until the image model leaves by itself)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { basename, join } from 'node:path';
import { Store } from '../../bridge/store.ts';

const [, , service, home, engines, chat, image] = process.argv;
const [PORT, API, KEY] = [5391, 5392, 'memory-test'];
for (const [file, folder] of [[chat, 'Chat'], [image, 'Images/Draw']]) { mkdirSync(join(home, 'models', folder), { recursive: true }); const to = join(home, 'models', folder, basename(file)); if (!existsSync(to)) linkSync(file, to); }
mkdirSync(join(home, 'data'), { recursive: true });
// As an update leaves it behind.
mkdirSync(join(home, 'engine/b13368-cpu/llama'), { recursive: true }); writeFileSync(join(home, 'engine/b13368-cpu/llama/old.dll'), 'old');
const store = new Store(join(home, 'data/app.db'), { folder: join(home, 'models') });
store.saveSettings({ ...store.settings(), port: API, welcomed: true, updates: false }); const { key } = store.settings(); store.close();
const server = spawn(process.execPath, [service], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true, env: { ...process.env, APP_PAGE_KEY: KEY, APP_PORT: String(PORT), APP_HOME: home, APP_ENGINES: engines } });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const call = async (name, ...args) => { const r = await fetch(`http://127.0.0.1:${PORT}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-lomodo-page': KEY }, body: JSON.stringify(args) }); const j = await r.json(); if (!r.ok || j.error) throw new Error(`${name}: ${JSON.stringify(j.error ?? j).slice(0, 300)}`); return j.result; };
const api = async (path, body) => { const r = await fetch(`http://127.0.0.1:${API}/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
const card = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true }));
const until = async (what, seconds = 60) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(250)) { const got = await what().catch(() => null); if (got) return got; } return null; };
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `: ${more}` : ''}`); };
const states = async () => Object.fromEntries((await api('models')).body.data.filter((m) => m.status).map((m) => [m.id, m.status.value]));
const draw = async (prompt) => { const began = Date.now(); const { status, body } = await api('images/generations', { model: drawer, prompt, size: '512x512', steps: 8 }); return { ok: status === 200 && body.data?.[0]?.b64_json?.length > 1000, text: status === 200 ? `${((Date.now() - began) / 1000).toFixed(1)} s, card ${card()} MB` : `${status} ${JSON.stringify(body.error)}` }; };
const ask = async (q) => { const { status, body } = await api('chat/completions', { model: talker, messages: [{ role: 'user', content: q }], max_tokens: 900 }); return { ok: status === 200 && body.choices?.[0]?.message?.content?.length > 0, text: status === 200 ? body.choices[0].message.content.replace(/\s+/g, ' ').slice(0, 60) : `${status} ${JSON.stringify(body.error)}` }; };
let talker = ''; let drawer = '';
try {
  check('the service starts and installs the engine', await until(async () => { const { status } = await call('overview'); return !status.setup && status.engine; }, 120));
  check('the old engine is removed', await until(async () => !existsSync(join(home, 'engine/b13368-cpu')), 10));
  const one = { id: `Chat/${basename(chat)}` };
  const named = (found) => until(async () => (await api('models')).body.data.find(found)?.id);
  talker = await named((m) => m.id.slice(0, 4).toLowerCase() === basename(chat).slice(0, 4).toLowerCase()); drawer = await named((m) => m.architecture?.output_modalities.includes('image'));
  if (!talker || !drawer) throw new Error(`Not in the list: ${talker} ${drawer}`);
  const [empty, free] = [card(), freemem()];
  const back = () => until(async () => card() < empty + 150, 15);
  console.log(`     card ${empty} MB in use before, RAM ${(free / 1e9).toFixed(1)} GB free, ${talker}, ${drawer}`);
  await call('load', one.id);
  check('the chat model is loaded', (await states())[talker] === 'loaded' && card() > empty + 500, `card ${card()} MB`);
  let r = await ask('Say hello.'); check('it answers', r.ok, r.text);
  r = await draw('A red boat'); check('an image, while the chat model was loaded', r.ok, r.text);
  check('the list says that the image model is loaded', (await states())[drawer] === 'loaded', JSON.stringify((await call('overview')).image));
  r = await draw('A blue boat'); check('a second image right after it', r.ok, r.text);
  r = await ask('What is 2 + 2?'); check('the chat model comes back and answers', r.ok, r.text);
  check('the image model made room', (await states())[drawer] === 'unloaded');
  for (let i = 0; i < 3; i++) { await call('load', one.id); await call('unload'); }
  check('three quick changes, and the memory of the card is back', await back(), `card ${card()} MB`);
  r = await draw('A green boat'); check('an image without a chat model', r.ok, r.text);
  const two = await Promise.all([draw('A house'), draw('A tree')]); check('two at the same time, one after the other', two.every((t) => t.ok), two.map((t) => t.text).join(' | '));
  const refused = draw('A garden'); await wait(700); const busy = await call('unloadImageModel').then(() => 'unloaded', (e) => e.message); r = await refused;
  check('unloading during an image is refused and harms nothing', r.ok && /making an image/.test(busy), busy);
  await call('unloadImageModel');
  check('unloaded by hand, and the memory of the card is back', (await back()) && (await states())[drawer] === 'unloaded', `card ${card()} MB, RAM ${(freemem() / 1e9).toFixed(1)} GB free`);
  if (process.env.IDLE) { r = await draw('A bridge'); await wait(128_000); check('left by itself after two minutes', r.ok && (await states())[drawer] === 'unloaded' && await back(), `card ${card()} MB`); }
  const log = readFileSync(join(home, 'logs/app.log'), 'utf8').split('\n').filter((l) => /loaded|Removed|error/i.test(l) && !/engine info/.test(l)); console.log(log.map((l) => `     ${l.slice(11, 170)}`).join('\n'));
} catch (error) { check('the run', false, error.stack); } finally {
  server.stdin.end(); await wait(1500);
  try { execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* It has ended. */ }
}
console.log(bad ? `${bad} FAILED` : 'ALL OK'); process.exit(bad ? 1 : 0);
