// Calls the model on the Talk page and plays recordings into the microphone: node tests/real/talk.mjs <address of the app> <name of the model> <question.wav> ...
// With WINDOW=<port> it uses the window of the app, started with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<port>.
// It first opens the real microphone there, to see that nothing asks or blocks.
// THINK=1 lets the model think first, and TYPE="a question" also types one. The call must then be in the list of calls.
// The last question comes while the answer to the one before is being spoken.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const [address, model, ...files] = process.argv.slice(2);
const own = process.env.WINDOW;
const browser = own ? await chromium.connectOverCDP(`http://127.0.0.1:${own}`) : await chromium.launch({ channel: 'msedge', args: ['--disable-audio-output', '--autoplay-policy=no-user-gesture-required'] });
const page = own ? browser.contexts()[0].pages().find((p) => p.url().startsWith('http://127.0.0.1')) : await browser.newPage();
page.on('response', async (r) => { if (r.status() >= 400) console.log('REFUSED', r.status(), r.url(), r.request().postData()?.slice(0, 80), await r.text().catch(() => '')); });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('ERROR', m.text()); });
const button = (name) => page.getByRole('button', { name, exact: true });
const heading = (name, timeout = 60_000) => page.getByRole('heading', { name, exact: true }).waitFor({ timeout });
let failed = false;
try {
  // The page of the installed app opens only with its key.
  if (process.env.APP_PAGE_KEY) await page.goto(`${address}/?key=${process.env.APP_PAGE_KEY}`);
  await page.goto(`${address}/talk`);
  if (own) {
    console.log('microphone', await page.evaluate(async () => {
      const before = (await navigator.permissions.query({ name: 'microphone' })).state;
      const asked = navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { const [t] = s.getTracks(); const label = t.label; t.stop(); return `opened ${label}`; }, (e) => `${e.name}: ${e.message}`);
      return [before, await Promise.race([asked, new Promise((r) => setTimeout(() => r('waits for a click'), 8000))])];
    }));
  }
  await page.evaluate(() => {
    const context = new AudioContext();
    void context.resume();
    const out = context.createMediaStreamDestination();
    navigator.mediaDevices.getUserMedia = async () => out.stream.clone();
    window.speak = async (text) => {
      const part = context.createBufferSource();
      part.buffer = await context.decodeAudioData(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer);
      part.connect(out);
      part.start();
      await new Promise((r) => { part.onended = r; });
    };
  });
  const speak = (file) => page.evaluate((text) => window.speak(text), readFileSync(file).toString('base64'));
  await page.locator('footer [popovertarget=model-menu]').click();
  const row = page.locator('#model-menu').getByRole('listitem').filter({ hasText: model });
  await row.getByRole('button').first().waitFor();
  const load = row.getByRole('button', { name: `Load ${model}`, exact: true });
  if (await load.count()) await load.click();
  else await page.keyboard.press('Escape');
  // Before a call the page greets, so the loaded model is read from the bar below.
  await page.locator('footer [popovertarget=model-menu]').filter({ hasText: model }).waitFor({ timeout: 90_000 });
  await button('Start call').click({ timeout: 90_000 });
  await heading('Listening');
  if (process.env.THINK) {
    await button('Call settings').click();
    await page.getByRole('switch', { name: 'Think before answering' }).setChecked(process.env.THINK === '1');
    await page.keyboard.press('Escape');
  }
  const answers = page.locator('[role=log] li.model');
  /** Pictures of an answer, and how smoothly it is drawn. */
  const film = async () => {
    for (const n of [1, 2]) { await page.waitForTimeout(500); await page.screenshot({ path: `shots/talk-real-${n}.png` }); }
    console.log('pictures per second, longest gap in ms', await page.evaluate(() => new Promise((done) => {
      const times = [];
      const step = (now) => { times.push(now); if (now - times[0] < 1000) requestAnimationFrame(step); else done([times.length - 1, Math.round(Math.max(...times.slice(1).map((t, i) => t - times[i])))]); };
      requestAnimationFrame(step);
    })));
  };
  for (const [i, file] of files.entries()) {
    const before = await answers.count();
    const saying = speak(file);
    if (!i) { await page.waitForTimeout(1200); await page.screenshot({ path: 'shots/talk-real-0.png' }); }
    await saying;
    await page.waitForFunction((n) => document.querySelectorAll('li.model').length > n, before, { timeout: 20_000 });
    await heading('Speaking');
    if (!i) await film();
    if (i === files.length - 2) await page.waitForTimeout(700);
    else await heading('Listening');
    if (i === files.length - 2) continue;
    const alert = await page.locator('.note').innerText();
    if (alert) console.log('NOTE', alert);
  }
  if (process.env.TYPE) {
    await button('Type something').click();
    await page.getByLabel('Typed question').fill(process.env.TYPE);
    await page.keyboard.press('Enter');
    await heading('Thinking').catch(() => {});
    await page.waitForTimeout(1500);
    await page.screenshot({ path: 'shots/talk-real-thinks.png' });
    await heading('Speaking');
    await heading('Listening', 90_000);
  }
  await page.screenshot({ path: 'shots/talk-real.png' });
  console.log((await page.locator('.facts').first().innerText()).replaceAll('\n', ' '));
  await button('Hang up').click();
  const kept = page.getByRole('list', { name: 'What was said' }).getByRole('listitem');
  await kept.first().waitFor();
  for (const item of await kept.allInnerTexts()) console.log('-', item.replaceAll('\n', ' | '));
  if (files.length > 1 && !(await page.getByText(/Interrupted$/).count())) throw new Error('The answer was not interrupted.');
} catch (error) {
  failed = true;
  console.log('FAILED', error.message, await page.locator('main').innerText());
}
await browser.close();
process.exit(failed ? 1 : 0);
