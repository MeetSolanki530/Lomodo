import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { wavBytes } from '../../src/lib/wav.ts';
import { expect, openPage, openPart, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const open = openPage;
/** A call in the list of the API, by what it does. The list shows its address. */
const endpoint = (page: Page, does: string) => page.locator(`.call[title^="${does}"]`).first();
async function load(page: Page) {
  await pickModel(page, 'Alpha 1B');
  await ready(page, 'Alpha 1B');
}
/** The chat is open, and this model is loaded in it. The first start of the service takes a while on a busy PC. */
async function ready(page: Page, name: string) {
  await expect(page.locator('.ask h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[popovertarget=chat-model-menu] .name')).toHaveText(name, { timeout: 15_000 }); await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
}
async function ask(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.keyboard.press('Enter');
}
/** Chooses the model of a tool in the Playground, and waits until it is loaded. */
async function chooseModel(page: Page, name: string) {
  await page.locator('main .model select').selectOption({ label: name });
  await loaded(page, name);
}
async function loaded(page: Page, name: string) {
  await expect(page.locator('main .model option:checked')).toHaveText(name);
  await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
}
/** Labels written by us. User content and list rows are marked data-content. */
const labels = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('button, label, legend, h1, h2, dt, summary, p, span')]
    .filter((e) => !e.closest('[data-content]') && !e.querySelector('button, label, span') && e.checkVisibility())
    .map((e) => e.innerText.trim().toLowerCase()).filter(Boolean));

for (const theme of ['light', 'dark'] as const) {
  test(`screens in ${theme} do not repeat a label`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await load(page);
    await ask(page, 'What does this test show?');
    await expect(button(page, 'Try again')).toBeVisible();
    for (const screen of ['Chat', 'Talk', 'Characters', 'Agents', 'Transcribe', 'Models', 'Downloads', 'Skills', 'Embeddings', 'Decisions', 'Library', 'API', 'Settings']) {
      await open(page, screen);
      if (screen === 'Models') {
        await button(page, /Beta-2B/).click();
        await expect(page.getByText('Choose a size')).toBeVisible();
      }
      if (screen === 'Downloads') await button(page, 'Alpha 1B').click();
      const seen = await labels(page);
      expect(seen.length).toBeGreaterThan(3);
      // The model is in the bar on every page, so in the chat it stands there and in the message box.
      if (screen === 'Chat') seen.splice(seen.lastIndexOf('alpha 1b'), 1);
      expect(seen.filter((l, i) => seen.indexOf(l) !== i), `${screen} repeats`).toEqual([]);
      await page.screenshot({ path: `shots/${screen.toLowerCase()}-${theme}.png` });
    }
  });
}

test('chat: send, stop, and find it again after a restart of the page', async ({ page }) => {
  await load(page);
  await ask(page, 'Hello');
  await expect(page.getByText('Thought for')).toBeVisible();
  await expect(page.getByText('41.5 tokens/s')).toBeVisible();
  await ask(page, 'a long one');
  await button(page, 'Stop').click();
  await expect(page.getByText('This answer was stopped.')).toBeVisible();
  await page.reload();
  await button(page, 'Hello').click();
  await expect(page.getByRole('log')).toContainText('Test reply with code.');
  await page.keyboard.press('Control+n');
  await expect(page.getByRole('log')).toHaveCount(0);
  await page.getByRole('button', { name: 'Delete: Hello' }).click();
  await button(page, 'Delete').click();
  await page.reload();
  await expect(button(page, 'New chat')).toBeVisible();
  await expect(button(page, 'Hello')).toHaveCount(0);
});

test.describe('with a refused request', () => {
  test.use({ refusals: true });
  test('a message that is too long is explained, and the chat still works', async ({ page }) => {
    await load(page);
    await ask(page, 'x'.repeat(30_000));
    await expect(page.getByRole('alert')).toHaveText(/too long for the model/);
    await ask(page, 'Hello again');
    await expect(page.getByRole('log')).toContainText('Test reply with code.');
    await expect(page.getByText(/no longer sees its oldest messages/)).toBeVisible();
    await page.screenshot({ path: 'shots/shortened.png' });
  });
});

test('shows thinking as formatted text, sides, live speed and PC usage', async ({ page }) => {
  await load(page);
  await ask(page, 'a long one');
  await expect(button(page, 'Stop')).toBeVisible();
  await expect(page.locator('details strong')).toHaveText('question');
  // While the answer is still being written:
  await expect(page.getByText(/^\d+\.\d tokens\/s$/)).toBeVisible();
  await expect(button(page, 'Stop')).toBeVisible();
  const usage = page.getByLabel('PC usage');
  for (const text of ['GPU', '92%', '1.0 / 4.0 GB', 'CPU', 'RAM']) await expect(usage).toContainText(text);
  const [question, answer] = [(await page.locator('.question').boundingBox())!, (await page.locator('.answer').boundingBox())!];
  expect(question.x).toBeGreaterThan(answer.x + 100);
  expect(Math.abs(question.x + question.width - answer.x - answer.width)).toBeLessThan(2);
  await page.screenshot({ path: 'shots/live.png' });
  await button(page, 'Stop').click();
});

test.describe('with a model that hears and speaks', () => {
  test.use({ models: ['Omni 2B'] });
  test('record, attach a sound, and read the answer aloud', async ({ page }) => {
    await pickModel(page, 'Omni 2B');
    await button(page, 'Record').click();
    await page.waitForTimeout(1800);
    await button(page, 'Stop recording').click();
    await expect(page.getByLabel('Attached sound')).toBeVisible();
    await button(page, 'Send').click();
    await expect(page.getByRole('log')).toContainText('I hear a sound.');
    const player = page.locator('.question').getByRole('group', { name: 'Attached sound' });
    await expect(player).toContainText(/0:00 \/ 0:0[1-9]/);
    await player.getByRole('button', { name: 'Play' }).click();
    await expect(player.getByRole('button', { name: 'Pause' })).toBeVisible();
    // It plays to the end, and can be heard again from any place.
    await expect(player.getByRole('button', { name: 'Play' })).toBeVisible();
    await player.getByLabel('Position').fill('0.2');
    expect(await player.locator('audio').evaluate((a: HTMLAudioElement) => a.currentTime)).toBeCloseTo(0.2, 1);
    await expect(page.locator('audio[controls]')).toHaveCount(0);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({ path: `shots/player-${theme}.png` });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    // Windows reads, and the model is not asked.
    const asked: string[] = [];
    page.on('request', (one) => { if (/\/app\/(voice|speech)$/.test(one.url())) asked.push(new URL(one.url()).pathname); });
    await button(page, 'Read aloud').click();
    await expect(button(page, 'Stop reading')).toBeVisible();
    await expect(button(page, 'Read aloud')).toBeVisible({ timeout: 20_000 });
    expect([...new Set(asked)]).toEqual(['/app/voice']);
    await page.screenshot({ path: 'shots/voice.png' });
    await open(page, 'API');
    await endpoint(page, 'Write down a recording').click();
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last()).toContainText('Hello from my own PC.');
    await endpoint(page, 'Read a text aloud').click();
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last().getByRole('button', { name: 'Play' })).toBeVisible();
    await openPart(page, 'Sound');
    await page.getByLabel('Voice', { exact: true }).selectOption('male');
    await page.getByLabel('Read every answer aloud').check();
    await open(page, 'Chat');
    await ask(page, 'Say something long');
    await button(page, 'Stop').click();
    await ask(page, 'Say something');
    await expect(button(page, 'Stop reading')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('load, switch off and delete a model', async ({ page }) => {
  await open(page, 'Downloads');
  await button(page, 'Load: Alpha 1B').click();
  await ready(page, 'Alpha 1B');
  await open(page, 'Downloads');
  await expect(page.getByText('In use', { exact: true })).toBeVisible();
  await page.locator('[popovertarget=model-menu]').click();
  const menu = page.getByLabel('Your models');
  await menu.getByRole('button', { name: 'Unload' }).click();
  await expect(menu).toBeHidden();
  await expect(button(page, 'Load: Alpha 1B')).toBeEnabled();
  await button(page, 'Alpha 1B').click();
  await expect(page.locator('main dl')).toContainText('Maximum context');
  await button(page, 'Delete from PC').click();
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
});

test('the message box: always at the bottom, one line, more lines, and the search for chats', async ({ page }) => {
  await load(page);
  const place = async (selector: string) => (await page.locator(selector).boundingBox())!;
  const height = async () => Math.round((await place('form')).height);
  const [area, title, box] = [await place('main section'), await place('h1'), await place('form')];
  expect(title.y).toBeGreaterThan(area.y + 100);
  expect(area.y + area.height - box.y - box.height).toBeLessThan(24);
  expect(Math.abs(box.x - area.x - (area.x + area.width - box.x - box.width))).toBeLessThan(2);
  expect(await height()).toBeLessThan(56);
  await page.getByLabel('Message').fill('A longer question that no longer fits next to the buttons, so it gets the whole width of the box and stands above them');
  await expect.poll(height).toBeGreaterThan(80);
  await page.screenshot({ path: 'shots/box-tall.png' });
  await page.getByLabel('Message').fill('');
  await expect.poll(height).toBeLessThan(56);
  await ask(page, 'Apples');
  await expect(button(page, 'Try again')).toBeVisible();
  expect(Math.abs((await place('.bottom form')).y - box.y)).toBeLessThan(2);
  await button(page, 'New chat').click();
  await ask(page, 'Pears');
  await expect(button(page, 'Try again')).toBeVisible();
  await button(page, 'Search chats').click();
  await page.keyboard.type('app');
  await expect(button(page, 'Apples')).toBeVisible();
  await expect(button(page, 'Pears')).toHaveCount(0);
  await page.keyboard.type('x');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pears')).toBeVisible();
});

test('the name is a drawing, and only what was said can be selected', async ({ page }) => {
  await load(page);
  await expect(page.getByRole('img', { name: 'Lomodo' })).toBeVisible();
  await ask(page, 'Hello');
  await expect(button(page, 'Try again')).toBeVisible();
  await page.getByLabel('Message').blur();
  await page.keyboard.press('Control+a');
  const marked = await page.evaluate(() => getSelection()!.toString());
  expect(marked).toContain('Test reply with');
  for (const label of ['Lomodo', 'Settings', 'GPU memory', 'Chats']) expect(marked).not.toContain(label);
});

test('thoughts pass by in a low panel, which can be opened and folds up when the answer begins', async ({ page }) => {
  await load(page);
  await ask(page, 'slow thoughts');
  const panel = page.locator('details .thought');
  const height = async () => (await panel.boundingBox())?.height ?? 0;
  await expect(page.locator('details')).toContainText('a quarter to nine');
  // Low, with the newest thought in sight, and a clock.
  expect(await height()).toBeLessThan(125);
  await expect(panel.locator('p')).toHaveCount(1);
  await expect(panel).not.toContainText('**');
  await expect(page.locator('summary')).toContainText(/Thinking\s*\d+ s/);
  await page.screenshot({ path: 'shots/thinking-panel.png' });
  // Scrolling up stays there while more is thought.
  const top = () => panel.evaluate((e) => e.scrollTop);
  expect(await top()).toBeGreaterThan(0);
  await panel.hover();
  await page.mouse.wheel(0, -2000);
  await expect.poll(top).toBe(0);
  await page.waitForTimeout(400);
  expect(await top()).toBe(0);
  await page.getByText('Show all').click();
  await expect.poll(height).toBeGreaterThan(200);
  // The arrow points up, exactly.
  expect(await page.locator('.all svg').evaluate((e) => getComputedStyle(e).transform)).toMatch(/^matrix\(-1, [-.\de]+, [-.\de]+, -1, 0, 0\)$/);
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/thinking-all.png' });
  await expect(panel.locator('li').first()).toBeVisible();
  await page.getByText('Show less').click();
  await expect.poll(height).toBeLessThan(125);
  await expect(page.getByText('Thought for')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('details')).not.toHaveAttribute('open');
  await expect(page.getByRole('log')).toContainText('Test reply');
});

test('opening the thinking stays where it is, and the list of chats can be hidden', async ({ page }) => {
  await load(page);
  await page.setViewportSize({ width: 1180, height: 480 });
  for (const text of ['show code', 'show code and much thinking']) {
    await ask(page, text);
    await expect(button(page, 'Try again')).toBeVisible();
  }
  const summary = page.locator('summary').last();
  await summary.scrollIntoViewIfNeeded();
  const before = (await summary.boundingBox())!.y;
  await summary.click();
  await expect(page.locator('details[open]')).toContainText('step 40');
  await page.waitForTimeout(300);
  expect(Math.abs((await summary.boundingBox())!.y - before)).toBeLessThan(3);
  // The next question is followed to its end again.
  await ask(page, 'Hello');
  await expect(page.getByText('41.5 tokens/s').last()).toBeInViewport();
  await button(page, 'Hide sidebar').click();
  await expect(button(page, 'Search chats')).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'New chat')).toBeVisible();
  await page.screenshot({ path: 'shots/no-list.png' });
  await expect(button(page, 'Search chats')).toHaveCount(0);
  await button(page, 'Show sidebar').click();
  await expect(button(page, 'show code')).toBeVisible();
  await page.keyboard.press('Control+b');
  await expect(button(page, 'Search chats')).toHaveCount(0);
});

test('API: the code is always the request beside it', async ({ page }) => {
  await load(page);
  await open(page, 'API');
  const request = page.getByLabel('Request', { exact: true });
  const code = page.getByRole('tabpanel');
  await expect(code).toContainText('content": "My bread dough');
  await expect(code).not.toContainText('stream');
  await page.getByLabel('Stream').check();
  await expect(code).toContainText('stream=True,');
  await expect(code).toContainText('for part in reply:');
  await page.getByLabel('Thinking').uncheck();
  await expect(code).toContainText('"enable_thinking": False');
  await page.getByLabel('Test', { exact: true }).selectOption('Tool call');
  await expect(code).toContainText('track_parcel');
  await request.fill('{"model": "alpha", "messages": [{"role": "user", "content": "Where is my scarf?"}], "temperature": 0.3}');
  await expect(code).toContainText('temperature=0.3,');
  await expect(code).toContainText('Where is my scarf?');
  await page.getByRole('radio', { name: 'JavaScript' }).click();
  await expect(code).toContainText('messages: [{ role: "user", content: "Where is my scarf?" }],');
  await page.getByRole('radio', { name: 'curl' }).click();
  await expect(code).toContainText('"temperature": 0.3');
  await request.fill('{"model": ');
  await expect(code).toContainText('isn’t valid JSON yet');
  await expect(button(page, 'Copy: Example code')).toHaveCount(0);
});

test('the plus shows what can be added, and takes other kinds of pictures', async ({ page }) => {
  await load(page);
  await button(page, 'Add').click();
  const menu = page.locator('#add-menu');
  await expect(menu.getByRole('button', { name: /^Image/ })).toContainText('PNG, JPEG, WebP, GIF, BMP');
  // This model only sees.
  await expect(menu.getByRole('button', { name: /^Sound/ })).toBeDisabled();
  await expect(menu.getByRole('button', { name: /^Sound/ })).toContainText('This model can’t hear');
  await page.screenshot({ path: 'shots/add.png' });
  const chosen = page.waitForEvent('filechooser');
  await menu.getByRole('button', { name: /^Image/ }).click();
  await expect(menu).toBeHidden();
  const webp = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 30);
    canvas.getContext('2d')!.fillRect(0, 0, 20, 30);
    return [...new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp' })).arrayBuffer())];
  });
  await (await chosen).setFiles([{ name: 'a.webp', mimeType: 'image/webp', buffer: Buffer.from(webp) }]);
  await expect(page.getByAltText('Attached image')).toHaveAttribute('src', /^data:image\/png;base64/);
  await page.locator('input[type=file]').setInputFiles({ name: 'b.gif', mimeType: 'image/gif', buffer: Buffer.from('no picture') });
  await expect(page.getByText('This file couldn’t be read as an image.')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'c.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await expect(page.getByText('c.pdf couldn’t be read. It may be damaged, or not be text.')).toBeVisible();
  await button(page, 'Send').click();
  await expect(page.getByRole('log')).toContainText('I see an image.');
});

test('code in an answer has its language and can be copied', async ({ page }) => {
  await load(page);
  await ask(page, 'show code');
  const block = page.locator('.answer .code');
  await expect(block.locator('.head span')).toHaveText('Python');
  await expect(block.locator('.hljs-comment')).toHaveText('# note');
  await block.getByRole('button', { name: 'Copy code' }).click();
  await expect(block.getByRole('button')).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText().then((t) => t.replaceAll('\r', '')))).toBe('# note\nprint("hi")');
  await expect(block.getByRole('button')).toHaveText('Copy code');
});

test.describe('thinking', () => {
  test.use({ models: ['Alpha 1B', 'Levels'] });
  test('is on or off, or has the levels of the model, and is kept for each model', async ({ page }) => {
    const opener = page.locator('[popovertarget=chat-model-menu]');
    const menu = page.locator('#chat-model-menu');
    const options = (model: string) => page.getByRole('radiogroup', { name: `Thinking of ${model}` }).getByRole('radio');
    await load(page);
    // One button with the name of the model. Its list has a fixed place for how the model in use thinks.
    await expect(opener).toHaveCount(1);
    await expect(opener).toHaveText('Alpha 1B');
    const places = () => menu.locator('li .size').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().right)));
    await opener.click();
    await expect(options('Alpha 1B')).toHaveText(['On', 'Off']);
    await expect(options('Alpha 1B').first()).toBeChecked();
    const before = await places();
    expect(new Set(before).size).toBe(1);
    await page.screenshot({ path: 'shots/thinking.png' });
    await options('Alpha 1B').last().click();
    await expect(options('Alpha 1B').last()).toBeChecked();
    await page.keyboard.press('Escape');
    await ask(page, 'Hello');
    await expect(button(page, 'Try again')).toBeVisible();
    await expect(page.getByText('Thought for')).toHaveCount(0);
    // Another model. The columns stay where they were.
    await button(page, 'New chat').click();
    await opener.click();
    await menu.getByRole('button', { name: 'Load Levels' }).click();
    await ready(page, 'Levels');
    await opener.click();
    expect(await places()).toEqual(before);
    await expect(options('Levels')).toHaveText(['Off', 'Low', 'Medium', 'High', 'Extra high']);
    await expect(options('Levels').nth(2)).toBeChecked();
    expect((await options('Levels').last().boundingBox())!.height).toBeLessThan(40);
    await page.screenshot({ path: 'shots/levels.png' });
    await options('Levels').last().click();
    await page.keyboard.press('Escape');
    await ask(page, 'which level');
    await expect(page.getByRole('log')).toContainText('Level: xhigh');
    // Each model keeps its own, also after a restart of the page. The arrows work as well.
    await page.reload();
    await opener.click();
    await expect(options('Levels').last()).toBeChecked();
    await options('Levels').last().focus();
    await page.keyboard.press('ArrowRight');
    await expect(options('Levels').first()).toBeFocused();
    await menu.getByRole('button', { name: 'Load Alpha 1B' }).click();
    await ready(page, 'Alpha 1B');
    await opener.click();
    await expect(options('Alpha 1B').last()).toBeChecked();
  });
});

test.describe('Embeddings and Decisions', () => {
  test.use({ models: ['Embed Small', 'Judge Small'] });
  test('show an example, send from every field, and fit a small window', async ({ page }) => {
    await open(page, 'Embeddings');
    await button(page, 'Fill in an example').click();
    await expect(page.getByText('6 texts')).toBeVisible();
    await chooseModel(page, 'Embed Small');
    await page.getByLabel('Texts to search').press('Control+Enter');
    await expect(page.locator('main ol li')).toHaveCount(6);
    await expect(button(page, 'Fill in an example')).toHaveCount(0);
    await open(page, 'Decisions');
    await page.getByRole('radio', { name: 'One of several' }).click();
    await button(page, 'Fill in an example').click();
    await expect(page.getByLabel('Possible answers')).toHaveValue('Returns and repairs\nLate parcels\nInvoices');
    await chooseModel(page, 'Judge Small');
    await button(page, 'Decide').click();
    await expect(page.locator('main ol li')).toHaveCount(3);
    await page.setViewportSize({ width: 680, height: 560 });
    // The parts stand under each other, and none covers another.
    const boxes = await page.locator('main .input > *, main .foot, main section').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map(({ top, bottom }) => [Math.round(top), Math.round(bottom)]));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]![0]).toBeGreaterThanOrEqual(boxes[i - 1]![1]! - 1);
    await page.locator('main ol li').last().scrollIntoViewIfNeeded();
    await expect(page.locator('main ol li').last()).toBeInViewport();
  });
});

test('Models: what this PC can run, its sizes beside it, and no second download', async ({ page }) => {
  await open(page, 'Models');
  const row = (name: string) => page.getByRole('row', { name: new RegExp(name) });
  const sizes = page.getByRole('complementary', { name: 'Sizes' });
  await expect(row('Beta-2B')).toContainText(/GPU\s*12\.3K/);
  await expect(row('Giant-70B')).toHaveCount(0);
  await expect(sizes).toHaveCount(0);
  await page.getByLabel('Only what this PC can run').uncheck();
  await expect(row('Giant-70B')).toContainText('Too large');
  await expect(row('Giant-70B')).toContainText('20 Dec 2026');
  await page.getByLabel('Order').selectOption('Recently updated');
  await expect(page.locator('td.name button').first()).toHaveText('Giant-70B');
  await button(page, 'Giant-70B').click();
  await expect(sizes.getByRole('radio')).toBeDisabled();
  await expect(button(page, 'Download')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(sizes).toHaveCount(0);
  await page.getByLabel('Only what this PC can run').check();
  await page.getByLabel('Search Hugging Face').fill('giant');
  await expect(page.getByText('Nothing found that this PC can run.')).toBeVisible();
  await button(page, 'Show larger ones too').click();
  await expect(row('Giant-70B')).toBeVisible();
  // A size that is already here is loaded, and not downloaded again.
  await page.getByLabel('Search Hugging Face').fill('beta');
  await button(page, 'Beta-2B').click();
  await expect(sizes).toContainText('GPU, best choice');
  await button(page, 'Download').click();
  await expect(page.locator('.card').first().getByRole('button', { name: 'Load', exact: true })).toBeVisible({ timeout: 20_000 });
  await open(page, 'Models');
  await button(page, 'Beta-2B').click();
  await expect(sizes).toContainText('on this PC');
  await expect(button(page, 'Download')).toHaveCount(0);
  await page.screenshot({ path: 'shots/models-owned.png' });
  await sizes.getByRole('button', { name: 'Load' }).click();
  await ready(page, 'Beta 2B');
});

test.describe('a model that nobody uses', () => {
  test.use({ idle: 0.05 });
  test('is unloaded, and comes back with the next message', async ({ page }) => {
    await load(page);
    await open(page, 'Downloads');
    await expect(page.getByText('In use', { exact: true })).toBeVisible();
    await expect(button(page, 'Load: Alpha 1B')).toBeVisible({ timeout: 15_000 });
    await open(page, 'Chat');
    // It is still the chosen model.
    await expect(page.locator('[popovertarget=chat-model-menu]')).toHaveText('Alpha 1B');
    await page.locator('[popovertarget=chat-model-menu]').click();
    await expect(page.locator('#chat-model-menu')).toContainText('Loads when used');
    await page.screenshot({ path: 'shots/resting.png' });
    await page.keyboard.press('Escape');
    await ask(page, 'Are you awake?');
    await expect(page.getByRole('log')).toContainText('Test reply with code.', { timeout: 15_000 });
    await openPart(page, 'Running a model');
    await page.getByLabel('Unload when not used').selectOption('After 1 minute');
    await page.reload();
    await expect(page.getByLabel('Unload when not used')).toHaveValue('1');
  });
});

test.describe('Downloads', () => {
  test.use({ models: ['Omni 2B', 'Alpha 1B', 'Embed Small', 'Ears Small'] });
  test('is a table that can be sorted, with the details beside it', async ({ page }) => {
    await open(page, 'Downloads');
    const names = page.locator('td.name button');
    await expect(page.getByRole('heading', { name: /^4 models on this PC, \d+ MB$/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Omni 2B/ })).toContainText('Chat, images, sound, voice');
    await expect(page.getByRole('row', { name: /Embed Small/ })).toContainText('Search by meaning');
    await page.getByRole('columnheader', { name: 'Name' }).getByRole('button').click();
    await expect(names).toHaveText(['Alpha 1B', 'Ears Small', 'Embed Small', 'Omni 2B']);
    await page.getByRole('columnheader', { name: 'Name' }).getByRole('button').click();
    await expect(names.first()).toHaveText('Omni 2B');
    await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
    // Nothing is chosen at first. A second click, the button and Esc close the details again.
    const details = page.getByRole('complementary', { name: 'Details' });
    await expect(details).toHaveCount(0);
    await page.getByRole('row', { name: /Ears Small/ }).click({ position: { x: 300, y: 10 } });
    await expect(details.getByRole('heading')).toHaveText('Ears Small');
    await expect(details).toContainText('The GPU');
    await page.screenshot({ path: 'shots/downloads-table.png' });
    await button(page, 'Ears Small').click();
    await expect(details).toHaveCount(0);
    // Only models for the chat can load when the app starts, and only one.
    await button(page, 'Ears Small').click();
    await expect(page.getByLabel('Load when Lomodo starts')).toHaveCount(0);
    await button(page, 'Alpha 1B').click();
    await page.getByLabel('Load when Lomodo starts').check();
    await expect(page.getByRole('row', { name: /Alpha 1B/ })).toContainText('Loads at start');
    await page.screenshot({ path: 'shots/downloads-start.png' });
    await button(page, 'Omni 2B').click();
    await page.getByLabel('Load when Lomodo starts').check();
    await expect(page.getByText('Loads at start')).toHaveCount(1);
    await page.reload();
    await expect(page.getByRole('row', { name: /Omni 2B/ })).toContainText('Loads at start');
    await button(page, 'Omni 2B').click();
    await page.getByLabel('Load when Lomodo starts').uncheck();
    await expect(page.getByText('Loads at start')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await button(page, 'Omni 2B').click();
    await button(page, 'Change name').click();
    await page.keyboard.press('Escape');
    await expect(details).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await button(page, 'Omni 2B').click();
    await button(page, 'Close').click();
    await expect(details).toHaveCount(0);
  });
});

test.describe('a model that does not start', () => {
  test.use({ models: ['Alpha 1B', 'broken 1B'], refusals: true });
  test('says why, offers to load it again, and goes away by itself', async ({ page }) => {
    const alert = page.getByRole('alert');
    await pickModel(page, 'broken 1B');
    await expect(alert.getByRole('button', { name: 'Load again' })).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: 'shots/load-again.png' });
    await alert.getByRole('button', { name: 'Dismiss' }).click();
    await expect(alert).toHaveCount(0);
    await pickModel(page, 'broken 1B');
    // The same reason is said again.
    await alert.getByRole('button', { name: 'Load again' }).click({ timeout: 15_000 });
    await expect(alert.getByRole('button', { name: 'Load again' })).toBeVisible({ timeout: 15_000 });
    await page.mouse.move(600, 600);
    await expect(alert).toHaveCount(0, { timeout: 17_000 });
  });
  test('a question that is sent while a model loads waits for it', async ({ page }) => {
    await page.getByLabel('Message').fill('Hello');
    // Without a model, sending opens the list of them.
    await page.getByLabel('Message').press('Enter');
    await page.locator('#chat-model-menu').getByRole('button', { name: 'Load Alpha 1B' }).click();
    await page.getByLabel('Message').press('Enter');
    await expect(page.getByText('It is sent as soon as the model is loaded.')).toBeVisible();
    await expect(page.getByText('Test reply')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('It is sent as soon')).toHaveCount(0);
    await expect(page.getByLabel('Message')).toHaveValue('');
  });
});

test.describe('with many models', () => {
  test.use({ models: Array.from({ length: 12 }, (_, i) => `Model ${String(i + 1).padStart(2, '0')}`) });
  test('chooses from a list that stays small', async ({ page }) => {
    await page.locator('[popovertarget=chat-model-menu]').click();
    await expect(page.locator('#chat-model-menu li')).toHaveCount(12);
    expect((await page.locator('#chat-model-menu ul').boundingBox())!.height).toBeLessThan(400);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({ path: `shots/many-${theme}.png` });
    }
    await open(page, 'Downloads');
    await page.screenshot({ path: 'shots/many-downloads.png' });
    await open(page, 'Chat');
    await pickModel(page, 'Model 12');
    await ready(page, 'Model 12');
  });
});

test.describe('with two models of each kind', () => {
  test.use({ models: ['Ears Small', 'Ears Large', 'Embed Small', 'Embed Large', 'Judge Small', 'Judge Large'] });
  test('offers those that fit, on every page', async ({ page }) => {
    for (const [screen, kind] of [['Transcribe', 'Ears'], ['Embeddings', 'Embed'], ['Decisions', 'Judge']] as const) {
      await open(page, screen);
      await expect(page.locator('main .model option')).toHaveText(['Choose a model', `${kind} Large`, `${kind} Small`]);
      await page.screenshot({ path: `shots/two-${screen.toLowerCase()}.png` });
    }
  });
});

test.describe('on a new PC', () => {
  test.use({ models: [] });
  test('starts empty, then finds, downloads and runs a model', async ({ page }) => {
    // The greeting is the same as always. A question opens the list of models, which leads to new ones.
    await expect(page.locator('.ask h1')).toBeVisible();
    await page.screenshot({ path: 'shots/first-start.png' });
    await page.getByLabel('Message').fill('Hi');
    await page.keyboard.press('Enter');
    await expect(page.locator('#chat-model-menu')).toBeVisible();
    await expect(page.getByLabel('Message')).toHaveValue('Hi');
    await page.locator('#chat-model-menu').getByRole('button', { name: 'Find more models' }).click();
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await expect(page.getByRole('radio', { name: /Q4_K_M/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /BF16/ })).toBeDisabled();
    await page.getByRole('radio', { name: /Q8_0/ }).check();
    await expect(page.getByText('Part of it will run on the CPU')).toBeVisible();
    await page.getByRole('radio', { name: /Q4_K_M/ }).check();
    await button(page, 'Download').click();
    // The progress has its own page.
    await expect(button(page, 'Downloads')).toHaveAttribute('aria-current', 'page');
    await button(page, 'Cancel').click();
    await expect(page.getByText('Cancelled')).toBeVisible();
    await open(page, 'Downloads');
    await expect(page.getByText('Nothing here yet.')).toBeVisible();
    await button(page, 'Find a model').click();
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await button(page, 'Download').click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(page.getByText(/MB\/s, .+ left/)).toBeVisible();
    // The name stays on one line, next to the amount.
    expect((await page.locator('.card .name').first().boundingBox())!.height).toBeLessThan(30);
    await page.screenshot({ path: 'shots/downloads.png' });
    // My models has only what is there.
    await open(page, 'Downloads');
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page.locator('main').getByText('Beta 2B')).toHaveCount(0);
    await button(page, 'Downloads').click();
    // When it is done it can be loaded there, and stands with the models.
    await expect(button(page, 'Load')).toBeVisible({ timeout: 20_000 });
    await open(page, 'Downloads');
    await expect(button(page, 'Load: Beta 2B')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await page.screenshot({ path: 'shots/downloads-done.png' });
    await button(page, 'Load: Beta 2B').click();
    await ready(page, 'Beta 2B');
    await open(page, 'Downloads');
    await expect(page.getByText('In use', { exact: true })).toBeVisible();
  });
});

test('API: real address, new key, and a test request', async ({ page }) => {
  await load(page);
  await open(page, 'API');
  const key = page.getByRole('textbox', { name: 'API key' });
  await expect(key).toHaveAttribute('type', 'password');
  const old = await key.inputValue();
  const status = page.locator('main').getByRole('status').last();
  // The first call is open from the start.
  await endpoint(page, 'Chat with a model').click();
  for (const [name, answer] of [['Chat with a model', 'Chat completions reply'], ['Ask, and keep the answer', 'Responses: My bread dough'], ['Show a kept answer', 'resp_1'], ['Chat in the Anthropic form', 'enable_thinking'], ['Measure a conversation', '"input_tokens": 12'], ['Show your models', '"model"'], ['Show one model', 'display_name']] as const) {
    await endpoint(page, name).click();
    await button(page, 'Send').click();
    await expect(status).toContainText(answer);
    await expect(status).toContainText(/Answer: 200, \d/);
    await page.screenshot({ path: `shots/api-${String(name).replace(/\W/g, '')}.png` });
  }
  // Markdown is formatted as in the chat.
  await endpoint(page, 'Chat with a model').click();
  await page.getByLabel('Stream').check();
  await button(page, 'Send').click();
  await expect(status.locator('.read code')).toHaveText('code');
  // Each kind of request, and an answer that comes word by word.
  await endpoint(page, 'Chat in the Anthropic form').click();
  const request = page.getByLabel('Request', { exact: true });
  await page.getByLabel('Test', { exact: true }).selectOption('JSON by schema');
  await expect(request).toHaveValue(/output_config/);
  await page.getByLabel('Test', { exact: true }).selectOption('Picture');
  await expect(request).toHaveValue(/image\/png/);
  await page.getByLabel('Thinking').check();
  await expect(request).toHaveValue(/budget_tokens/);
  await page.getByLabel('Stream').check();
  await page.getByLabel('Test', { exact: true }).selectOption('Tool call');
  await button(page, 'Send').click();
  await expect(status).toContainText('weather({})');
  await page.getByLabel('Test', { exact: true }).selectOption('Plain text');
  await expect(request).toHaveValue(/budget_tokens/);
  await request.fill((await request.inputValue()).replace('My bread', 'In a long answer: my bread'));
  await expect(page.getByLabel('Stream')).toBeChecked();
  await button(page, 'Send').click();
  await expect(status).toContainText('Test reply word word');
  await expect(status).toContainText('first words after');
  await expect(button(page, 'Stop')).toBeVisible();
  await page.screenshot({ path: 'shots/api-live.png' });
  await button(page, 'Stop').click();
  await expect(button(page, 'Send')).toBeEnabled();
  await expect(status).toContainText('Test reply word word');
  await expect(page.getByRole('alert')).toHaveCount(0);
  // An answer that is still coming does not follow to another call.
  await button(page, 'Send').click();
  await expect(status).toContainText('Test reply word word');
  await endpoint(page, 'Measure a conversation').click();
  await page.waitForTimeout(300);
  await expect(page.locator('.result')).toBeEmpty();
  await endpoint(page, 'Chat in the Anthropic form').click();
  // The reader's own request, and what goes wrong with it.
  await request.fill('{"model": "gpt-9", "messages": []}');
  await button(page, 'Send').click();
  await expect(status).toContainText('not_found_error');
  // The answer has taken the place of the code.
  await page.getByRole('tab', { name: 'Code' }).click();
  await page.getByRole('radio', { name: 'JavaScript' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('@anthropic-ai/sdk');
  await expect(page.getByRole('tabpanel')).toContainText('YOUR_API_KEY');
  await page.getByRole('tab', { name: 'Code' }).press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Fields' })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('How the model should behave.');
  await page.getByRole('tab', { name: 'Code' }).click();
  await button(page, 'Copy: Example code').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`apiKey: "${old}"`);
  await endpoint(page, 'Read a text aloud').click();
  await expect(button(page, 'Send')).toBeDisabled();
  await expect(button(page, 'Get a voice model')).toBeVisible();
  await button(page, 'Error codes').click();
  await expect(page.getByText('context_length_exceeded')).toBeVisible();
  await page.screenshot({ path: 'shots/api-errors.png', fullPage: true });
  await button(page, 'More settings').click();
  const address = await page.getByLabel('Base URL', { exact: true }).inputValue();
  const post = (token: string) => fetch(`${address}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{"stream":true,"messages":[{"content":"x"}],"chat_template_kwargs":{}}' }).then((r) => r.status);
  await expect(page.getByLabel('For Anthropic apps', { exact: true })).toHaveValue(address.replace('/v1', ''));
  await button(page, 'Generate').click();
  await button(page, 'Replace key').click();
  await expect(key).not.toHaveValue(old);
  expect([await post(old), await post(await key.inputValue())]).toEqual([401, 200]);
  await page.getByLabel('Port').fill('99');
  await page.keyboard.press('Tab');
  await expect(page.getByText('Use a number from 1024 to 65535.')).toBeVisible();
});

test.describe('with an embedding model', () => {
  test.use({ models: ['Alpha 1B', 'Embed Small'], refusals: true });
  test('finds the closest text, and explains why it cannot chat', async ({ page }) => {
    await expect(button(page, 'Load Embed Small')).toHaveCount(0);
    await load(page);
    await open(page, 'Embeddings');
    await expect(page.locator('main .model option')).toHaveText(['Choose a model', 'Embed Small']);
    await expect(button(page, 'Load Alpha 1B')).toHaveCount(0);
    // The page can be filled in before its model is loaded.
    await page.getByLabel('Texts to search').fill('warm coats');
    await page.getByLabel('What are you looking for?').fill('a coat');
    await expect(button(page, 'Compare')).toBeDisabled();
    await page.screenshot({ path: 'shots/embeddings-idle.png' });
    await chooseModel(page, 'Embed Small');
    // Without texts it still shows the numbers.
    await expect(page.getByLabel('Texts to search')).toHaveValue('warm coats');
    await page.getByLabel('Texts to search').fill('');
    const search = page.getByLabel('What are you looking for?');
    await search.fill('a warm coat');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: '26 numbers for your search' })).toBeVisible();
    await expect(page.getByRole('list')).toHaveCount(0);
    await page.getByLabel('Texts to search').fill('kiwi juice\n\nwarm coats\n');
    await button(page, 'Compare').click();
    const rows = page.locator('main ol li');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('warm coats');
    await expect(rows.first()).toContainText(/0\.\d\d/);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const seen = await labels(page);
      expect(seen.filter((l, i) => seen.indexOf(l) !== i)).toEqual([]);
      await page.screenshot({ path: `shots/embeddings-${theme}-found.png` });
    }
    await page.setViewportSize({ width: 680, height: 480 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'shots/small-embeddings-found.png' });
    await page.setViewportSize({ width: 1280, height: 720 });
    // Too long for the model: the reason is shown, and the earlier answer stays.
    await search.fill('x'.repeat(3000));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('at most 2048');
    await expect(rows).toHaveCount(2);
    await open(page, 'API');
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last()).toContainText('"embedding"');
    await page.screenshot({ path: 'shots/embeddings-api.png' });
    // Another model on this PC can do that. The request would load it.
    await endpoint(page, 'Chat with a model').click();
    await expect(page.getByText('Loads Alpha 1B first.')).toBeVisible();
    await expect(page.getByLabel('Request', { exact: true })).toHaveValue(/"model": "model"/);
    // No model here can read aloud. Beside the button stands why it cannot be sent.
    await endpoint(page, 'Read a text aloud').click();
    await expect(button(page, 'Get a voice model')).toBeVisible();
    await expect(button(page, 'Send')).toBeDisabled();
    await open(page, 'Downloads');
    await button(page, 'Embed Small').click();
    await expect(page.getByRole('definition').filter({ hasText: 'Embeddings' })).toBeVisible();
    await open(page, 'Chat');
    await expect(page.locator('.ask h1')).toBeVisible();
    await expect(page.locator('[popovertarget=chat-model-menu]')).toHaveText('Choose a model');
    await page.screenshot({ path: 'shots/embeddings-chat.png' });
    // Another model is loaded right here.
    await pickModel(page, 'Alpha 1B');
    await ready(page, 'Alpha 1B');
    await open(page, 'Embeddings');
    await chooseModel(page, 'Embed Small');
  });
});

test.describe('Talk', () => {
  test.use({ models: ['Omni LFM3 Omni', 'Alpha 1B'] });
  /** A microphone that the test speaks into. */
  const microphone = (page: Page) => page.evaluate(() => {
    const context = new AudioContext();
    const voice = context.createOscillator();
    const volume = context.createGain();
    const out = context.createMediaStreamDestination();
    volume.gain.value = 0;
    voice.frequency.value = 220;
    voice.connect(volume).connect(out);
    voice.start();
    navigator.mediaDevices.getUserMedia = async () => out.stream.clone();
    Object.assign(window, { speak: async (seconds: number) => { volume.gain.value = 0.3; await new Promise((r) => setTimeout(r, seconds * 1000)); volume.gain.value = 0; } });
  });
  const speak = (page: Page, seconds: number) => page.evaluate((s) => (window as unknown as { speak(s: number): Promise<void> }).speak(s), seconds);
  const state = (page: Page, name: string) => expect(page.getByRole('heading', { name, exact: true })).toBeVisible({ timeout: 10_000 });

  test('a call: answers, interruption, mute, and the talk as a chat', async ({ page }) => {
    await open(page, 'Talk');
    // Only the model that hears and speaks is offered, also when the call is started without one.
    await button(page, 'Start call').click();
    await expect(page.locator('#talk-model-menu')).toBeVisible();
    await expect(page.locator('#talk-model-menu li')).toHaveCount(1);
    await page.screenshot({ path: 'shots/talk-start.png' });
    await page.locator('#talk-model-menu').getByRole('button', { name: 'Load Omni LFM3 Omni' }).click();
    await expect(page.getByText('Speaks 18 languages')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: 'shots/talk-ready.png' });
    await microphone(page);
    await button(page, 'Start call').click();
    await state(page, 'Listening');
    const log = page.getByRole('log', { name: 'What was said' });
    await button(page, 'Show what was said').click();
    await speak(page, 1.2);
    // On a busy PC the tone starts a little late, so it is heard shorter.
    await expect(log.getByText(/^Question 1 had [012]\.\d seconds\.$/)).toBeVisible({ timeout: 10_000 });
    await expect(log.getByText(/^Answered after (6|7|8|9)\d\d ms$|^Answered after 1\.\d s$/)).toBeVisible();
    await state(page, 'Listening');
    // A click is no question.
    await speak(page, 0.08);
    await page.waitForTimeout(1200);
    await expect(log.getByRole('listitem')).toHaveCount(2);
    await speak(page, 0.8);
    await expect(page.getByRole('alert')).toContainText('There is no voice for the language of this answer. It speaks Arabic');
    await state(page, 'Listening');
    // The third answer is long. Speaking stops it, and the next one comes.
    await speak(page, 0.8);
    await state(page, 'Speaking');
    // The bars move with the voice: two pictures in a row are not the same.
    const bars = () => page.locator('[data-side=model] canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await bars();
    await expect.poll(bars).not.toBe(before);
    // Round, and large enough to be seen.
    const round = async (at: Page, least: number) => { for (const side of ['you', 'model']) { const { width, height } = (await at.locator(`[data-side=${side}] canvas`).boundingBox())!; expect(width).toBeGreaterThan(least); expect(Math.abs(width - height)).toBeLessThan(1); } };
    await round(page, 150);
    await page.screenshot({ path: 'shots/talk-speaking.png' });
    // Somebody who speaks again in the first second of an answer goes on with the question (call.test.ts). This comes later, so it interrupts.
    await page.waitForTimeout(1200);
    const saying = speak(page, 1);
    await page.waitForTimeout(850);
    await page.screenshot({ path: 'shots/talk-hearing.png' });
    await saying;
    await expect(log.getByText('Interrupted')).toBeVisible();
    await expect(log.getByText(/^Question 4 had/)).toBeVisible();
    await state(page, 'Listening');
    await button(page, 'Mute').click();
    await state(page, 'You are muted');
    await speak(page, 0.8);
    await page.waitForTimeout(800);
    await expect(log.getByRole('listitem')).toHaveCount(8);
    await button(page, 'Unmute').click();
    // A typed question, and the words beside the call.
    await button(page, 'Type something').click();
    await page.getByLabel('Typed question').fill('Order 7Q-22');
    await page.keyboard.press('Enter');
    await expect(log.getByText('Order 7Q-22', { exact: true })).toBeVisible();
    await state(page, 'Speaking');
    await page.screenshot({ path: 'shots/talk-said.png' });
    // The whole window is for the call. On another page it goes on in small.
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await button(page, 'Back to the app').click();
    const small = page.getByRole('region', { name: 'Call' });
    await expect(small).toContainText(/0:\d\d/);
    await open(page, 'Models');
    await round(page, 50);
    await page.screenshot({ path: 'shots/talk-small.png' });
    await small.getByRole('button', { name: 'Mute' }).click();
    await expect(small.getByRole('button', { name: 'Unmute' })).toBeVisible();
    await small.getByRole('button', { name: 'Back to the call' }).click();
    await state(page, 'You are muted');
    // The window over other programs shows the same, and can do the same.
    const far = await page.context().newPage();
    await far.goto(new URL('/call-window?theme=dark', page.url()).href);
    await expect(far.getByText('Omni LFM3 Omni').first()).toBeVisible();
    await far.getByRole('button', { name: 'Unmute' }).click();
    await expect(button(page, 'Mute')).toBeVisible();
    await far.setViewportSize({ width: 372, height: 262 });
    await round(far, 50);
    await far.screenshot({ path: 'shots/talk-far.png' });
    await far.getByRole('button', { name: 'Hang up' }).click();
    await far.close();
    // It is kept with everything that was said.
    await expect(page.getByRole('region', { name: 'Chats' }).getByRole('button', { name: /^Question 1 had.*Call/ })).toBeVisible();
    await expect(page.getByText(/5 answers, usually after/)).toBeVisible();
    await expect(page.getByRole('list', { name: 'What was said' })).toContainText('Order 7Q-22');
    await page.screenshot({ path: 'shots/talk-ended.png' });
    await expect(button(page, 'Call again')).toBeEnabled();
    await button(page, 'Continue as a chat').click();
    await expect(page.getByLabel('Message')).toBeVisible();
    await expect(page.getByText(/^Question 4 had/)).toBeVisible();
    await expect(page.getByLabel('Attached sound')).toHaveCount(4);
  });

  test.describe('with a model that only writes', () => {
    test.use({ models: ['Hears'] });
    test('Windows reads its answers', async ({ page }) => {
      await open(page, 'Talk');
      await pickModel(page, 'Hears', 'talk');
      await expect(page.getByText('Windows reads its answers aloud')).toBeVisible({ timeout: 15_000 });
      await microphone(page);
      await button(page, 'Start call').click();
      await state(page, 'Listening');
      await speak(page, 1);
      await state(page, 'Speaking');
      await expect(page.locator('.captions')).toContainText('I hear a sound. It is short.');
      await state(page, 'Listening');
      await expect(page.getByText(/^Answered after/).first()).toBeVisible();
      // Thinking can be switched on in the middle of the call, and is shown and kept.
      await button(page, 'Call settings').click();
      const think = page.getByRole('switch', { name: 'Think before answering' });
      await expect(think).not.toBeChecked();
      await think.check();
      // The speed and the voice too, and both are kept.
      await page.getByLabel('Speaking speed').selectOption('1.3×');
      const voices = page.getByLabel('Voice', { exact: true });
      if (await voices.count()) await voices.selectOption({ index: 1 });
      await expect(page.getByLabel('While it thinks')).toHaveValue('bells');
      await page.screenshot({ path: 'shots/call-settings.png' });
      await page.keyboard.press('Escape');
      await speak(page, 1);
      await state(page, 'Speaking');
      await state(page, 'Listening');
      await button(page, 'Hang up').click();
      await button(page, 'Call again').click();
      await button(page, 'Call settings').click();
      await expect(page.getByLabel('Speaking speed')).toHaveValue('1.3');
      await page.keyboard.press('Escape');
      await button(page, 'Hang up').click();
      await expect(page.getByRole('list', { name: 'What was said' }).getByText('Thinking')).toHaveCount(1);
    });
  });

  test('says what is wrong, and ends a call that cannot go on', async ({ page }) => {
    await open(page, 'Talk');
    await pickModel(page, 'Omni LFM3 Omni', 'talk');
    await expect(page.getByText('Speaks 18 languages')).toBeVisible({ timeout: 15_000 });
    const refuse = (name: string) => page.evaluate((n) => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', n); }; }, name);
    await refuse('NotAllowedError');
    await button(page, 'Start call').click();
    await expect(page.getByRole('alert')).toContainText('blocks the microphone');
    await refuse('NotFoundError');
    await button(page, 'Call again').click();
    await expect(page.getByRole('alert')).toContainText('No microphone was found');
    await microphone(page);
    await button(page, 'Call again').click();
    await state(page, 'Listening');
    await expect(button(page, 'Interrupt')).toBeDisabled();
    // Another model takes its place.
    await button(page, 'Back to the app').click();
    await page.locator('[popovertarget=model-menu]').click();
    await page.getByLabel('Your models').getByRole('button', { name: 'Load Alpha 1B' }).click();
    await open(page, 'Talk');
    await expect(page.getByRole('alert')).toHaveText('The model was needed for something else.');
    await expect(button(page, 'Call again')).toBeEnabled();
    // Loads the model of the last call by itself.
    await button(page, 'Call again').click();
    await state(page, 'Listening');
    await button(page, 'Hang up').click();
    await page.locator('[popovertarget=model-menu]').click();
    await page.getByLabel('Your models').getByRole('button', { name: 'Unload' }).click();
    await button(page, 'Call again').click();
    await state(page, 'Listening');
  });
});

test('Talk without such a model leads to the search', async ({ page }) => {
  await load(page);
  await open(page, 'Talk');
  await expect(page.getByRole('heading', { name: 'Talk with a model on this PC' })).toBeVisible();
  await expect(button(page, 'Download LFM3 Omni 2B')).toBeEnabled();
  await button(page, 'Find more models').click();
  await expect(page.getByLabel('Kind of model')).toHaveValue('omni');
});

test('Embeddings without such a model leads to the search', async ({ page }) => {
  await open(page, 'Embeddings');
  await page.screenshot({ path: 'shots/embeddings-none.png' });
  await button(page, 'Find one').click();
  await expect(page.getByLabel('Kind of model')).toHaveValue('embeddings');
});

test.describe('with a decision model', () => {
  test.use({ models: ['Alpha 1B', 'Judge Small'] });
  test('answers each kind of question, and explains why it cannot chat', async ({ page }) => {
    await expect(button(page, 'Load Judge Small')).toHaveCount(0);
    await open(page, 'Decisions');
    await expect(page.locator('main .model option')).toHaveText(['Choose a model', 'Judge Small']);
    await expect(page.getByLabel('Text to decide about')).toBeEditable();
    await page.screenshot({ path: 'shots/decisions-idle.png' });
    await chooseModel(page, 'Judge Small');
    const decide = button(page, 'Decide');
    const rows = page.locator('main ol li');
    await expect(decide).toBeDisabled();
    await page.getByLabel('Text to decide about').fill('I was charged twice. This is about billing, and it is urgent today.');
    await page.getByLabel('Your question about it').fill('Is the customer angry?');
    await page.keyboard.press('Enter');
    await expect(rows).toHaveText([/Yes\s*90%/, /No\s*10%/]);
    await page.getByRole('radio', { name: 'One of several' }).click();
    await page.getByLabel('Your question about it').fill('Who should answer?');
    await page.getByLabel('Possible answers').fill('shipping');
    await expect(decide).toBeDisabled();
    await page.getByLabel('Possible answers').fill('shipping\nbilling\ntechnical');
    await decide.click();
    await expect(page.getByRole('heading', { name: 'Who should answer?' })).toBeVisible();
    await expect(rows.first()).toHaveText(/billing\s*80%/);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      const seen = await labels(page);
      expect(seen.filter((l, i) => seen.indexOf(l) !== i)).toEqual([]);
      await page.screenshot({ path: `shots/decisions-${theme}-found.png` });
    }
    await page.getByRole('radio', { name: 'On a scale' }).click();
    await page.getByLabel('Possible answers').fill('can wait\ntoday');
    await decide.click();
    // A scale keeps its order, whatever is likely.
    await expect(rows).toHaveText([/can wait\s*20%/, /today\s*80%/]);
    await expect(page.locator('p.best')).toHaveText('today');
    await page.setViewportSize({ width: 680, height: 480 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'shots/small-decisions-found.png' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, 'API');
    await button(page, 'Send').click();
    const status = page.locator('main').getByRole('status').last();
    await expect(status).toContainText('angry: yes 90%, no 10%');
    await page.getByLabel('Test', { exact: true }).selectOption('On a scale');
    await button(page, 'Send').click();
    await expect(status).toContainText('today 80%');
    await page.screenshot({ path: 'shots/decisions-api.png' });
    await open(page, 'Downloads');
    await button(page, 'Judge Small').click();
    await expect(page.getByRole('definition').filter({ hasText: 'Probabilities for typed questions' })).toBeVisible();
    await open(page, 'Chat');
    await expect(page.locator('.ask h1')).toBeVisible();
    await expect(page.locator('[popovertarget=chat-model-menu]')).toHaveText('Choose a model');
    await open(page, 'Decisions');
    await expect(rows).toHaveCount(2);
  });
});

/** A WAV file with a tone, and a pause every ten seconds. */
function recording(seconds: number, rate = 16_000) {
  const wav = Buffer.alloc(44 + seconds * rate * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < seconds * rate; i++) wav.writeInt16LE(i % (10 * rate) < rate / 4 ? 0 : Math.round(3000 * Math.sin(i / 6)), 44 + i * 2);
  return wav;
}

test.describe('with a speech model', () => {
  test.use({ models: ['Alpha 1B', 'Ears Small'] });
  test('writes down a long recording, can be stopped, and says why it cannot chat', async ({ page }) => {
    await expect(button(page, 'Load Ears Small')).toHaveCount(0);
    await open(page, 'Transcribe');
    await expect(page.locator('main .model option')).toHaveText(['Choose a model', 'Ears Small']);
    await page.screenshot({ path: 'shots/transcribe-idle.png' });
    await chooseModel(page, 'Ears Small');
    await page.screenshot({ path: 'shots/transcribe-ready.png' });
    const choose = (seconds: number, name = 'Meeting.wav') => page.locator('input[type=file]').setInputFiles({ name, mimeType: 'audio/wav', buffer: recording(seconds) });
    await choose(65);
    await expect(page.getByText(/^0:\d\d of 1:05$/)).toBeVisible();
    await expect(page.getByRole('log')).toContainText('Hello from my own PC.');
    await page.screenshot({ path: 'shots/transcribe-live.png' });
    await expect(button(page, 'Copy text')).toBeVisible();
    await expect(page.getByRole('log')).toHaveText('Hello from my own PC. Hello from my own PC. Hello from my own PC.');
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({ path: `shots/transcribe-done-${theme}.png` });
    }
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save as file').click()]);
    expect(file.suggestedFilename()).toBe('Meeting.txt');
    const seen = await labels(page);
    expect(seen.filter((l, i) => seen.indexOf(l) !== i)).toEqual([]);
    await choose(400);
    await expect(page.getByRole('log')).toBeVisible();
    await button(page, 'Stop').click();
    await expect(page.getByText('Stopped before the end.')).toBeVisible();
    await page.locator('input[type=file]').setInputFiles({ name: 'notes.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('no sound') });
    await expect(page.getByRole('alert')).toContainText('couldn’t be read as sound');
    await button(page, 'Dismiss').click();
    await button(page, 'Record').click();
    // The test tone can start late on a busy PC.
    await expect(page.getByText(/^0:0[1-9]$/)).toBeVisible();
    await page.waitForTimeout(3000);
    await button(page, 'Stop recording').click();
    await expect(page.locator('main .bar')).toContainText('My recording');
    await expect(page.getByRole('log')).toContainText('Hello from my own PC.');
    await open(page, 'Chat');
    await expect(page.locator('.ask h1')).toBeVisible();
    await expect(page.locator('[popovertarget=chat-model-menu]')).toHaveText('Choose a model');
    await page.screenshot({ path: 'shots/transcribe-chat.png' });
    await open(page, 'API');
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last()).toContainText('Hello from my own PC.');
  });
});

test('Whisper is downloaded, loaded and used', async ({ page }) => {
  await open(page, 'Models');
  await page.getByLabel('Kind of model').selectOption('speech');
  await button(page, /Whisper/).click();
  await expect(page.getByRole('radio')).toHaveCount(2);
  await expect(page.getByText('Larger ones make fewer mistakes')).toBeVisible();
  await page.screenshot({ path: 'shots/models-whisper.png' });
  await page.getByRole('radio', { name: /tiny-q5_1/ }).check();
  await button(page, 'Download').click();
  await page.locator('.card').first().getByRole('button', { name: 'Load', exact: true }).click();
  await loaded(page, 'Whisper tiny');
  await page.locator('input[type=file]').setInputFiles({ name: 'note.wav', mimeType: 'audio/wav', buffer: Buffer.from(wavBytes(Float32Array.from({ length: 32_000 }, (_, i) => 0.3 * Math.sin(i / 4)), 16_000)) });
  await expect(page.getByRole('log')).toHaveText('Hello from GPU. auto end');
  await open(page, 'API');
  // The call that fits the model is open already.
  await page.getByLabel('Test', { exact: true }).selectOption('Subtitles');
  await button(page, 'Send').click();
  await expect(page.locator('main').getByRole('status').last()).toContainText('00:00:01,500 --> 00:00:02,000');
  await page.screenshot({ path: 'shots/api-subtitles.png' });
});

test.describe('sound for other apps', () => {
  test.use({ models: ['Omni'] });
  test('a recording in a request, and one that is uploaded first', async ({ page }) => {
    await pickModel(page, 'Omni');
    await open(page, 'API');
    await endpoint(page, 'Ask, and keep the answer').click();
    await page.getByLabel('Test', { exact: true }).selectOption('Recording');
    await expect(page.getByLabel('Request')).toHaveValue(/base64,SAMPLE/);
    await expect(page.getByText('A short recording that says')).toBeVisible();
    await button(page, 'Send').click();
    // The engine gets the real recording. RIFF begins with these letters in base64.
    await expect(page.locator('main').getByRole('status').last()).toContainText('data:audio/wav;base64,UklGR');
    await endpoint(page, 'Upload a file').click();
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last()).toContainText('speech.wav');
    await endpoint(page, 'Delete a file').click();
    await expect(page.locator('#side pre')).toContainText('client.files.delete("file-');
    await expect(page.getByLabel('Id in the address')).toHaveValue(/^file-/);
    await button(page, 'Send').click();
    await expect(page.locator('main').getByRole('status').last()).toContainText('deleted');
  });
});

test.describe('a speech model whose part is missing', () => {
  test.use({ models: ['Alpha 1B', 'Tiny'], refusals: true });
  test('ends with the reason, and not with a bar that goes on', async ({ page }) => {
    await open(page, 'Transcribe');
    await page.locator('main .model select').selectOption({ label: 'TinyASR Gujarati, Bangla' });
    await expect(page.getByText('The part of Lomodo that runs TinyASR is missing.').first()).toBeVisible();
    await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0);
    await expect(page.locator('footer')).not.toContainText('Loading');
    await page.waitForTimeout(1500);
    await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0);
    await page.screenshot({ path: 'shots/load-failed.png' });
    await open(page, 'Chat');
    await load(page);
  });
});

test.describe('the language of a recording, on the API page', () => {
  test.use({ models: ['Whisper tiny'] });
  test('is chosen from a list, stands in the request and in the code, and can be taken out again', async ({ page }) => {
    await open(page, 'API');
    await endpoint(page, 'Write down a recording').click();
    const list = page.getByLabel('Language of the recording');
    await expect(list.locator('option').first()).toHaveText('Any language');
    await list.selectOption('Gujarati');
    await expect(page.getByLabel('Request')).toHaveValue(/"language": "gu"/);
    await expect(page.locator('#side pre')).toContainText('gu');
    await page.screenshot({ path: 'shots/api-language.png' });
    await list.selectOption('Any language');
    await expect(page.getByLabel('Request')).not.toHaveValue(/"language"/);
  });
});

test('Transcribe without a speech model finds one that runs here', async ({ page }) => {
  await open(page, 'Transcribe');
  await button(page, 'Find one').click();
  await expect(page.getByLabel('Kind of model')).toHaveValue('speech');
  await expect(button(page, /Listen/)).toBeVisible();
  // The official ones, and not the page with files for other programs.
  await expect(button(page, /Whisper/)).toHaveCount(1);
  await expect(button(page, /Beta-2B/)).toHaveCount(0);
  await button(page, /Listen/).click();
  await expect(page.getByRole('radio', { name: /Q8_0/ })).toBeChecked();
  await expect(page.getByRole('complementary', { name: 'Sizes' }).getByRole('checkbox')).toHaveCount(0);
  await page.screenshot({ path: 'shots/models-speech.png' });
  await button(page, 'Download').click();
  await page.locator('.card').first().getByRole('button', { name: 'Load', exact: true }).click();
  await loaded(page, 'Listen');
  expect(new URL(page.url()).pathname).toBe('/transcribe');
});

test('give a model a short name for other apps', async ({ page }) => {
  await open(page, 'Downloads');
  await button(page, 'Alpha 1B').click();
  const name = page.locator('dd code');
  await expect(name).toHaveText('model');
  await button(page, 'Change name').click();
  await page.getByLabel('Name for other apps').fill('My Alpha');
  await page.screenshot({ path: 'shots/short-name.png' });
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('my-alpha');
  await button(page, 'Change name').click();
  await page.getByLabel('Name for other apps').fill('other');
  await page.keyboard.press('Escape');
  await expect(name).toHaveText('my-alpha');
  await button(page, 'Load: Alpha 1B').click();
  await open(page, 'API');
  await expect(page.locator('pre')).toContainText('model="my-alpha"');
  await button(page, 'More settings').click();
  await expect(page.getByLabel('Start without a window', { exact: true })).toHaveValue('lomodo serve my-alpha');
  await page.keyboard.press('Escape');
  await open(page, 'Downloads');
  await button(page, 'Alpha 1B').click();
  await button(page, 'Change name').click();
  await page.getByLabel('Name for other apps').fill('');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('model');
});

test('hints are drawn by the app, and by the browser only without it', async ({ page }) => {
  const side = page.getByRole('button', { name: 'Hide sidebar' });
  await side.hover();
  const hint = page.locator('.tip');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Hide sidebar');
  await expect(side).not.toHaveAttribute('title');
  await page.mouse.move(600, 300);
  await expect(hint).toBeHidden();
  await expect(side).toHaveAttribute('title', 'Hide sidebar');
  // What the button does next has its own hint.
  await side.click();
  await page.mouse.move(600, 300);
  await expect(page.getByRole('button', { name: 'Show sidebar' })).toHaveAttribute('title', 'Show sidebar');
});

test('the model gives a chat its name', async ({ page }) => {
  await load(page);
  await ask(page, 'hi, I want to go sailing next week');
  await expect(page.getByRole('button', { name: 'Sailing to Skye', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sailing to Skye', exact: true })).toBeVisible();
});

test('ask again in other words, and go on from an earlier answer in a new chat', async ({ page }) => {
  await load(page);
  await ask(page, 'First question');
  await expect(button(page, 'Try again')).toBeVisible();
  await ask(page, 'Second question');
  await expect(button(page, 'Continue from here in a new chat')).toHaveCount(2);
  // Escape leaves everything as it was.
  await page.getByText('First question', { exact: true }).last().hover();
  await button(page, 'Edit question').first().click();
  const words = page.getByLabel('Changed question');
  await expect(words).toBeFocused();
  await expect(words).toHaveValue('First question');
  await expect(page.getByText('Asking again replaces everything below this question.')).toBeVisible();
  await page.screenshot({ path: 'shots/edit-question.png' });
  await words.press('Escape');
  await expect(words).toHaveCount(0);
  await expect(button(page, 'Continue from here in a new chat')).toHaveCount(2);
  // In a new chat the old one stays.
  await button(page, 'Edit question').first().click();
  await words.fill('Another question');
  await button(page, 'Ask in a new chat').click();
  await expect(button(page, 'Try again')).toBeVisible();
  await expect(page.getByRole('log')).toContainText('Another question');
  await expect(page.getByRole('log')).not.toContainText('Second question');
  await expect(button(page, 'Branch: First question')).toBeVisible();
  // Here: what came after it is replaced, also after a restart of the page.
  await page.getByRole('navigation').getByRole('button', { name: 'First question', exact: true }).click();
  await expect(page.getByRole('log')).toContainText('Second question');
  await button(page, 'Continue from here in a new chat').first().click();
  await expect(button(page, 'Branch: First question 2')).toBeVisible();
  // It says where it came from, and leads back.
  await expect(page.locator('.branched')).toContainText('Branched from');
  await page.screenshot({ path: 'shots/branched.png' });
  await expect(page.getByRole('log')).not.toContainText('Second question');
  await page.getByRole('navigation').getByRole('button', { name: 'First question', exact: true }).click();
  await expect(page.getByRole('log')).toContainText('Second question');
  await button(page, 'Edit question').first().click();
  await words.fill('Better question');
  await words.press('Enter');
  await expect(button(page, 'Continue from here in a new chat')).toHaveCount(1);
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'First question', exact: true }).click();
  await expect(page.getByRole('log')).toContainText('Better question');
  await expect(page.getByRole('log')).not.toContainText('Second question');
});

test('the next question can be written while the model answers, and is sent after that', async ({ page }) => {
  await load(page);
  await ask(page, 'a long one');
  await expect(button(page, 'Stop')).toBeVisible();
  const message = page.getByLabel('Message');
  await message.fill('My next question');
  await message.press('Enter');
  // It waits in the box.
  await expect(message).toHaveValue('My next question');
  await expect(message).toBeFocused();
  await expect(page.getByRole('log')).not.toContainText('My next question');
  await button(page, 'Stop').click();
  await expect(button(page, 'Send')).toBeEnabled();
  await message.press('Enter');
  await expect(message).toHaveValue('');
  await expect(page.getByRole('log')).toContainText('My next question');
});

test('rename a chat', async ({ page }) => {
  await load(page);
  await ask(page, 'Hello');
  await expect(button(page, 'Try again')).toBeVisible();
  const rename = page.getByRole('button', { name: /^Rename: / });
  await rename.focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Chat name').fill('Not this');
  await page.keyboard.press('Escape');
  await page.locator('section:has(> header) li').hover();
  await rename.click();
  await page.screenshot({ path: 'shots/rename.png' });
  await page.getByLabel('Chat name').fill('Holiday plans');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Holiday plans')).toBeVisible();
  await page.reload();
  await button(page, 'Holiday plans').click();
  await expect(page.getByRole('log')).toContainText('Test reply');
});

test('settings stay after a restart of the page', async ({ page }) => {
  await openPart(page, 'Appearance');
  await page.getByRole('radio', { name: 'Dark' }).click();
  await openPart(page, 'Running a model');
  await page.getByLabel('Context length').selectOption('16384');
  await expect(button(page, 'Reload model')).toHaveCount(0);
  await openPart(page, 'Updates');
  await expect(page.getByText('llama.cpp 9.9.9 (b999)')).toBeVisible();
  // Only what is new in this version.
  await expect(page.getByText(/^Tasks: give a model a job for later/)).toBeVisible();
  await expect(page.getByText(/^1\.7\.[0-2]/)).toHaveCount(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await openPart(page, 'Running a model');
  await expect(page.getByLabel('Context length')).toHaveValue('16384');
  await openPart(page, 'Other apps and closing');
  await expect(page.getByText('The model stops and other apps lose the API.')).toBeVisible();
  await page.getByLabel('When an app names another model').selectOption('Refuse the request');
  await expect(page.getByText('Only you choose the model.')).toBeVisible();
  await page.getByLabel('Closing the window').selectOption('tray');
  await expect(page.getByText('Open or quit Lomodo with its icon next to the clock.')).toBeVisible();
  await page.screenshot({ path: 'shots/settings-tray.png' });
  await page.reload();
  await expect(page.getByLabel('Closing the window')).toHaveValue('tray');
  await expect(page.getByLabel('When an app names another model')).toHaveValue('refuse');
  await open(page, 'API');
  await button(page, 'More settings').click();
  await expect(page.getByLabel('Start without a window', { exact: true })).toHaveValue('lomodo serve');
  await page.screenshot({ path: 'shots/api-serve.png' });
});

test('the logs show what happens at once, without the key, and other apps can be paused', async ({ page, app }) => {
  await openPart(page, 'Logs');
  const log = page.getByRole('log', { name: 'Logs' });
  await expect(log).toContainText('Lomodo 1.');
  const { result } = await page.evaluate(() => fetch('/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }).then((r) => r.json())) as { result: { port: number; key: string } };
  const ask = (path: string, key = result.key) => fetch(`http://127.0.0.1:${result.port}/v1/${path}`, { headers: { Authorization: `Bearer ${key}` } }).then((r) => r.status);
  expect([await ask('models'), await ask('models', 'wrong')]).toEqual([200, 401]);
  await expect(log).toContainText(/GET \/v1\/models 200, \d+ ms/);
  await expect(log).toContainText('The API key is missing or wrong.');
  await page.screenshot({ path: 'shots/logs.png' });
  await page.getByLabel('Only problems').check();
  await expect(log).not.toContainText('GET /v1/models 200');
  await page.getByLabel('Only problems').uncheck();
  await page.getByRole('radio', { name: 'App', exact: true }).click();
  await expect(log).not.toContainText('GET /v1/models');
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  // Held still for reading. What comes meanwhile is counted.
  await button(page, 'Pause').click();
  await ask('files');
  await expect(button(page, 'Go on, 1 new')).toBeVisible();
  await expect(log).not.toContainText('/v1/files');
  await button(page, 'Go on, 1 new').click();
  await expect(log).toContainText('/v1/files');
  await button(page, 'Clear the list').click();
  await expect(page.getByText('Nothing has happened yet.')).toBeVisible();
  // Other apps are refused, and learn why. The key is in no line and in no file.
  await open(page, 'API');
  await page.getByRole('switch', { name: 'Server' }).uncheck();
  await expect(page.getByText('Off: other apps get an error')).toBeVisible();
  expect(await ask('models')).toBe(503);
  await page.screenshot({ path: 'shots/api-paused.png' });
  await page.getByRole('switch', { name: 'Server' }).check();
  await expect(page.getByText('Off: other apps get an error')).toHaveCount(0);
  expect(await ask('models')).toBe(200);
  await expect.poll(() => readFileSync(join(app, 'logs', 'app.log'), 'utf8')).toContain('The API is switched on');
  expect(readFileSync(join(app, 'logs', 'app.log'), 'utf8')).not.toContain(result.key);
});

test.describe('at the first start', () => {
  test.use({ menu: false });
  test('the menu is folded, opens with a click, and stays as it was left', async ({ page }) => {
    const nav = page.getByRole('navigation');
    await expect(button(page, 'Show sidebar')).toBeVisible();
    await expect(nav.getByText('My models')).toHaveCount(0);
    expect((await nav.boundingBox())!.width).toBeLessThan(60);
    await page.screenshot({ path: 'shots/menu-folded.png' });
    await button(page, 'Show sidebar').click();
    await expect(nav.getByText('My models')).toBeVisible();
    await page.reload();
    await expect(nav.getByText('My models')).toBeVisible();
  });
});

test('the logo comes together once when the window opens, and leaves nothing behind', async ({ page, context }) => {
  const fresh = await context.newPage();
  await fresh.goto(page.url(), { waitUntil: 'commit' });
  const logo = fresh.locator('.opening');
  await expect(logo).toBeAttached();
  // Nobody waits for it: the page below can be used at once.
  expect(await logo.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
  await expect(logo).toHaveCount(0, { timeout: 5000 });
  // The signs of the menu come to rest too. Then nothing moves any more.
  await expect.poll(() => fresh.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length), { timeout: 8000 }).toBe(0);
  await fresh.reload();
  await expect(fresh.getByRole('navigation')).toBeVisible();
  await expect(logo).toHaveCount(0);
  await fresh.emulateMedia({ reducedMotion: 'reduce' });
  await fresh.evaluate(() => sessionStorage.clear());
  await fresh.reload();
  await expect(fresh.getByRole('navigation')).toBeVisible();
  await expect(logo).toHaveCount(0);
  await fresh.close();
});

const once = async (page: Page, where: string) => { const seen = await labels(page); expect(seen.filter((l, i) => seen.indexOf(l) !== i), `${where} repeats`).toEqual([]); };
test('the API is switched on and off, and the bar at the bottom tells the truth', async ({ page }) => {
  const api = page.locator('footer').getByRole('button', { name: /API/ });
  await expect(api).toContainText(/127\.0\.0\.1:\d+\/v1/);
  await expect(api.locator('.live')).toBeVisible();
  await api.click();
  await expect(page).toHaveURL(/\/api$/);
  await page.getByRole('switch', { name: 'Server' }).uncheck();
  await expect(api).toContainText('off');
  await expect(api.locator('.off')).toBeVisible();
  await expect(page.getByText('Off: other apps get an error')).toBeVisible();
  await once(page, 'The API page while it is off');
  await page.screenshot({ path: 'shots/api-off.png' });
  await page.getByRole('switch', { name: 'Server' }).check();
  await expect(api.locator('.live')).toBeVisible();
  await openPart(page, 'Other apps and closing');
  await page.getByLabel('API when the app opens').selectOption('Stays off');
  await expect(page.getByText(/get an error until you switch it on/)).toBeVisible();
});

test.describe('with a voice', () => {
  test.use({ models: ['Alpha 1B', 'Voice One'] });
  test('a text is read aloud, heard again and saved, beside the model in use', async ({ page }) => {
    await openPage(page, 'Speech');
    await expect(page.getByLabel('Voice', { exact: true })).toHaveValue('af_heart');
    await expect(page.getByLabel('Model', { exact: true }).locator('option')).toHaveText(['Voice One', 'Windows']);
    await page.getByLabel('Text', { exact: true }).fill('यह हिंदी है');
    await expect(page.getByText(/only reads English/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Read it aloud' })).toBeDisabled();
    await page.getByLabel('Text', { exact: true }).fill('The keeper wrote down the weather.');
    await page.getByLabel('Voice', { exact: true }).selectOption('bf_emma');
    await page.getByLabel('Speed').selectOption('Normal');
    await page.getByRole('button', { name: 'Read it aloud' }).click();
    await expect(page.getByRole('button', { name: 'Save as WAV' })).toBeVisible({ timeout: 15_000 });
    await once(page, 'Text to speech');
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save as WAV' }).click();
    expect((await saved).suggestedFilename()).toBe('The keeper wrote down the.wav');
    await page.getByRole('radio', { name: 'Code' }).click();
    await expect(page.locator('pre').first()).toContainText('bf_emma');
    await page.screenshot({ path: 'shots/speech.png' });
    // It was loaded to read, which is seen in every place, and can be stopped and loaded there.
    const [menu, bar] = [page.locator('#model-menu'), page.locator('footer .facts')];
    await expect(page.getByText('Loaded on the')).toBeVisible();
    await page.getByRole('button', { name: 'Unload: Voice One' }).click();
    await expect(page.getByText('Loaded on the')).toHaveCount(0);
    await openPage(page, 'Downloads');
    await page.getByRole('button', { name: 'Load: Voice One' }).click();
    await expect(page.getByRole('button', { name: 'Unload: Voice One' })).toBeVisible({ timeout: 15_000 });
    await page.setViewportSize({ width: 1700, height: 740 });
    await expect(bar).toContainText(/Speech\s*Voice One/);
    await page.locator('footer [popovertarget=model-menu]').click();
    await expect(menu).toContainText('Alpha 1B');
    await page.screenshot({ path: 'shots/voice-menu.png' });
    await menu.getByRole('button', { name: 'Unload: Voice One' }).click();
    await expect(bar).not.toContainText('Voice One');
    await expect(menu.getByRole('button', { name: 'Load Voice One' })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
test('without a voice the page offers one, and Windows can read', async ({ page }) => {
  await openPage(page, 'Speech');
  await expect(page.getByRole('button', { name: /^Download (Kokoro|Pocket TTS|Soprano)/ })).toHaveCount(3);
  await page.screenshot({ path: 'shots/speech-none.png' });
});

test('the borders between two areas can be dragged, and stay where they were left', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 800 });
  await open(page, 'API');
  const [list, request] = [page.locator('main section.list'), page.locator('main .half').first()];
  const width = async (area: typeof list) => Math.round((await area.boundingBox())!.width);
  const border = (area: typeof list) => area.locator('xpath=following-sibling::*[1][@role="separator"]');
  const drag = async (area: typeof list, by: number) => {
    const box = (await border(area).boundingBox())!;
    await page.mouse.move(box.x, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + by, box.y + 210, { steps: 4 });
    await page.mouse.up();
  };
  const [before, half] = [await width(list), await width(request)];
  await drag(list, 90);
  expect(await width(list)).toBeCloseTo(before + 90, -1);
  await drag(request, -60);
  expect(await width(request)).toBeLessThan(half - 60);
  await page.screenshot({ path: 'shots/borders.png' });
  await page.reload();
  expect(await width(list)).toBeCloseTo(before + 90, -1);
  // With the keys, and back to the usual width.
  await border(list).focus();
  await page.keyboard.press('ArrowLeft');
  expect(await width(list)).toBeCloseTo(before + 70, -1);
  await border(list).dblclick({ position: { x: 0, y: 100 }, force: true });
  expect(await width(list)).toBe(before);
  // The menu too. In a small window there is nothing to drag, and nothing sticks out.
  const menu = page.locator('.side');
  const usual = await width(menu);
  await drag(menu, 50);
  expect(await width(menu)).toBeCloseTo(usual + 50, -1);
  await page.setViewportSize({ width: 680, height: 560 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a long list of chats shows a few, and more with each click', async ({ page }) => {
  await page.evaluate(async () => { for (let i = 1; i <= 15; i++) await fetch('/app/call/saveChat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ id: `old-${i}`, title: `Old chat ${i}`, updated: Date.now() - 1e9 - i * 1000, messages: [{ id: `m${i}`, role: 'user', text: 'Hi' }] }]) }); });
  await page.reload();
  const rows = page.getByRole('region', { name: 'Chats' }).getByRole('listitem');
  await expect(rows).toHaveCount(6);
  await button(page, 'View more').click();
  await expect(rows).toHaveCount(12);
  await page.screenshot({ path: 'shots/view-more.png' });
  await button(page, 'View more').click();
  await expect(rows).toHaveCount(15);
  await expect(button(page, 'View more')).toHaveCount(0);
});

test('each screen has a plain address, and Back works', async ({ page }) => {
  await open(page, 'Models');
  await open(page, 'Settings');
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/settings');
  await page.locator('main').getByRole('button', { name: 'Running a model', exact: true }).click();
  expect(new URL(page.url()).pathname).toBe('/settings/models');
  await page.reload();
  await expect(page.getByLabel('Context length')).toBeVisible();
  await page.goBack();
  await expect(button(page, 'Appearance')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Search Hugging Face')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Message')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
});

test.describe('with a newer version on GitHub', () => {
  // Installing needs the window, which is not there: that is refused with a reason.
  test.use({ newest: '99.0.0', refusals: true });
  test('offers it, downloads it and asks before it installs', async ({ page }) => {
    await openPart(page, 'Updates');
    await expect(page.getByLabel('Look for updates')).toBeChecked();
    await button(page, 'Check now').click();
    await expect(page.getByText('Lomodo 99.0.0 is available. The download is')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Read what it changes' })).toHaveAttribute('href', /notes$/);
    await page.screenshot({ path: 'shots/update-found.png' });
    // On the other pages a line says so, until it is put aside.
    await open(page, 'Models');
    await expect(page.getByText('Lomodo 99.0.0 is available.')).toBeVisible();
    await page.screenshot({ path: 'shots/update-notice.png' });
    await button(page, 'Show').click();
    await button(page, 'Download').click();
    // On its way, and later ready: a small box says so on every page.
    await open(page, 'Models');
    const box = page.getByRole('region', { name: 'Updates' });
    await expect(box).toBeVisible();
    await page.screenshot({ path: 'shots/update-box.png' });
    await expect(box.getByRole('button', { name: 'Install' })).toBeVisible({ timeout: 15_000 });
    await openPart(page, 'Updates');
    await expect(box).toHaveCount(0);
    await expect(button(page, 'Install')).toBeVisible();
    await expect(page.getByText('the app closes for about a minute')).toBeVisible();
    await page.screenshot({ path: 'shots/update-ready.png' });
    await open(page, 'Models');
    await button(page, 'Dismiss').click();
    await open(page, 'Downloads');
    await expect(page.getByText('Lomodo 99.0.0 is available.')).toBeHidden();
    await page.reload();
    await expect(page.getByText('Lomodo 99.0.0 is available.')).toBeHidden();
    if (process.env.APP_BUILT) return;
    await openPart(page, 'Updates');
    await button(page, 'Install').click();
    await expect(page.getByRole('alert')).toContainText('open the app and install the update');
  });
});
test.describe('dictation', () => {
  test.use({ models: ['Alpha 1B', 'Whisper tiny', 'Whisper base'] });
  test('is off at first, and has its keys, any speech model and a language', async ({ page }) => {
    await openPart(page, 'Dictation');
    const on = page.getByLabel('Write in any program by speaking');
    await expect(on).not.toBeChecked();
    await expect(page.getByLabel('Keys for speaking')).toHaveCount(0);
    await on.check();
    await expect(page.getByLabel('Keys for speaking')).toHaveValue('ctrl+win');
    // Only models that write down speech. Base is taken by itself.
    const model = page.getByLabel('Speech model');
    await expect(model.locator('option')).toHaveCount(2);
    await expect(model.locator('option:checked')).toHaveText('Whisper base');
    await model.selectOption({ label: 'Whisper tiny' });
    await page.getByLabel('Spoken language').selectOption('hi');
    // The app has to stay for the keys.
    await page.screenshot({ path: 'shots/dictation-settings.png' });
    await openPart(page, 'Other apps and closing');
    await expect(page.getByLabel('Start with Windows')).not.toBeChecked();
    await expect(page.getByLabel('Closing the window')).toBeDisabled();
    await expect(page.getByLabel('Closing the window')).toHaveValue('tray');
    await openPart(page, 'Dictation');
    await page.reload();
    await expect(model.locator('option:checked')).toHaveText('Whisper tiny');
    await expect(page.getByLabel('Spoken language')).toHaveValue('hi');
    await on.uncheck();
    await openPart(page, 'Other apps and closing');
    await expect(page.getByLabel('Closing the window')).toBeEnabled();
  });
});

for (const theme of ['Light', 'Dark']) for (const part of [0, 1]) test(`colours in ${theme}, part ${part + 1}: readable at every strength`, async ({ page }) => {
  await openPart(page, 'Appearance');
  const root = page.locator('html');
  /** Contrast of two colours of the page, as WCAG counts it. */
  const contrast = (one: string, two: string) => page.evaluate(([a, b]) => {
    const light = (name: string) => {
      const box = document.createElement('canvas').getContext('2d')!;
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = `var(${name})`;
      box.fillStyle = getComputedStyle(probe).color;
      probe.remove();
      box.fillRect(0, 0, 1, 1);
      const [r, g, bl] = [...box.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
    };
    const [x, y] = [light(a!), light(b!)].sort((m, n) => n - m);
    return (x! + 0.05) / (y! + 0.05);
  }, [one, two]);
  const app = page.getByRole('radiogroup', { name: 'Colour', exact: true });
  await page.getByRole('radio', { name: theme, exact: true }).click();
  for (const name of ['Green', 'Olive', 'Teal', 'Blue', 'Indigo', 'Purple', 'Pink', 'Brown', 'Grey', '#ffe600', '#101040'].filter((_, i) => i % 2 === part)) {
    const own = name.startsWith('#');
    if (own) await app.getByLabel('Any other colour').fill(name); else await app.getByRole('radio', { name, exact: true }).click();
    await expect(root).toHaveAttribute('data-accent', own ? 'own' : name.toLowerCase());
    for (const tint of ['A little', 'A lot', 'Some']) {
      await page.getByRole('radio', { name: tint, exact: true }).click();
      await expect(root).toHaveAttribute('data-tint', { 'A little': 'little', 'A lot': 'medium', Some: 'normal' }[tint]!);
      for (const [one, two] of [['--on-action', '--action'], ['--on-action', '--action-hover'], ['--action', '--surface'], ['--action', '--ground'], ['--text', '--selected'], ['--muted', '--ground'], ['--muted', '--hover'], ['--muted', '--selected']] as const) {
        expect.soft(await contrast(one, two), `${theme} ${name} ${tint}: ${one} on ${two}`).toBeGreaterThan(4.5);
      }
    }
    await page.screenshot({ path: `shots/colour-${name.toLowerCase().replace('#', '')}-${theme.toLowerCase()}.png` });
  }
});

test('the app, its icons and the terminal have colours of their own, which are kept', async ({ page }) => {
  await openPart(page, 'Appearance');
  const root = page.locator('html');
  const logo = () => page.locator('[aria-label=Lomodo] .mark svg > rect').evaluate((r) => getComputedStyle(r).fill);
  const group = (name: string) => page.getByRole('radiogroup', { name, exact: true });
  const green = await logo();
  // The logo follows the app until it gets a colour of its own.
  await group('Colour').getByRole('radio', { name: 'Purple' }).click();
  await expect.poll(logo).not.toBe(green);
  await group('Logo and taskbar icon').getByRole('radio', { name: 'Green' }).click();
  await expect.poll(logo).toBe('rgb(22, 78, 53)');
  await group('Text in a terminal').getByLabel('Any other colour').fill('#c2571a');
  await page.reload();
  await expect(root).toHaveAttribute('data-accent', 'purple');
  await expect(group('Colour').getByRole('radio', { name: 'Purple' })).toBeChecked();
  await expect(group('Logo and taskbar icon').getByRole('radio', { name: 'Green' })).toBeChecked();
  await expect(group('Text in a terminal').getByLabel('Any other colour')).toHaveValue('#c2571a');
  await expect.poll(logo).toBe('rgb(22, 78, 53)');
  await group('Colour').getByLabel('Any other colour').fill('#0a7d8c');
  await group('Logo and taskbar icon').getByRole('radio', { name: 'Same as the app' }).click();
  await group('Text in a terminal').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'shots/colours-three.png' });
  await page.reload();
  await expect(root).toHaveAttribute('data-accent', 'own');
  await expect.poll(logo).not.toBe('rgb(22, 78, 53)');
  // Changed elsewhere, as by a command in a terminal: the open window follows.
  await page.evaluate(async () => {
    const call = (name: string, ...args: unknown[]) => fetch(`/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }).then((r) => r.json());
    await call('saveSettings', { ...(await call('settings')).result, accent: 'blue' });
  });
  await expect(root).toHaveAttribute('data-accent', 'blue');
});
test('the right mouse button shows only what belongs to the app', async ({ page }) => {
  await load(page);
  const box = page.getByLabel('Message');
  const menu = page.getByRole('menu', { name: 'Edit' });
  const pick = (name: string) => menu.getByRole('menuitem', { name, exact: true }).click();
  // Nothing to do on an empty place, and the menu of the browser stays away too.
  await page.evaluate(() => addEventListener('contextmenu', (e) => { (window as unknown as { stopped: boolean }).stopped = e.defaultPrevented; }));
  await page.locator('main').click({ button: 'right', position: { x: 20, y: 5 } });
  expect(await page.evaluate(() => (window as unknown as { stopped: boolean }).stopped)).toBe(true);
  await expect(menu).toBeHidden();
  await box.fill('low tide');
  await box.click({ button: 'right' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Paste', 'Select all']);
  await pick('Select all');
  await box.click({ button: 'right' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Cut', 'Copy', 'Paste', 'Select all']);
  await page.screenshot({ path: 'shots/right-click.png' });
  await pick('Cut');
  await expect(box).toHaveValue('');
  await box.click({ button: 'right' });
  await pick('Paste');
  await expect(box).toHaveValue('low tide');
  await page.keyboard.press('Control+z');
  await expect(box).toHaveValue('');
  // A picture goes the same way as with Ctrl+V.
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(8, 8);
    canvas.getContext('2d')!.fillRect(0, 0, 8, 8);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': await canvas.convertToBlob() })]);
  });
  await box.click({ button: 'right' });
  await pick('Paste');
  await expect(page.locator('form .picture')).toHaveCount(1);
  // In the text of a chat, and in a dialog, where the page behind cannot be clicked.
  await box.fill('What does this test show?');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Try again')).toBeVisible();
  const answer = page.locator('main').getByText('What does this test show?').first();
  await answer.dblclick();
  await answer.click({ button: 'right' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Copy']);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await open(page, 'Agents');
  await button(page, 'New agent').click();
  await page.locator('.square').nth(1).dblclick();
  await page.locator('dialog textarea').first().click({ button: 'right' });
  await pick('Paste');
});
test.describe('with a model that needs much memory for a conversation', () => {
  test.use({ models: ['Alpha 1B', 'Wide 1B'] });
  test('says before loading that it will be slower, and no longer with a shorter context', async ({ page }) => {
    // How much RAM is free differs between PCs, so it may also be too little.
    const warn = /Slow|Large/;
    const row = page.locator('#chat-model-menu').getByRole('button', { name: /^Load Wide 1B/ });
    await page.locator('[popovertarget=chat-model-menu]').click();
    await expect(row).toContainText(warn);
    await expect(page.locator('#chat-model-menu').getByRole('button', { name: 'Load Alpha 1B', exact: true })).not.toContainText(warn);
    await page.keyboard.press('Escape');
    await page.locator('footer [popovertarget=model-menu]').click();
    await expect(page.locator('#model-menu').getByRole('button', { name: /^Load Wide 1B/ })).toContainText(warn);
    await page.screenshot({ path: 'shots/slower.png' });
    await page.keyboard.press('Escape');
    await openPart(page, 'Running a model');
    await page.getByLabel('Context length').selectOption('4096');
    await open(page, 'Chat');
    await page.locator('[popovertarget=chat-model-menu]').click();
    await expect(row).toBeVisible();
    await expect(row).not.toContainText(warn);
  });
});
test('the bar tells about this PC, and about the model while it runs', async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 740 });
  const facts = page.locator('footer .facts');
  await expect(facts).toContainText('Card');
  await expect(facts).toContainText('RTX 3050 Ti');
  await expect(facts).toContainText(/Engine\s*llama\.cpp b999/);
  // The owner wants no address there.
  await expect(facts).not.toContainText('127.0.0.1');
  await expect(facts).not.toContainText('Context');
  await load(page);
  await expect(facts).toContainText('8K tokens');
  await expect(facts).toContainText(/Quant\s*Q4_K_M/);
  await ask(page, 'How fast are you?');
  await expect(facts).toContainText(/Speed\s*4\d tokens\/s/);
  await page.screenshot({ path: 'shots/bar.png' });
  // Without enough room the last ones go, and nothing is wider than the window.
  await page.setViewportSize({ width: 760, height: 560 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await facts.boundingBox())!.height).toBeLessThan(32);
});
test.describe('while a model loads', () => {
  test.use({ models: ['Omni slow'] });
  test('names it also when the page is opened in the middle', async ({ page }) => {
    await pickModel(page, 'Omni slow');
    await expect(page.locator('footer')).toContainText('Loading Omni slow');
    await page.reload();
    await expect(page.getByText('Omni slow is loading')).toBeVisible();
  });
  test('shows it at once, with a bar and the time, and can be stopped', async ({ page }) => {
    // The service answers late, as it does while it frees the memory of another model.
    await page.route('**/app/call/load', async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue().catch(() => {}); });
    const main = page.locator('main');
    const box = async () => Math.round((await main.locator('.bottom form').boundingBox())!.y);
    const place = await box();
    await pickModel(page, 'Omni slow');
    const card = page.getByRole('region', { name: 'Loading Omni slow' });
    await expect(card.getByText('Omni slow is loading')).toBeVisible({ timeout: 700 });
    // The page is already the one it will be, and the message box stays where it was.
    await expect(page.locator('.ask h1')).toBeVisible();
    expect(await box()).toBe(place);
    await expect(card.getByRole('progressbar')).toBeVisible();
    // One bar is enough.
    await expect(page.getByRole('progressbar')).toHaveCount(1);
    await expect(card).toContainText(/[23] s/);
    await page.screenshot({ path: 'shots/loading-first.png' });
    // On the other pages for this model too, now with the time of the last load.
    await page.evaluate(() => localStorage.setItem('load-time:Omni slow/model-Q4_K_M.gguf', '8000'));
    await card.getByRole('button', { name: 'Stop' }).click();
    await expect(main.locator('[popovertarget=chat-model-menu]')).toHaveText('Choose a model');
    expect(await box()).toBe(place);
    await open(page, 'Talk');
    await pickModel(page, 'Omni slow', 'talk');
    await expect(card).toContainText('last time 8 s');
    await expect.poll(async () => Number(await card.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThan(20);
    await page.screenshot({ path: 'shots/loading-talk.png' });
    // It never claims to be finished.
    await page.clock.install();
    await page.clock.runFor(60_000);
    expect(Number(await card.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeLessThanOrEqual(95);
    await open(page, 'Models');
    await expect(card).toBeVisible();
    await expect(page.locator('footer')).toContainText('Loading Omni slow');
  });
});
test('says why the check for a new version failed', async ({ page }) => {
  await openPart(page, 'Updates');
  await button(page, 'Check now').click();
  await expect(page.getByRole('status').filter({ hasText: 'GitHub answered with status 404' })).toBeVisible();
});

test('the bar at the bottom shows the model on every page', async ({ page }) => {
  const chosen = page.locator('footer [popovertarget=model-menu]');
  const pages = ['Chat', 'Talk', 'Agents', 'Transcribe', 'Models', 'Downloads', 'Embeddings', 'Decisions', 'Library', 'API', 'Settings'];
  for (const name of pages) { await open(page, name); await expect(chosen, name).toHaveText('Choose a model'); }
  await open(page, 'Chat');
  await load(page);
  for (const name of pages) { await open(page, name); await expect(chosen, name).toHaveText('Alpha 1B'); }
  // In the chat there are two menus. Each one opens its own.
  await open(page, 'Chat');
  await chosen.click();
  await expect(page.locator('#model-menu')).toBeVisible();
  await expect(page.locator('#chat-model-menu')).toBeHidden();
  await page.screenshot({ path: 'shots/bar-chat.png' });
  await page.locator('#model-menu').getByRole('button', { name: 'Unload' }).click();
  await expect(chosen).toHaveText('Choose a model');
});

test('stays centred on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  await load(page);
  for (const [screen, part] of [['Settings', '.parts'], ['Chat', '.bottom']] as const) {
    await open(page, screen);
    const box = (await page.locator(`main ${part}`).boundingBox())!;
    const main = (await page.locator('main').boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - main.x - main.width / 2), screen).toBeLessThan(12);
    await page.screenshot({ path: `shots/wide-${screen.toLowerCase()}.png` });
  }
  await page.locator('[popovertarget=model-menu]').click();
  await page.screenshot({ path: 'shots/wide-menu.png' });
});

test('works in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 480 });
  for (const screen of ['Chat', 'Talk', 'Agents', 'Transcribe', 'Models', 'Downloads', 'Embeddings', 'Decisions', 'Library', 'API', 'Settings']) {
    await open(page, screen);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), screen).toBe(true);
    await page.screenshot({ path: `shots/small-${screen.toLowerCase()}.png` });
  }
});

test('draws formulas, in the page and in a small window', async ({ page }) => {
  await load(page);
  await ask(page, 'a formula please');
  const answer = page.getByRole('log');
  await expect(answer).toContainText('It costs $5.');
  await expect(answer.locator('mfrac')).toHaveCount(1);
  await expect(answer.locator('math[display="block"] msup')).toHaveCount(1);
  await expect(answer).not.toContainText(/\\|frac/);
  // The answer is drawn once more when it is complete.
  await expect(button(page, 'Try again')).toBeVisible();
  // A drawn fraction is taller than a line of text.
  expect((await answer.locator('mfrac').boundingBox())!.height).toBeGreaterThan(20);
  await page.screenshot({ path: 'shots/formula.png' });
});

test.describe('with a graphics driver that crashes', () => {
  test.use({ models: ['Driver 1B'] });
  test('uses the processor instead, and says so', async ({ page }) => {
    await pickModel(page, 'Driver 1B');
    await ready(page, 'Driver 1B');
    await expect(page.getByText('The driver of the graphics card crashed, so Driver 1B runs on the processor')).toBeVisible();
    await ask(page, 'Hello');
    await expect(page.getByRole('log')).toContainText('Test reply');
  });
});

test.describe('without an engine', () => {
  test.use({ engine: 'missing', refusals: true });
  test('says why, and offers another try', async ({ page }) => {
    const notice = page.getByRole('status').filter({ hasText: 'The engine isn’t installed.' });
    await expect(notice).toContainText('GitHub no longer has this file.');
    await page.screenshot({ path: 'shots/no-engine.png' });
    await button(page, 'Download engine').click();
    await expect(notice).toBeVisible();
    await pickModel(page, 'Alpha 1B');
    await expect(page.getByRole('alert')).toContainText('The engine isn’t installed yet.');
  });
});
