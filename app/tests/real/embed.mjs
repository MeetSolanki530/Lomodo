// Tests a running app with a real embedding model, through the API and the page.
// node tests/real/embed.mjs <model id> [address]
import { chromium } from '@playwright/test';
import OpenAI from 'openai';

const [id, app = 'http://127.0.0.1:41734'] = process.argv.slice(2);
const call = async (name, ...args) => {
  const r = await fetch(`${app}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error.message);
  return body.result;
};
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const dot = (a, b) => a.reduce((s, n, i) => s + n * b[i], 0);
const refused = async (work) => work().then(() => null, (e) => e);

const texts = [
  'You can change your password on the account page.', 'Our shop opens at nine in the morning.', 'Parcels arrive within three working days.',
  'The museum shows paintings from the Dutch golden age.', 'Boil the pasta for ten minutes and add salt.', 'El tren sale a las ocho de la mañana.',
];
const questions = [['I forgot my login', 0], ['When can I come to the store?', 1], ['How long does delivery take?', 2], ['Where can I see old art?', 3], ['How do I cook spaghetti?', 4]];

const began = Date.now();
await call('load', id);
console.log(`loaded in ${Date.now() - began} ms`);
const { port, key } = await call('settings');
const client = new OpenAI({ baseURL: `http://127.0.0.1:${port}/v1`, apiKey: key, maxRetries: 0 });
const embed = (input, more = {}) => client.embeddings.create({ model: id, input, ...more });

const all = (await embed(texts)).data.map((d) => d.embedding);
check('numbers have length 1', all.every((v) => Math.abs(Math.hypot(...v) - 1) < 1e-3), `${all[0].length} each`);
const right = [];
for (const [question, answer] of questions) {
  const [v] = (await embed(question)).data;
  const scores = all.map((t) => dot(v.embedding, t));
  right.push(scores.indexOf(Math.max(...scores)) === answer);
}
check('finds the right text', right.every(Boolean), `${right.filter(Boolean).length} of ${right.length}`);
const [again] = (await embed(texts[0], { encoding_format: 'float' })).data;
check('float and base64 agree, alone and in a group', dot(again.embedding, all[0]) > 0.999, dot(again.embedding, all[0]).toFixed(5));
const [short] = (await embed(texts[0], { dimensions: 256 })).data;
check('dimensions', short.embedding.length === 256 && Math.abs(Math.hypot(...short.embedding) - 1) < 1e-3);
const long = await refused(() => embed('word '.repeat(12_000)));
check('too long is explained', long?.status === 400 && long.code === 'context_length_exceeded', long?.message);
const chat = await refused(() => client.chat.completions.create({ model: id, messages: [{ role: 'user', content: 'hi' }] }));
check('chat is refused', chat?.status === 400 && chat.code === 'chat_not_supported');
check('still runs after that', (await embed('hello')).data.length === 1);
const t = Date.now();
const many = await Promise.all(Array.from({ length: 4 }, (_, k) => embed(Array.from({ length: 100 }, (_, i) => `Note ${k}-${i}: ${texts[i % texts.length]}`))));
check('400 texts from four callers', many.every((m) => m.data.length === 100 && m.data.every((d, i) => d.index === i)), `${Date.now() - t} ms`);
console.log('test request:', (await fetch(`${app}/app/try`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'POST', path: '/v1/embeddings', body: '{"input":"hello"}' }) })).headers.get('x-api-status'));

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
await page.goto(`${app}/embeddings`);
await page.getByLabel('Texts to search').fill(texts.join('\n'));
for (const [question, answer] of questions.slice(0, 3)) {
  await page.getByLabel('What are you looking for?').fill(question);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: question }).waitFor();
  const first = await page.locator('main ol li').first().innerText();
  check(`page: ${question}`, first.includes(texts[answer]), first.replace('\n', ' '));
}
await page.screenshot({ path: 'shots/embeddings-real.png' });
await browser.close();
const status = await fetch(`http://127.0.0.1:${port}/v1/models`, { headers: { Authorization: `Bearer ${key}` } }).then((r) => r.status);
check('API still answers', status === 200);
await call('unload');
console.log(bad ? `${bad} failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
