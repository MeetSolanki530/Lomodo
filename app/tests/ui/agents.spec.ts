import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openPage, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.locator('main').getByRole('button', { name, exact: typeof name === 'string' });
const call = (page: Page, name: string, ...args: unknown[]) => page.evaluate(async ([n, a]) => {
  const { result, error } = await (await fetch(`/app/call/${n}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(a) })).json();
  if (error) throw new Error(error.message);
  return result;
}, [name, args] as const);
const saved = async (page: Page, name: string) => (await call(page, 'agents')).find((a: { name: string }) => a.name === name);
const part = (page: Page, name: string) => page.locator(`.part[data-part="${name}"]`);
const square = (page: Page, name: string) => part(page, name).locator('.square');
const chat = (page: Page) => page.getByRole('log', { name: 'Conversation' });
const steps = (page: Page) => page.getByRole('region', { name: 'Logs' }).getByRole('listitem');

/** Opens the page with a new agent, and loads the model. */
async function make(page: Page, kind: string | RegExp) {
  await pickModel(page, 'Alpha 1B');
  await expect(page.locator('[popovertarget=chat-model-menu] .name')).toHaveText('Alpha 1B', { timeout: 15_000 }); await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
  await openPage(page, 'Agents');
  // The empty one has a button of its own.
  await button(page, String(kind) === '/^Empty/' ? 'New agent' : kind).click();
  await expect(page.getByRole('region', { name: 'Graph' })).toBeVisible();
}
async function ask(page: Page, text: string) {
  await button(page, 'Run agent').click();
  await page.getByLabel('Question for the agent').fill(text);
  await page.keyboard.press('Enter');
}

test('an agent uses tools, waits for a yes, and shows every step', async ({ page, app }) => {
  const folder = join(app, 'notes');
  mkdirSync(folder);
  writeFileSync(join(folder, 'boat.txt'), 'Berth 27');
  await make(page, /^Knows your files/);
  // A double click opens a part.
  await square(page, 'file-finder').dblclick();
  await page.getByLabel('Folder for files').fill(folder);
  await page.keyboard.press('Escape');
  await button(page, 'Add a tool to file-finder').click();
  await button(page, /^Files/).click();
  await button(page, /^write_file/).click();
  await expect(part(page, 'write_file')).toContainText('Asks first');
  await button(page, 'Close').click();
  await expect.poll(async () => (await saved(page, 'file-finder')).tools.length).toBe(4);

  await ask(page, 'call read_file {"path":"boat.txt"} call write_file {"path":"new.txt","text":"one"}');
  await expect(chat(page)).toContainText('Wants to use write_file');
  await expect(part(page, 'write_file')).toContainText('Waits for you');
  await page.screenshot({ path: 'shots/agent-asks.png' });
  // Other arguments than the model wanted, but only valid ones.
  const box = chat(page).getByLabel('Arguments');
  await box.fill('{ broken');
  await button(page, 'Allow').click();
  await expect(page.getByText('This isn’t valid JSON.')).toBeVisible();
  await box.fill('{"path":"new.txt","text":"two"}');
  await button(page, 'Allow').click();
  await expect(chat(page).locator('.said strong')).toHaveText('Berth 27, Saved new.txt, 3 bytes.');
  expect(readFileSync(join(folder, 'new.txt'), 'utf8')).toBe('two');
  // Thinking is formatted too.
  await chat(page).getByText('Thinking').first().click();
  await expect(chat(page).locator('details strong').first()).toHaveText('question');

  // A click on a tool shows what it did.
  await square(page, 'read_file').click();
  await expect(page.getByRole('heading', { name: 'Tool read_file' })).toBeVisible();
  await expect(steps(page)).toHaveCount(6);
  // What if the file had said something else?
  await page.getByLabel('Change result').fill('Berth 99');
  await button(page, 'Run again from here').click();
  await button(page, 'Refuse').click();
  await expect(chat(page)).toContainText('Berth 99, Refused: The user did not agree to this.');
  // The first conversation is still there.
  await expect(page.getByLabel('Earlier conversations').getByRole('option')).toHaveCount(2);
  await page.reload();
  await button(page, 'file-finder').click();
  await page.getByRole('main').getByRole('button', { name: /^Logs/ }).click();
  await expect(chat(page)).toContainText('Berth 99');
});

test('a tool runs alone, gets a fixed answer, and is switched off', async ({ page, app }) => {
  const folder = join(app, 'notes');
  mkdirSync(folder);
  writeFileSync(join(folder, 'boat.txt'), 'Berth 27');
  await make(page, /^Knows your files/);
  await square(page, 'read_file').dblclick();
  const open = page.getByRole('dialog', { name: 'read_file' });
  await expect(open.getByRole('button', { name: 'Run this step' })).toBeDisabled();
  await open.getByRole('button', { name: 'Go to file-finder' }).click();
  await page.getByLabel('Folder for files').fill(folder);
  await page.keyboard.press('Escape');
  await square(page, 'read_file').press('Enter');
  await open.getByLabel('path required').fill('boat.txt');
  await open.getByRole('button', { name: 'Run this step' }).click();
  await expect(open.getByRole('region', { name: 'Output' })).toContainText('Berth 27');
  // The last answer is kept, and can be changed.
  await open.getByLabel('Use a fixed answer').check();
  await expect(open.getByLabel('Fixed answer', { exact: true })).toHaveValue('Berth 27');
  await open.getByLabel('Fixed answer', { exact: true }).fill('Berth 5');
  await page.screenshot({ path: 'shots/agent-node.png' });
  await page.keyboard.press('Escape');
  await expect(part(page, 'read_file')).toContainText('Fixed answer');
  await ask(page, 'call read_file {"path":"boat.txt"}');
  await expect(chat(page).locator('.said strong')).toHaveText('Berth 5');

  await square(page, 'read_file').click();
  await page.keyboard.press('p');
  await page.keyboard.press('d');
  await expect(part(page, 'read_file')).toContainText('Off');
  await expect.poll(async () => (await saved(page, 'file-finder')).tools.find((t: { name: string }) => t.name === 'read_file')).toEqual({ from: 'own', name: 'read_file', ask: false, off: true });
  await ask(page, 'call read_file {"path":"boat.txt"}');
  await expect(chat(page)).toContainText('There is no tool read_file.');

  // The agent alone, with a question of its own.
  await square(page, 'file-finder').dblclick();
  const agent = page.getByRole('dialog', { name: 'file-finder' });
  await agent.getByLabel('Question').fill('call list_folder {}');
  await agent.getByRole('button', { name: 'Run this step' }).click();
  await expect(agent.getByRole('region', { name: 'Output' })).toContainText('boat.txt');
  await agent.getByRole('radio', { name: 'JSON' }).click();
  await expect(agent.getByLabel('Input', { exact: true }).last()).toContainText('"messages"');
});

test('all runs: look at one, ask again, and open it in the editor', async ({ page }) => {
  await make(page, /^Empty/);
  await page.getByRole('radio', { name: 'Runs' }).click();
  await expect(page.getByText('This agent hasn’t run yet.')).toBeVisible();
  await page.getByRole('radio', { name: 'Editor' }).click();
  await ask(page, 'First question');
  await expect(chat(page)).toContainText('Test reply');
  await page.getByRole('radio', { name: 'Runs' }).click();
  const list = page.getByRole('region', { name: 'All runs' });
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(page.locator('.talk')).toContainText('Test reply');
  await page.getByLabel('Which runs').selectOption('Failed');
  await expect(list.getByText('Nothing found.')).toBeVisible();
  await page.getByLabel('Which runs').selectOption('Every result');
  await page.locator('.below').getByRole('listitem').last().getByRole('button').click();
  await expect(page.getByRole('heading', { name: 'What it got' })).toBeVisible();
  await expect(button(page, 'Run again from here')).toHaveCount(0);
  await page.screenshot({ path: 'shots/agent-runs.png' });
  await button(page, 'Run again').click();
  await expect(chat(page)).toContainText('First question');
  await expect.poll(async () => (await call(page, 'runs')).length).toBe(2);
  await expect(button(page, 'Run agent')).toBeVisible();
  await page.getByRole('radio', { name: 'Runs' }).click();
  await button(page, 'Delete run').click();
  await expect(list.getByRole('button')).toHaveCount(1);
  await button(page, 'Open in the editor').click();
  await expect(chat(page)).toContainText('First question');
});

test.describe('with a refused request', () => {
  test.use({ refusals: true });
  test('everything can be changed on the canvas, and undone', async ({ page }) => {
  await make(page, /^Two agents/);
  await expect(page.getByRole('navigation').getByText('Models')).toBeHidden();
  await square(page, 'refunds').dblclick();
  await page.getByLabel('Instructions').fill('Pay it back.');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved(page, 'refunds')).instructions).toBe('Pay it back.');
  await page.getByLabel('What happens with refunds').selectOption('gives a job');
  await expect.poll(async () => (await saved(page, 'front-desk')).agents[0].how).toBe('tool');
  await button(page, 'Undo').click();
  await expect.poll(async () => (await saved(page, 'front-desk')).agents[0].how).toBe('handoff');
  await button(page, 'Redo').click();
  await expect.poll(async () => (await saved(page, 'front-desk')).agents[0].how).toBe('tool');

  // A line into free space asks what should stand there.
  const from = (await part(page, 'refunds').locator('xpath=..').locator('.svelte-flow__handle.source.connectable').boundingBox())!;
  await page.mouse.move(from.x + 5, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(from.x - 20, from.y - 130, { steps: 6 });
  await page.screenshot({ path: 'shots/agent-line.png' });
  await page.mouse.up();
  await button(page, /^New agent/).click();
  await expect(part(page, 'helper')).toBeVisible();
  await square(page, 'helper').press('F2');
  await page.getByLabel('Name for apps and agents').fill('Two Words');
  await expect(page.getByRole('alert')).toContainText('small letters');
  await page.getByLabel('Name for apps and agents').fill('packer');
  await page.keyboard.press('Escape');
  await expect(part(page, 'packer')).toBeVisible();
  // Off, on again, a copy, and away.
  await square(page, 'packer').click();
  await page.keyboard.press('d');
  await expect.poll(async () => (await saved(page, 'refunds')).agents[0].off).toBe(true);
  await page.keyboard.press('d');
  await expect.poll(async () => (await saved(page, 'refunds')).agents[0].off).toBeUndefined();
  await page.keyboard.press('Control+d');
  await expect(part(page, 'packer-2')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(part(page, 'packer-2')).toHaveCount(0);
  await expect.poll(async () => Boolean(await saved(page, 'packer-2'))).toBe(true);

  await page.keyboard.press('Control+f');
  await page.getByLabel('Name of a tool or agent').fill('pack');
  await page.getByRole('button', { name: /^packer/ }).last().click();
  await expect(part(page, 'packer')).toHaveClass(/selected/);

  await page.keyboard.press('Shift+S');
  await page.getByLabel('Text of the note').fill('Pays **only** with a receipt');
  await page.keyboard.press('Escape');
  await expect(page.locator('.svelte-flow__node-note strong')).toHaveText('only');
  await expect.poll(async () => (await saved(page, 'front-desk')).notes?.[0]?.text).toBe('Pays **only** with a receipt');

  const zoom = () => page.locator('.svelte-flow__viewport').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).a);
  const before = await zoom();
  const box = (await page.getByRole('region', { name: 'Graph' }).boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(zoom).toBeLessThan(before);
  await page.screenshot({ path: 'shots/agent-canvas.png' });
  await page.keyboard.press('1');
  await expect(page.locator('.svelte-flow__node-note')).toBeInViewport();
  await page.locator('.svelte-flow__node-note').click({ position: { x: 20, y: 40 } });
  await page.keyboard.press('Delete');
  await expect(page.locator('.svelte-flow__node-note strong')).toHaveCount(0);
  });
});

test('steps run in order, in rounds, and get new ones in between', async ({ page }) => {
  await make(page, /^Write and review/);
  await expect(page.getByText('again, at most 3 rounds')).toBeVisible();
  await square(page, 'write-and-review').dblclick();
  await page.getByLabel('Maximum rounds').fill('1');
  await page.keyboard.press('Escape');
  await button(page, 'Add step before critic').click();
  await button(page, /^New agent/).click();
  await expect(part(page, 'helper')).toBeVisible();
  await page.screenshot({ path: 'shots/agent-loop.png' });
  await ask(page, 'A notice');
  await expect(page.getByRole('region', { name: 'Logs' }).locator('header')).toContainText('Done');
  await expect(steps(page).filter({ hasText: 'Agent helper' })).toBeVisible();
  await button(page, 'Hide logs').click();
  await expect(chat(page)).toHaveCount(0);
});

test.describe('with refused forms', () => {
  test.use({ refusals: true });
  test('tools: a web request, and an MCP server from the settings on its page', async ({ page }) => {
  test.slow();
  await make(page, /^Empty/);
  await openPage(page, 'Tools');
  await button(page, 'calculate').click();
  await page.getByLabel('sum required').fill('6*7');
  await button(page, 'Test it').click();
  await expect(page.getByLabel('Result')).toHaveText('42');

  await button(page, 'New tool').click();
  await page.getByRole('radio', { name: /^Web request/ }).check();
  await page.getByLabel('Name of the tool').fill('find_parcel');
  await page.getByLabel('Address', { exact: true }).fill('https://{host}/x');
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('Describe what it does');
  await page.getByLabel('What it does').fill('Finds a parcel');
  await page.getByLabel('Address', { exact: true }).fill('https://parcels.test/{number}');
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('number');
  await page.screenshot({ path: 'shots/new-tool-request.png' });
  await button(page, 'Save').click();
  await expect(button(page, 'find_parcel')).toBeVisible();

  await button(page, 'New tool').click();
  await page.getByRole('radio', { name: /^MCP server/ }).check();
  await page.getByLabel('Settings from its web page').fill(JSON.stringify({ mcpServers: { harbour: { command: process.execPath, args: [resolve('tests/fixtures/mcp.mjs')], env: { HARBOUR: 'Boots!' } } } }));
  await button(page, 'Save').click();
  await expect(page.getByRole('row', { name: /^harbour/ })).toContainText('2 tools', { timeout: 20_000 });
  await page.screenshot({ path: 'shots/agent-tools.png' });
  await openPage(page, 'Agents');
  if (await button(page, 'All agents').count()) await button(page, 'All agents').click();
  await button(page, 'agent').click();
  await button(page, 'Add').click();
  await button(page, /^harbour/).click();
  await button(page, /^tide/).click();
  await ask(page, 'call tide {"harbour":"Whitby"}');
  await button(page, 'Allow').click();
  await expect(chat(page).locator('.said strong')).toHaveText('High tide in Whitby at 04:10. Boots!');
  });
});

test('the answer after a tool appears word by word', async ({ page, app }) => {
  writeFileSync(join(app, 'boat.txt'), 'Berth 27');
  await make(page, /^Knows your files/);
  await square(page, 'file-finder').dblclick();
  await page.getByLabel('Folder for files').fill(app);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved(page, 'file-finder')).folder).toBe(app);
  await ask(page, 'Answer slowly: call read_file {"path":"boat.txt"}');
  // The first words are there while the last one is not written yet.
  await expect(chat(page).locator('.said')).toContainText('First word');
  expect(await chat(page).locator('.said').innerText()).not.toContain('last.');
  await expect(button(page, 'Stop run')).toBeVisible();
  await expect(chat(page).locator('.said')).toHaveText('First word, then the last.');
});

test('the canvas: two fingers zoom, borders are easy to take, and the graph stays readable under a high lower part', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 820 });
  await make(page, /^Empty/);
  const zoom = () => page.locator('.svelte-flow__viewport').evaluate((v) => Number(/scale\(([\d.]+)\)/.exec((v as HTMLElement).style.transform)![1]));
  const canvas = (await page.locator('.svelte-flow').boundingBox())!;
  await page.waitForTimeout(300);
  // A pinch arrives as small turns of a wheel with Ctrl held.
  await page.mouse.move(canvas.x + 200, canvas.y + 150);
  const before = await zoom();
  await page.keyboard.down('Control');
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 3);
  await expect.poll(zoom).toBeLessThan(before * 0.8);
  for (let i = 0; i < 16; i++) await page.mouse.wheel(0, -3);
  await expect.poll(zoom).toBeGreaterThan(before * 0.95);
  await page.keyboard.up('Control');
  // The bar with the headings moves the border too. Nothing is marked on the way.
  await page.getByRole('button', { name: /^Logs/ }).click();
  const dock = page.locator('.dock');
  const high = async () => (await dock.boundingBox())!.height;
  const marked = () => page.evaluate(() => getSelection()!.toString());
  const bar = (await dock.locator('.steps > header').boundingBox())!;
  const first = await high();
  await page.mouse.move(bar.x + 200, bar.y + 20);
  await page.mouse.down();
  await page.mouse.move(bar.x + 180, bar.y - 60, { steps: 4 });
  expect(await marked()).toBe('');
  await page.mouse.up();
  expect(Math.abs((await high()) - first - 80)).toBeLessThan(8);
  // The mouse rests on the line first, and then takes it a few pixels beside.
  const line = (await dock.locator('> .handle').boundingBox())!;
  await page.mouse.move(700, line.y + 6);
  await page.waitForTimeout(100);
  await page.mouse.move(700, line.y + 10);
  await page.mouse.down();
  await page.mouse.move(700, 60, { steps: 4 });
  expect(await marked()).toBe('');
  await page.mouse.up();
  // As high as it goes, there is still room for the graph, and no button lies over it.
  await expect.poll(async () => Math.round((await page.locator('.canvas').boundingBox())!.height)).toBe(210);
  await expect.poll(zoom).toBeGreaterThan(0.55);
  await page.waitForTimeout(200);
  const over = await page.evaluate(() => { const boxes = (s: string) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()); const canvas = document.querySelector('.canvas')!.getBoundingClientRect(); const nodes = boxes('.svelte-flow__node'); const buttons = boxes('.canvas .run, .canvas .bar'); return { hit: nodes.some((n) => buttons.some((b) => n.left < b.right && n.right > b.left && n.top < b.bottom && n.bottom > b.top)), inside: nodes.every((n) => n.top >= canvas.top && n.bottom <= canvas.bottom + 1) }; });
  expect(over).toEqual({ hit: false, inside: true });
  await page.screenshot({ path: 'shots/agent-low-canvas.png' });
});

test('the chat gets wider with the mouse and with the keys, and stays so', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 800 });
  await make(page, /^Empty/);
  await ask(page, 'Hello there');
  await expect(chat(page)).toContainText('Test reply');
  const line = page.getByRole('separator', { name: 'Width of the chat' });
  const wide = async () => (await chat(page).boundingBox())!.width;
  const before = await wide();
  const at = (await line.boundingBox())!;
  await page.mouse.move(at.x + 4, at.y + 100);
  await page.mouse.down();
  await page.mouse.move(at.x + 304, at.y + 100, { steps: 5 });
  await page.mouse.up();
  expect(Math.abs((await wide()) - before - 300)).toBeLessThan(15);
  await page.screenshot({ path: 'shots/agent-wide-chat.png' });
  const dragged = await wide();
  await line.press('ArrowLeft');
  await expect.poll(wide).toBeLessThan(dragged - 40);
  const chosen = await wide();
  await page.reload();
  await openPage(page, 'Agents');
  await button(page, 'agent').click();
  await page.getByRole('button', { name: /^Logs/ }).click();
  await expect.poll(async () => Math.abs((await wide().catch(() => 0)) - chosen)).toBeLessThan(3);
  await line.dblclick();
  await expect.poll(async () => Math.abs((await wide()) - before)).toBeLessThan(3);
  // Far beyond the edge, both sides stay usable.
  const now = (await line.boundingBox())!;
  await page.mouse.move(now.x + 4, now.y + 100);
  await page.mouse.down();
  await page.mouse.move(1495, now.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByLabel('Stop before every tool')).toBeInViewport();
});

test('fits a small window, and a run of another app shows up', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 560 });
  await make(page, /^Empty/);
  await ask(page, 'Hello there');
  await expect(chat(page)).toContainText('Test reply');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'shots/agent-small.png' });
  const { port, key } = await call(page, 'settings');
  // From outside the page: the built page may only talk to its own address.
  const answer = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: '{"model":"agent/agent","messages":[{"role":"user","content":"From outside"}]}' }).then((r) => r.json());
  expect(answer.choices[0].message.content).toContain('Test reply');
  await expect(page.getByLabel('Earlier conversations').getByRole('option', { name: 'Another app: From outside' })).toBeAttached();
  await button(page, 'Code').click();
  const program = page.getByLabel('Program', { exact: true });
  // The whole agent, and then the one in the app.
  await expect(program).toContainText('agent = Agent(');
  await page.getByLabel('Python package').selectOption('Google ADK');
  await expect(program).toContainText('agent = LlmAgent(');
  await page.getByRole('radio', { name: 'Uses it' }).click();
  await page.getByLabel('Python package').selectOption('Google ADK');
  await expect(page.getByLabel('Program', { exact: true })).toContainText('model=AnthropicLlm(model="agent/agent", client=client)');
  await expect(page.getByLabel('Program', { exact: true })).toContainText('YOUR_API_KEY');
  await button(page, 'Copy: Program').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(key);
});
