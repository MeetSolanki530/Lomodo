// Tests speech to text with real recordings, on the page and through the API.
// node tests/real/listen.mjs <model id> <app address> <sound file> ...   A text file next to each sound holds the right words.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const [id, app, ...sounds] = process.argv.slice(2);
const call = async (name, ...args) => {
  const body = await (await fetch(`${app}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })).json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
};
const small = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'];
const words = (text) => text.toLowerCase().replace(/\b1892\b/, 'eighteen ninety two').replace(/\b[0-6]\b/g, (n) => small[n]).replace(/[^\p{L}\p{N}' ]+/gu, ' ').split(/\s+/).filter(Boolean);
/** Share of words that are wrong, missing or added. */
function errors(right, heard) {
  const [a, b] = [words(right), words(heard)];
  let row = b.map((_, i) => i + 1);
  row.unshift(0);
  a.forEach((word, i) => {
    const next = [i + 1];
    b.forEach((other, j) => next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (word === other ? 0 : 1))));
    row = next;
  });
  return row.at(-1) / a.length;
}
let bad = 0;
const check = (name, right, heard, seconds) => {
  const share = errors(right, heard);
  if (share > 0.15) bad++;
  console.log(share <= 0.15 ? 'ok  ' : 'FAIL', name, `${(share * 100).toFixed(1)}% of ${words(right).length} words wrong, ${seconds.toFixed(1)} s`, share > 0.05 ? `\n     ${heard.slice(0, 400)}` : '');
};

const browser = await chromium.launch({ channel: 'msedge' });
try {
  const began = Date.now();
  await call('load', id);
  console.log(`loaded in ${((Date.now() - began) / 1000).toFixed(1)} s`);
  const page = await browser.newPage();
  await page.goto(`${app}/transcribe`);
  const choose = page.getByRole('button', { name: 'Choose a recording' });
  const { port, key } = await call('settings');
  for (const file of sounds) {
    const right = readFileSync(file.replace(/\.\w+$/, '.txt'), 'utf8');
    await choose.and(page.locator(':enabled')).waitFor();
    let start = performance.now();
    await page.locator('input[type=file]').setInputFiles(file);
    await page.getByRole('button', { name: 'Copy text' }).waitFor({ timeout: 180_000 });
    check(`page ${basename(file)}`, right, await page.getByRole('log').innerText(), (performance.now() - start) / 1000);
    start = performance.now();
    const form = new FormData();
    form.append('model', id);
    form.append('file', new Blob([readFileSync(file)]), basename(file));
    const answer = await fetch(`http://127.0.0.1:${port}/v1/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
    const body = await answer.json();
    if (answer.ok) check(`API  ${basename(file)}`, right, body.text, (performance.now() - start) / 1000);
    else { bad++; console.log('FAIL', `API  ${basename(file)}`, body.error.code, body.error.message); }
  }
  console.log('test request:', await (await fetch(`${app}/app/try`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'POST', path: '/v1/audio/transcriptions', body: '{}' }) })).text());
} finally {
  await browser.close();
  await call('unload').catch(() => {});
}
process.exitCode = bad ? 1 : 0;
