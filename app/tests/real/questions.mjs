// Short, medium and long questions of the kind people ask, in the running app with the real model:
// node tests/real/questions.mjs [app address]. It uses the first model, and deletes its chats at the end.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const url = process.argv[2] ?? 'http://127.0.0.1:5173';
const call = async (name, ...args) => (await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json()).result;
const before = (await call('chats')).map((c) => c.id);
await call('unload');
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1180, height: 740 } });
const button = (name) => page.getByRole('button', { name, exact: true });
const words = (n) => Array.from({ length: n }, (_, i) => `On day ${i + 1} the crew sailed ${10 + (i % 7)} miles and saw ${i % 5} birds.`).join(' ');
const notes = `${words(60)} On the last evening the captain, Mira Holt, hid the brass key under the third barrel. ${words(60)}`;
const steps = [];
async function ask(size, name, text, expected) {
  const count = await page.locator('.answer').count();
  const began = Date.now();
  await page.getByLabel('Message').fill(text);
  await button('Send').click();
  await page.waitForFunction((n) => document.querySelectorAll('.answer').length > n, count);
  let first = 0;
  await page.waitForFunction(() => { const last = [...document.querySelectorAll('.answer')].at(-1); return last?.querySelector('.body')?.textContent?.trim() || last?.querySelector('.error'); }, null, { timeout: 60_000, polling: 50 }).then(() => (first = Date.now() - began), () => {});
  await button('Try again').waitFor({ timeout: 90_000 });
  const answer = page.locator('.answer').last();
  const said = (await answer.innerText()).trim();
  const speed = await answer.locator('.speed').innerText({ timeout: 500 }).catch(() => '');
  const step = { size, name, passed: expected instanceof RegExp ? expected.test(said) : expected(said, await answer.innerHTML()), firstWordMs: first, seconds: +((Date.now() - began) / 1000).toFixed(1), speed, said: said.slice(0, 260) };
  steps.push(step);
  console.log(step.passed ? 'ok  ' : 'FAIL', size, '|', name, '|', first, 'ms |', step.seconds, 's |', speed, '|', said.replace(/\s+/g, ' ').slice(0, step.passed ? 90 : 260));
}
const result = {};
try {
  await page.goto(url);
  await page.getByRole('button', { name: /^Load / }).first().click();
  await page.getByRole('heading', { name: /is ready$/ }).waitFor({ timeout: 90_000 });
  await ask('short', 'greeting', 'hi', /hello|hi|hey/i);
  await ask('short', 'fact', 'capital of japan?', /tokyo/i);
  await ask('short', 'typing mistakes', 'wat is teh boiling pont of watr in celcius', /100/);
  await ask('short', 'sum', '15% of 240?', /\b36\b/);
  await ask('short', 'translation', 'Translate to French: Where is the train station?', /gare/i);
  await ask('medium', 'email', 'Rewrite this so it sounds polite and clear: "hey u didnt send me the invoice, i need it by friday or i cant pay u"', /invoice[\s\S]*friday|friday[\s\S]*invoice/i);
  await ask('medium', 'table', 'Compare tea and coffee in a table with three rows: caffeine, taste, best time to drink.', (_, html) => html.includes('<table'));
  await ask('medium', 'code', 'Write a Python function that checks if a word is a palindrome. Ignore capital letters. Show one example.', (_, html) => /<pre[\s\S]*def /.test(html));
  await ask('medium', 'reasoning', 'Anna is taller than Ben. Ben is taller than Carl. Who is the shortest, and who is in the middle?', /carl[\s\S]*ben|ben[\s\S]*carl/i);
  await ask('medium', 'follow-up', 'Now make the email from before shorter, in one sentence.', /invoice/i);
  await button('New chat').click();
  await ask('long', 'long answer', 'Write a detailed guide for a first-time dog owner: food, sleep, walks, training, vet visits and common mistakes. Use headings.', (said, html) => said.length > 200 && /<h[1-4]/.test(html));
  await button('New chat').click();
  await ask('long', 'long text to read', `${notes}\n\nWhere did the captain hide the key, and what is the captain's name?`, /barrel[\s\S]*(mira|holt)|(mira|holt)[\s\S]*barrel/i);
  await ask('short', 'after the long text', 'Thanks! How much is 9 times 8?', /\b72\b/);
  await button('New chat').click();
  await ask('too long', 'more than the model can see', words(900), (said) => /too long|context/i.test(said));
  await page.screenshot({ path: 'shots/questions-too-long.png' });
  await ask('short', 'the app still works', 'Say OK.', (said) => /ok/i.test(said));
} catch (error) {
  result.failed = String(error).split('\n')[0];
  await page.screenshot({ path: 'shots/questions-failed.png' });
} finally {
  result.alerts = await page.getByRole('alert').allInnerTexts();
  await browser.close();
  await call('unload');
  for (const chat of await call('chats')) if (!before.includes(chat.id)) await call('removeChat', chat.id);
}
Object.assign(result, { passed: `${steps.filter((s) => s.passed).length}/${steps.length}`, steps });
writeFileSync('tests/real/results/questions.json', JSON.stringify(result, null, 2));
console.log(result.failed ?? '', result.alerts, result.passed);
if (result.failed || steps.some((s) => !s.passed)) process.exit(1);
