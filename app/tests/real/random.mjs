// New questions, pictures and recordings each time, in the running app with the real model:
// node tests/real/random.mjs [seed] [app address]. The same seed repeats a run. It deletes its chats at the end.
import { chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const seed = Number(process.argv[2]) || Math.floor(Math.random() * 1e6);
const url = process.argv[3] ?? 'http://127.0.0.1:5173';
let state = seed;
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const between = (a, b) => a + Math.floor(random() * (b - a + 1));
const some = (list, n) => { const rest = [...list]; return Array.from({ length: n }, () => rest.splice(Math.floor(random() * rest.length), 1)[0]); };
const one = (list) => some(list, 1)[0];
const call = async (name, ...args) => (await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json()).result;

const SHAPES = { circle: '<circle cx="60" cy="60" r="55"/>', square: '<rect x="8" y="8" width="104" height="104"/>', triangle: '<polygon points="60,5 115,112 5,112"/>', star: '<polygon points="60,4 74,44 116,44 82,69 95,110 60,85 25,110 38,69 4,44 46,44"/>' };
const COLOURS = ['red', 'blue', 'green', 'orange', 'purple', 'black'];
const picture = () => {
  const shapes = some(Object.keys(SHAPES), 3);
  const colours = some(COLOURS, 3);
  const text = `${one(['LAMP', 'RIVER', 'STONE', 'CLOUD', 'TIGER', 'PIANO'])} ${between(11, 98)}`;
  return { shapes, colours, text, html: `<body style="margin:0;background:#fff"><svg width="480" height="320"><text x="130" y="65" font-size="46" font-family="Arial">${text}</text>${shapes.map((s, i) => `<g transform="translate(${20 + i * 160},150)" fill="${colours[i]}">${SHAPES[s]}</g>`).join('')}</svg>` };
};
const recording = () => {
  const [name, pet, city, day] = [one(['Maria', 'David', 'Emma', 'Robert', 'Sarah']), one(['cat', 'horse', 'rabbit', 'parrot']), one(['Paris', 'London', 'Madrid', 'Berlin', 'Chicago']), one(['Monday', 'Tuesday', 'Friday', 'Sunday'])];
  return { name, pet, city, day, says: `Hi, my name is ${name}. I have a ${pet}, and on ${day} we are moving to ${city}. Please wish me good luck.` };
};
const word = (w) => new RegExp(`\\b${w}`, 'i');
// Each returns a question and what a right answer must contain. The numbers are new each time.
const TEXT = [
  () => { const [a, b] = [between(12, 60), between(12, 60)]; return [`what is ${a} + ${b}`, word(a + b)]; },
  () => { const [a, b] = [between(3, 12), between(3, 12)]; return [`I buy ${a} packs with ${b} pens each. How many pens is that?`, word(a * b)]; },
  () => { const [c, a] = one([['Italy', 'Rome'], ['Egypt', 'Cairo'], ['Canada', 'Ottawa'], ['Kenya', 'Nairobi'], ['Norway', 'Oslo'], ['Peru', 'Lima']]); return [`Whats the capital of ${c}?`, word(a)]; },
  () => { const [w, a] = one([['hot', 'cold'], ['early', 'late'], ['empty', 'full'], ['heavy', 'light']]); return [`Give me the opposite of "${w}".`, word(a)]; },
  () => { const [w, a] = one([['dog', 'perro'], ['house', 'casa'], ['water', 'agua'], ['book', 'libro']]); return [`How do you say "${w}" in Spanish?`, word(a)]; },
  () => { const n = some(['Ana', 'Ben', 'Cleo', 'Dan'], 3); return [`${n[0]} is older than ${n[1]}. ${n[1]} is older than ${n[2]}. Who is the youngest? One name.`, word(n[2])]; },
  () => { const t = one(['a birthday party for a child', 'a weekend in the mountains', 'moving to a new flat', 'learning to cook']); return [`Make a checklist for ${t}, with a heading and at least five points.`, (_, html) => (html.match(/<li/g) ?? []).length >= 5]; },
  () => { const [w, code] = one([['the largest number in a list', 'def '], ['the number of vowels in a text', 'def '], ['the average of a list', 'def ']]); return [`Write a short Python function that returns ${w}.`, (_, html) => /<pre/.test(html) && html.includes(code)]; },
  () => { const d = one(['tomorrow at 3 pm', 'on Friday morning', 'next Monday']); return [`Write a short friendly message to my dentist: I cannot come ${d}, and I want a new date.`, word(d.split(' ').find((x) => /tomorrow|friday|monday/i.test(x)))]; },
];
/** Never the same question twice, so an answer cannot be copied from earlier in the chat. */
const used = new Set();
const fresh = (make) => { for (;;) { const q = make(); if (!used.has(q[0])) { used.add(q[0]); return q; } } };
const newChat = async () => { used.clear(); await button('New chat').click(); };
const aboutPicture = (p) => fresh(() => { const i = between(0, 2); return one([
  [`What colour is the ${p.shapes[i]} in the picture? One word.`, word(p.colours[i])], [`Which shape in the picture is ${p.colours[i]}? One word.`, word(p.shapes[i])],
  ['Which text is in the picture? Only the text.', word(p.text)]]); });
const aboutRecording = (r) => fresh(() => one([['In my voice message, what is my name?', word(r.name)], ['Which animal do I have, according to my voice message?', word(r.pet)], ['Which city did I name in my voice message?', word(r.city)], ['Which day did I name in my voice message?', word(r.day)]]));

let browser = await chromium.launch({ channel: 'msedge' });
let page;
const button = (name) => page.getByRole('button', { name, exact: true });
const steps = [];
async function ask(chat, kind, [text, expected]) {
  const count = await page.locator('.answer').count();
  if (text) await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await button('Send').click();
  await page.waitForFunction((n) => document.querySelectorAll('.answer').length > n, count);
  await button('Try again').waitFor({ timeout: 60_000 });
  const body = page.locator('.answer').last().locator('> .body');
  const said = (await body.innerText()).trim();
  const passed = expected instanceof RegExp ? expected.test(said) : expected(said, await body.innerHTML());
  steps.push({ chat, kind, asked: text || '(voice only)', expected: expected instanceof RegExp ? expected.source : 'format', said, passed });
  console.log(passed ? 'ok  ' : 'FAIL', `chat ${chat}`, '|', kind, '|', text || '(voice only)', '=>', said.replace(/\s+/g, ' ').slice(0, passed ? 70 : 300), passed ? '' : `(wanted ${expected.source ?? 'a format'})`);
}
const attach = async (file) => { const chosen = page.waitForEvent('filechooser'); await button('Add file').click(); await (await chosen).setFiles(file); await page.locator('form .files > *').first().waitFor(); };
const before = (await call('chats')).map((c) => c.id);
let failed = '';
console.log('seed', seed);
try {
  await call('unload');
  await call('load', await modelId());
  // Made with the app's own voices, so each run hears something new.
  const { port, key } = await call('settings');
  const folder = mkdtempSync(join(tmpdir(), 'random-test-'));
  const make = async (r, i) => {
    const response = await fetch(`http://127.0.0.1:${port}/v1/audio/speech`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ input: r.says, response_format: 'wav', voice: one(['male', 'female']) }) });
    if (!response.ok) throw new Error(await response.text());
    const wav = Buffer.from(await response.arrayBuffer());
    writeFileSync(join(folder, `${i}.wav`), wav);
    return { ...r, file: join(folder, `${i}.wav`), seconds: (wav.length - 44) / wav.readUInt32LE(28) };
  };
  const sounds = [await make(recording(), 1), await make(recording(), 2)];
  const art = await browser.newPage({ viewport: { width: 480, height: 320 } });
  const pictures = [];
  for (let i = 0; i < 2; i++) { const p = picture(); await art.setContent(p.html); pictures.push({ ...p, file: { name: 'picture.png', mimeType: 'image/png', buffer: await art.screenshot() } }); }
  await browser.close();
  browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${sounds[0].file}%noloop`] });
  page = await (await browser.newContext({ viewport: { width: 1180, height: 740 }, permissions: ['microphone'] })).newPage();
  await page.goto(url);
  await page.getByRole('heading', { name: /is ready$/ }).waitFor();
  const texts = some(TEXT, 6).map((f) => f());

  // Chat 1: everything mixed.
  await ask(1, 'text', texts[0]);
  await attach(pictures[0].file);
  await ask(1, 'picture', aboutPicture(pictures[0]));
  await button('Record').click();
  await page.waitForTimeout(sounds[0].seconds * 1000 + 900);
  await button('Stop recording').click();
  await page.locator('form .sound').waitFor();
  await ask(1, 'microphone', ['', (said) => said.length > 5]);
  await ask(1, 'text', texts[1]);
  await ask(1, 'picture again, not uploaded again', aboutPicture(pictures[0]));
  await ask(1, 'recording again, not sent again', aboutRecording(sounds[0]));
  // Chat 2: only a new picture.
  await newChat();
  await attach(pictures[1].file);
  await ask(2, 'other picture', aboutPicture(pictures[1]));
  await ask(2, 'text', texts[2]);
  await ask(2, 'picture follow-up', aboutPicture(pictures[1]));
  // Chat 3: only a new sound file, with a question.
  await newChat();
  await attach(sounds[1].file);
  await ask(3, 'sound file', aboutRecording(sounds[1]));
  await ask(3, 'text', texts[3]);
  // Chat 4: knows nothing of the others.
  await newChat();
  const secret = pictures[0].text;
  await ask(4, 'must not know chat 1', ['Which text was in the picture I sent you? If there is no picture, say "no picture".', (said) => !said.toUpperCase().includes(secret)]);
  await ask(4, 'text', texts[4]);
  await ask(4, 'text', texts[5]);
  // Back to chat 1 after the others.
  await page.getByRole('button', { name: /Delete: / }).last().waitFor();
  const mine = (await call('chats')).filter((c) => !before.includes(c.id)).sort((a, b) => a.updated - b.updated)[0];
  await page.getByRole('button', { name: mine.title, exact: true }).last().click();
  await page.locator('.answer').nth(5).waitFor();
  steps.filter((s) => s.chat === 1).forEach((s) => used.add(s.asked));
  await ask(1, 'back in chat 1: picture', aboutPicture(pictures[0]));
  await ask(1, 'back in chat 1: recording', aboutRecording(sounds[0]));
} catch (error) {
  failed = String(error).split('\n')[0];
  await page?.screenshot({ path: 'shots/random-failed.png' }).catch(() => {});
} finally {
  await browser.close();
  await call('unload');
  for (const chat of await call('chats')) if (!before.includes(chat.id)) await call('removeChat', chat.id);
}
const right = steps.filter((s) => s.passed).length;
console.log(failed, `${right}/${steps.length}`);
writeFileSync(`tests/real/results/random-${seed}.json`, JSON.stringify({ seed, failed, right, steps }, null, 2));
if (failed || right < steps.length) process.exit(1);

/** The first model of the app, from the events the page itself uses. */
async function modelId() {
  const response = await fetch(`${url}/app/events`, { headers: { Origin: url } });
  let text = '';
  for await (const chunk of response.body) {
    text += Buffer.from(chunk).toString();
    const line = text.split('\n\n').find((l) => l.includes('"type":"models"'));
    if (line) { await response.body.cancel().catch(() => {}); return JSON.parse(line.slice(6)).models[0].id; }
  }
}
