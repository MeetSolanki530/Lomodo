// Drives the running app with the real engine and model: node tests/real/real.mjs [chat|api|all] [app address]
// It adds one chat, and deletes it at the end.
import OpenAI from 'openai';
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const part = process.argv[2] ?? 'all';
const url = process.argv[3] ?? 'http://127.0.0.1:5173';
const gpu = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString());
const result = { date: new Date().toISOString(), memoryBefore: gpu() };
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1180, height: 740 } });
const button = (name) => page.getByRole('button', { name, exact: true });
const problem = async () => (await page.getByRole('alert').allInnerTexts()).join(' ');
async function ask(text) {
  const began = Date.now();
  await page.getByLabel('Message').fill(text);
  await page.keyboard.press('Enter');
  await button('Stop').waitFor();
  await page.locator('.answer').last().locator('.speed').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const live = await button('Stop').isVisible() ? await page.getByLabel('PC usage').innerText() : 'finished early';
  await page.screenshot({ path: 'shots/real-live.png' });
  await button('Try again').waitFor({ timeout: 240_000 });
  const answer = page.getByRole('log').locator('.answer').last();
  return { live: live.replace(/\s+/g, ' '), seconds: (Date.now() - began) / 1000, thought: await answer.locator('summary').count() === 1, answer: await answer.locator('> .body').innerText(), speed: await answer.locator('.speed').innerText(), memory: gpu() };
}
try {
  await page.goto(url);
  const load = page.getByRole('button', { name: /^Load / }).first();
  await load.waitFor();
  await page.screenshot({ path: 'shots/real-start.png' });
  let began = Date.now();
  await load.click();
  await page.getByRole('heading', { name: /is ready$/ }).waitFor({ timeout: 180_000 });
  Object.assign(result, { loadSeconds: (Date.now() - began) / 1000, memoryLoaded: gpu() });

  const thinks = await page.getByLabel('Think first').isVisible();
  if (part !== 'api') {
  if (thinks) await page.getByLabel('Think first').uncheck();
  result.plain = await ask('Write a PowerShell command that lists the five largest files in a folder, then explain it in two sentences.');
  await page.screenshot({ path: 'shots/real-chat.png' });

  }
  const art = await browser.newPage({ viewport: { width: 480, height: 320 } });
  await art.setContent('<body style="margin:0;background:#fff"><svg width="480" height="320"><circle cx="120" cy="160" r="80" fill="red"/><rect x="260" y="80" width="160" height="160" fill="blue"/><text x="180" y="305" font-size="40" font-family="Arial">TERN 42</text></svg>');
  const picture = await art.screenshot();
  await art.close();
  if (part !== 'api') {
  await page.locator('input[type=file]').setInputFiles({ name: 'shapes.png', mimeType: 'image/png', buffer: picture });
  result.image = await ask('Name the shapes, their colours and the text in this image. One line.');
  await page.screenshot({ path: 'shots/real-image.png' });

  if (thinks) await page.getByLabel('Think first').check();
  result.sum = await ask('A shop sells pens at 3 for 2 euros. How much do 12 pens cost? Answer with the amount only.');

  }
  if (part !== 'chat') {
  const settings = await page.evaluate(() => fetch('/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }).then((r) => r.json())).then((r) => r.result);
  const api = `http://127.0.0.1:${settings.port}/v1`;
  const post = (key, extra = {}) => fetch(`${api}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...extra }, body: JSON.stringify({ max_tokens: 8, messages: [{ role: 'user', content: 'Say hi' }], chat_template_kwargs: { enable_thinking: false } }) });
  const cors = await post(settings.key, { Origin: 'https://evil.test' });
  result.api = {
    rightKey: (await post(settings.key)).status, wrongKey: (await post('sk-wrong')).status,
    models: (await (await fetch(`${api}/models`, { headers: { Authorization: `Bearer ${settings.key}` } })).json()).data.map((m) => m.id),
    otherSiteAllowed: cors.headers.get('access-control-allow-origin'),
    listening: execFileSync('netstat', ['-ano', '-p', 'TCP']).toString().split('\n').filter((l) => l.includes(`:${settings.port} `) && l.includes('LISTENING')).map((l) => l.trim().split(/\s+/)[1]),
  };
  await page.getByRole('navigation').getByRole('button', { name: 'API', exact: true }).click();
  for (const name of ['Chat completions', 'Responses', 'Model list']) {
    await page.getByRole('radio', { name }).check();
    await button('Send test').click();
    await page.getByText('Answer from the model').waitFor({ timeout: 120_000 });
    result.api[name] = await page.locator('.answer').innerText();
  }
  // The Responses API in more depth: stream, image and instructions.
  const respond = (body) => fetch(`${api}/responses`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.key}` }, body: JSON.stringify({ max_output_tokens: 400, ...body }) });
  const events = await (await respond({ input: 'Say hi', stream: true })).text();
  result.api.responsesStream = [...new Set([...events.matchAll(/^event: (.+)$/gm)].map((m) => m[1].trim()))];
  const seen = await (await respond({ instructions: 'Answer in one line.', input: [{ role: 'user', content: [{ type: 'input_image', image_url: `data:image/png;base64,${picture.toString('base64')}` }, { type: 'input_text', text: 'Which text is in the image?' }] }] })).json();
  result.api.responsesImage = seen.output?.filter((o) => o.type === 'message').map((o) => o.content[0].text).join('') || JSON.stringify(seen).slice(0, 300);
  // The official OpenAI client, as other apps use it.
  const client = new OpenAI({ baseURL: api, apiKey: settings.key, maxRetries: 0 });
  const model = result.api.models[0];
  const start = await client.responses.create({ model, input: 'Remember the number 731. Reply OK.', reasoning: { effort: 'none' } });
  const next = await client.responses.create({ model, input: 'Which number?', previous_response_id: start.id, reasoning: { effort: 'none' } });
  const chat = await client.chat.completions.create({ model, messages: [{ role: 'user', content: 'What is 2+2? Only the number.' }], max_tokens: 1500 });
  result.api.officialClient = { followUp: next.output_text, thought: next.output.some((o) => o.type === 'reasoning'), chat: chat.choices[0].message.content };
  for (const { id } of [start, next]) await client.responses.delete(id);
  // Three turns that only send the id of the turn before; the middle one is streamed.
  const quick = { chat_template_kwargs: { enable_thinking: false } };
  const first = await (await respond({ ...quick, input: 'My cat is called Pixel. Reply OK.' })).json();
  const middle = await (await respond({ ...quick, input: 'My dog is called Bramble. Reply OK.', previous_response_id: first.id, stream: true })).text();
  const middleId = JSON.parse(middle.split('\n').find((l) => l.includes('"response.completed"') && l.startsWith('data: ')).slice(6)).response.id;
  const last = await (await respond({ ...quick, input: 'Name both of my pets.', previous_response_id: middleId })).json();
  result.api.responsesFollowUp = last.output?.at(-1).content[0].text ?? last;
  for (const id of [first.id, middleId, last.id]) await fetch(`${api}/responses/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${settings.key}` } });
  await page.screenshot({ path: 'shots/real-api.png' });

  await page.getByRole('navigation').getByRole('button', { name: 'Models', exact: true }).click();
  await page.getByRole('searchbox').fill('qwen3.5 9b');
  const row = page.getByRole('button', { name: /9B.*unsloth/i }).first();
  await row.waitFor({ timeout: 20_000 });
  await row.click();
  await page.getByText('Choose a size').waitFor({ timeout: 20_000 });
  await page.screenshot({ path: 'shots/real-models.png' });

  }
  await page.getByRole('navigation').getByRole('button', { name: 'Chat', exact: true }).click();
  await page.locator('[popovertarget]').click();
  began = Date.now();
  await button('Unload').click();
  await page.getByText('Choose a model').waitFor();
  Object.assign(result, { unloadSeconds: (Date.now() - began) / 1000, memoryAfter: gpu() });
} catch (error) {
  result.failed = String(error).split('\n')[0];
  await page.screenshot({ path: 'shots/real-failed.png' });
} finally {
  result.problem = await problem();
  await page.evaluate(() => fetch('/app/call/unload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }));
  await page.goto(url);
  const mine = page.getByRole('button', { name: /^Delete: Write a PowerShell command/ });
  await button('New chat').waitFor();
  await page.waitForTimeout(500);
  while (await mine.count()) { await mine.first().click(); await button('Delete').click(); await page.waitForTimeout(300); }
  await browser.close();
}
console.log(JSON.stringify(result, null, 2));
writeFileSync(`tests/real/results/real-${part}.json`, JSON.stringify(result, null, 2));
if (result.failed) process.exit(1);
