// One long chat, as a user would have it, in the running app with the real model:
// node tests/real/user.mjs [app address] [model id] [voice file]. Without an id it uses the first chat model. It deletes its chat at the end.
// A model that cannot speak needs a WAV file that says the words below.
// Later questions ask for details that no text has mentioned, so only the kept picture or sound can answer them.
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url = 'http://127.0.0.1:5173', wanted, ownVoice] = process.argv.slice(2);
const call = async (name, ...args) => (await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json()).result;
const before = (await call('chats')).map((c) => c.id);
const folder = mkdtempSync(join(tmpdir(), 'user-test-'));
const voice = join(folder, 'voice.wav');
const steps = [];
let browser = await chromium.launch({ channel: 'msedge' });
let page = await browser.newPage({ viewport: { width: 480, height: 320 } });
await page.setContent('<body style="margin:0;background:#fff"><svg width="480" height="320"><circle cx="100" cy="190" r="65" fill="red"/><polygon points="240,120 180,240 300,240" fill="green"/><rect x="320" y="125" width="125" height="125" fill="blue"/><text x="150" y="60" font-size="44" font-family="Arial">TERN 42</text></svg>');
const picture = await page.screenshot({ path: join(folder, 'shapes.png') });
await browser.close();

const button = (name) => page.getByRole('button', { name, exact: true });
async function open(...args) {
  browser = await chromium.launch({ channel: 'msedge', args: ['--mute-audio', ...args] });
  page = await (await browser.newContext({ viewport: { width: 1180, height: 740 }, permissions: ['microphone'] })).newPage();
  await page.goto(url);
}
async function step(name, text, expected, { think } = {}) {
  const box = page.getByLabel('Think first');
  if (think !== undefined) await box.setChecked(think);
  const count = await page.locator('.answer').count();
  if (text) await page.getByLabel('Message').fill(text);
  await button('Send').click();
  await page.waitForFunction((n) => document.querySelectorAll('.answer').length > n, count);
  await button('Try again').waitFor({ timeout: 90_000 });
  const answer = page.locator('.answer').last();
  const said = (await answer.locator('> .body').innerText()).trim();
  const thought = await answer.locator('summary').count() > 0;
  steps.push({ name, asked: text || '(voice only)', said: said.slice(0, 400), passed: expected.test(said) && (think === undefined || think === thought), thought, speed: await answer.locator('.speed').innerText() });
  await page.screenshot({ path: `shots/user-${String(steps.length).padStart(2, '0')}.png` });
}
const result = {};
try {
  await open();
  if (wanted) await call('load', wanted);
  else await page.getByRole('button', { name: /^Load / }).first().click();
  await page.getByRole('heading', { name: /is ready$/ }).waitFor({ timeout: 120_000 });
  result.model = (await page.getByRole('heading', { name: /is ready$/ }).innerText()).replace(' is ready', '');
  result.canThink = await page.getByLabel('Think first').isVisible();
  // The words the user will say into the microphone.
  const { port, key } = await call('settings');
  const spoken = ownVoice ? new Response(readFileSync(ownVoice)) : await fetch(`http://127.0.0.1:${port}/v1/audio/speech`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ response_format: 'wav', input: 'Hello. My dog is called Bramble. She is seven years old, and we live in Oslo. How old is my dog?' }) });
  if (!spoken.ok) throw new Error(`No speech for the microphone: ${await spoken.text()}`);
  const wav = Buffer.from(await spoken.arrayBuffer());
  writeFileSync(voice, wav);
  const seconds = (wav.length - 44) / wav.readUInt32LE(28);
  await browser.close();
  await open('--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${voice}%noloop`);
  await page.getByRole('heading', { name: /is ready$/ }).waitFor();

  const sum = 'A box holds 6 eggs. I buy 4 boxes and break 5 eggs. How many eggs are left?';
  if (result.canThink) await step('with thinking', sum, /\b19\b/, { think: true });
  await step('without thinking', result.canThink ? 'And if I break 7 instead of 5?' : sum, result.canThink ? /\b17\b/ : /\b19\b/, result.canThink ? { think: false } : {});
  const chosen = page.waitForEvent('filechooser');
  await button('Add file').click();
  await (await chosen).setFiles({ name: 'shapes.png', mimeType: 'image/png', buffer: picture });
  await page.getByAltText('Attached image').waitFor();
  await step('picture', 'Which text is written in this picture? Only the text.', /TERN 42/i);
  await step('picture, follow-up', 'What colour is the circle? One word.', /red/i);
  await button('Record').click();
  await page.waitForTimeout(seconds * 1000 + 900);
  await button('Stop recording').click();
  await page.getByLabel('Attached sound').last().waitFor();
  await step('microphone', '', /seven|\b7\b/i);
  await step('sound, follow-up', 'What is the name of my dog?', /bramble/i);
  await step('first picture again, not uploaded again', 'Look at the picture I sent earlier. Which shape in it is green? One word.', /triangle/i);
  await step('recording again, not sent again', 'In my voice message, which city did I say we live in? One word.', /oslo/i);
  await step('text from the start', 'How many eggs were in one box in my first question? Only the number.', /\b6\b|six/i);

  // Closing and opening the app again: everything must come from the database.
  await page.reload();
  await button('New chat').waitFor();
  await page.getByRole('button', { name: /^A box holds/ }).first().click();
  await page.locator('.answer').nth(steps.length - 1).waitFor();
  result.afterRestart = { answers: await page.locator('.answer').count(), pictures: await page.locator('.question img').count(), sounds: await page.locator('.question audio').count(), pictureShows: await page.locator('.question img').first().evaluate((i) => i.naturalWidth > 0) };
  await step('after a restart: picture', 'In the picture from before, what colour is the square? One word.', /blue/i);
  await step('after a restart: recording', 'And in my voice message, how old did I say the dog is? One word.', /seven|\b7\b/i);
  if (!ownVoice) {
    await button('Read aloud').last().click();
    await button('Stop reading').waitFor();
    result.readAloud = true;
  }
} catch (error) {
  result.failed = String(error).split('\n')[0];
  await page.screenshot({ path: 'shots/user-failed.png' }).catch(() => {});
} finally {
  result.alerts = await page.getByRole('alert').allInnerTexts().catch(() => []);
  await browser.close();
  await call('unload');
  for (const chat of await call('chats')) if (!before.includes(chat.id)) await call('removeChat', chat.id);
}
Object.assign(result, { passed: `${steps.filter((s) => s.passed).length}/${steps.length}`, steps });
console.log(JSON.stringify(result, null, 1));
writeFileSync('tests/real/results/user.json', JSON.stringify(result, null, 2));
if (result.failed || steps.some((s) => !s.passed)) process.exit(1);
