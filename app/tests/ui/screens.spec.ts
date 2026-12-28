import type { Page } from '@playwright/test';
import { wavBytes } from '../../src/lib/wav.ts';
import { expect, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const open = (page: Page, screen: string) => page.getByRole('navigation').getByRole('button', { name: screen, exact: true }).click();
async function load(page: Page) {
  await button(page, 'Load Alpha 1B').click();
  // The first start of the service takes a while on a busy PC.
  await expect(page.getByRole('heading', { name: 'Alpha 1B is ready' })).toBeVisible({ timeout: 15_000 });
}
async function ask(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.keyboard.press('Enter');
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
    for (const screen of ['Chat', 'Talk', 'Transcribe', 'Embeddings', 'Decisions', 'Models', 'Downloads', 'API', 'Settings']) {
      await open(page, screen);
      if (screen === 'Models') {
        await button(page, /Beta-2B/).click();
        await expect(page.getByText('Choose a size')).toBeVisible();
      }
      if (screen === 'Downloads') await button(page, 'Alpha 1B').click();
      const seen = await labels(page);
      expect(seen.length).toBeGreaterThan(3);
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
  await expect(page.getByText('You stopped this answer.')).toBeVisible();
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
  for (const text of ['GPU load', '92%', '1.0 / 4.0 GB', 'CPU load', 'RAM']) await expect(usage).toContainText(text);
  const [question, answer] = [(await page.locator('.question').boundingBox())!, (await page.locator('.answer').boundingBox())!];
  expect(question.x).toBeGreaterThan(answer.x + 100);
  expect(question.x + question.width).toBeGreaterThan(answer.x + answer.width);
  await page.screenshot({ path: 'shots/live.png' });
  await button(page, 'Stop').click();
});

test.describe('with a model that hears and speaks', () => {
  test.use({ models: ['Omni 2B'] });
  test('record, attach a sound, and read the answer aloud', async ({ page }) => {
    await button(page, 'Load Omni 2B').click();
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
    await button(page, 'Read aloud').click();
    await expect(button(page, 'Stop reading')).toBeVisible();
    await expect(button(page, 'Read aloud')).toBeVisible();
    await page.screenshot({ path: 'shots/voice.png' });
    await open(page, 'API');
    await button(page, /Speech to text$/).click();
    await button(page, 'Send').click();
    await expect(page.getByRole('status').last()).toContainText('Hello from my own PC.');
    await button(page, /Text to speech$/).click();
    await button(page, 'Send').click();
    await expect(page.getByRole('status').last().getByRole('button', { name: 'Play' })).toBeVisible();
    await open(page, 'Settings');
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
  // The first start of the service takes a while on a busy PC.
  await expect(page.getByRole('heading', { name: 'Alpha 1B is ready' })).toBeVisible({ timeout: 15_000 });
  await open(page, 'Downloads');
  await expect(page.getByText('In use', { exact: true })).toBeVisible();
  await page.locator('[popovertarget]').click();
  const menu = page.getByLabel('Your models');
  await expect(menu).toContainText('1.0 of 4.0 GB');
  await menu.getByRole('button', { name: 'Unload' }).click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Load: Alpha 1B')).toBeEnabled();
  await button(page, 'Alpha 1B').click();
  await expect(page.locator('dl')).toContainText('Longest context');
  await button(page, 'Delete from PC').click();
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
});

test.describe('with many models', () => {
  test.use({ models: Array.from({ length: 12 }, (_, i) => `Model ${String(i + 1).padStart(2, '0')}`) });
  test('chooses from a list that stays small', async ({ page }) => {
    const rows = page.locator('main section li');
    await expect(rows).toHaveCount(12);
    expect((await page.locator('main section ul').boundingBox())!.height).toBeLessThan(300);
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({ path: `shots/many-${theme}.png` });
    }
    await open(page, 'Downloads');
    await page.screenshot({ path: 'shots/many-downloads.png' });
    await open(page, 'Chat');
    await button(page, 'Load Model 12').click();
    await expect(page.getByRole('heading', { name: 'Model 12 is ready' })).toBeVisible();
  });
});

test.describe('with two models of each kind', () => {
  test.use({ models: ['Ears Small', 'Ears Large', 'Embed Small', 'Embed Large', 'Judge Small', 'Judge Large'] });
  test('puts the hint above the list on every page', async ({ page }) => {
    for (const screen of ['Transcribe', 'Embeddings', 'Decisions']) {
      await open(page, screen);
      const list = (await page.locator('main section ul, main .start ul').first().boundingBox())!;
      const hint = (await page.getByText('Choose the one to use now.').boundingBox())!;
      expect(hint.y + hint.height, screen).toBeLessThanOrEqual(list.y);
      expect(Math.abs(hint.x - list.x), screen).toBeLessThan(2);
      await page.screenshot({ path: `shots/two-${screen.toLowerCase()}.png` });
    }
  });
});

test.describe('on a new PC', () => {
  test.use({ models: [] });
  test('starts empty, then finds, downloads and runs a model', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'There is no model on this PC yet' })).toBeVisible();
    await page.screenshot({ path: 'shots/first-start.png' });
    await button(page, 'Find one').click();
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await expect(page.getByRole('radio', { name: /Q4_K_M/ })).toBeChecked();
    await expect(page.getByRole('radio', { name: /BF16/ })).toBeDisabled();
    await page.getByRole('radio', { name: /Q8_0/ }).check();
    await expect(page.getByText('Part of it will run on the CPU')).toBeVisible();
    await page.getByRole('radio', { name: /Q4_K_M/ }).check();
    await button(page, 'Download').click();
    // The progress has its own page.
    await expect(button(page, 'Downloads (1)')).toHaveAttribute('aria-current', 'page');
    await button(page, 'Cancel').click();
    await expect(page.getByText('Nothing here yet.')).toBeVisible();
    await button(page, 'Find a model').click();
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await button(page, 'Download').click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(page.getByText(/MB\/s, .+ left/)).toBeVisible();
    // The name stays on one line, next to the amount.
    expect((await page.getByRole('heading', { name: 'Beta-2B Q4_K_M' }).boundingBox())!.height).toBeLessThan(30);
    await page.screenshot({ path: 'shots/downloads.png' });
    // When it is done it moves to the models.
    await expect(button(page, 'Load: Beta 2B')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await page.screenshot({ path: 'shots/downloads-done.png' });
    await button(page, 'Load: Beta 2B').click();
    await expect(page.getByRole('heading', { name: 'Beta 2B is ready' })).toBeVisible();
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
  const status = page.getByRole('status').last();
  // The first call is open from the start.
  await button(page, /Chat completions$/).click();
  for (const [name, answer] of [[/Chat completions$/, 'Chat completions reply'], [/Responses$/, 'Responses: Why is the sky blue?'], [/Get a response$/, 'resp_1'], [/ Messages$/, 'enable_thinking'], [/Count tokens$/, '"input_tokens": 12'], [/Model list$/, '"model"'], [/Get a model$/, 'display_name']] as const) {
    await button(page, name).click();
    await button(page, 'Send').click();
    await expect(status).toContainText(answer);
    await expect(status).toContainText(/Answer\s+200, \d/);
    await page.screenshot({ path: `shots/api-${String(name).replace(/\W/g, '')}.png` });
  }
  // Markdown is formatted as in the chat.
  await button(page, /Chat completions$/).click();
  await page.getByLabel('Stream').check();
  await button(page, 'Send').click();
  await expect(status.locator('.read code')).toHaveText('code');
  // Each kind of request, and an answer that comes word by word.
  await button(page, / Messages$/).click();
  const request = page.getByLabel('Request', { exact: true });
  await page.getByLabel('Test', { exact: true }).selectOption('JSON by schema');
  await expect(request).toHaveValue(/output_config/);
  await page.getByLabel('Test', { exact: true }).selectOption('Picture');
  await expect(request).toHaveValue(/image\/png/);
  await page.getByLabel('Think first').check();
  await expect(request).toHaveValue(/budget_tokens/);
  await page.getByLabel('Stream').check();
  await page.getByLabel('Test', { exact: true }).selectOption('Tool call');
  await button(page, 'Send').click();
  await expect(status).toContainText('weather({})');
  await page.getByLabel('Test', { exact: true }).selectOption('Plain text');
  await expect(request).toHaveValue(/budget_tokens/);
  await request.fill((await request.inputValue()).replace('Why is', 'In a long answer: why is'));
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
  await button(page, /Count tokens$/).click();
  await page.waitForTimeout(300);
  await expect(page.locator('.result')).toBeEmpty();
  await button(page, / Messages$/).click();
  // The reader's own request, and what goes wrong with it.
  await request.fill('{"model": "gpt-9", "messages": []}');
  await button(page, 'Send').click();
  await expect(status).toContainText('not_found_error');
  await page.getByRole('radio', { name: 'JavaScript' }).check();
  await expect(page.locator('pre').first()).toContainText('@anthropic-ai/sdk');
  await expect(page.locator('pre').first()).toContainText('YOUR_API_KEY');
  await button(page, 'Copy: Example code').click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`apiKey: "${old}"`);
  await button(page, /Text to speech$/).click();
  await expect(button(page, 'Send')).toBeDisabled();
  await expect(page.getByText('Load a model that speaks to try this')).toBeVisible();
  await button(page, 'Error codes').click();
  await expect(page.getByText('context_length_exceeded')).toBeVisible();
  await page.screenshot({ path: 'shots/api-errors.png', fullPage: true });
  const address = await page.getByLabel('Address', { exact: true }).inputValue();
  const post = (token: string) => fetch(`${address}/chat/completions`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{"stream":true,"messages":[{"content":"x"}],"chat_template_kwargs":{}}' }).then((r) => r.status);
  await button(page, 'Generate new').click();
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
    await expect(page.getByRole('heading', { name: 'No embedding model is loaded' })).toBeVisible();
    await expect(button(page, 'Load Alpha 1B')).toHaveCount(0);
    // The page can be filled in before its model is loaded.
    await page.getByLabel('Texts to search').fill('warm coats');
    await page.getByLabel('What are you looking for?').fill('a coat');
    await expect(button(page, 'Compare')).toBeDisabled();
    await page.screenshot({ path: 'shots/embeddings-idle.png' });
    await button(page, 'Load Embed Small').click();
    await expect(page.getByRole('heading', { name: 'Embed Small is ready' })).toBeVisible();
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
    await expect(page.getByRole('status').last()).toContainText('"embedding"');
    await page.screenshot({ path: 'shots/embeddings-api.png' });
    await button(page, /Chat completions$/).click();
    await expect(button(page, 'Send')).toBeDisabled();
    await open(page, 'Downloads');
    await button(page, 'Embed Small').click();
    await expect(page.getByRole('definition').filter({ hasText: 'Embeddings' })).toBeVisible();
    await open(page, 'Chat');
    await expect(page.getByLabel('Message')).toBeDisabled();
    await expect(page.getByPlaceholder('Load a chat model to go on')).toBeVisible();
    await page.screenshot({ path: 'shots/embeddings-chat.png' });
    // Another model is loaded right here.
    await button(page, 'Load Alpha 1B').click();
    await expect(page.getByRole('heading', { name: 'Alpha 1B is ready' })).toBeVisible();
    await expect(page.getByLabel('Message')).toBeEnabled();
    await open(page, 'Embeddings');
    await button(page, 'Load Embed Small').click();
    await expect(page.getByRole('heading', { name: 'Embed Small is ready' })).toBeVisible();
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
    await expect(button(page, 'Start call')).toHaveCount(0);
    // Only the model that hears and speaks is offered.
    await button(page, 'Load Omni LFM3 Omni').click();
    await expect(page.getByText('It speaks Arabic')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: 'shots/talk-ready.png' });
    await microphone(page);
    await button(page, 'Start call').click();
    await state(page, 'Listening');
    const log = page.getByRole('log', { name: 'What was said' });
    await speak(page, 1.2);
    await expect(log.getByText(/^Question 1 had [12]\.\d seconds\.$/)).toBeVisible();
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
    const bars = () => page.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
    const before = await bars();
    await expect.poll(bars).not.toBe(before);
    await page.screenshot({ path: 'shots/talk-speaking.png' });
    await speak(page, 1);
    await expect(log.getByText('Interrupted')).toBeVisible();
    await expect(log.getByText(/^Question 4 had/)).toBeVisible();
    await state(page, 'Listening');
    await button(page, 'Mute').click();
    await state(page, 'You are muted');
    await speak(page, 0.8);
    await page.waitForTimeout(800);
    await expect(log.getByRole('listitem')).toHaveCount(8);
    // The call goes on while another page is open.
    await open(page, 'Models');
    await page.getByRole('navigation').getByRole('button', { name: /^Talk 0:\d\d$/ }).click();
    await button(page, 'Hang up').click();
    await state(page, 'Call ended');
    await page.screenshot({ path: 'shots/talk-ended.png' });
    await button(page, 'Save as chat').click();
    await expect(page.getByLabel('Message')).toBeVisible();
    await expect(page.getByText(/^Question 4 had/)).toBeVisible();
    await expect(page.getByLabel('Attached sound')).toHaveCount(4);
  });

  test.describe('with a model that only writes', () => {
    test.use({ models: ['Hears'] });
    test('Windows reads its answers', async ({ page }) => {
      await open(page, 'Talk');
      await button(page, 'Load Hears').click();
      await expect(page.getByText(/^This model has no voice of its own, so Windows reads its answers with the voice \w+/)).toBeVisible({ timeout: 15_000 });
      await microphone(page);
      await button(page, 'Start call').click();
      await state(page, 'Listening');
      await speak(page, 1);
      await state(page, 'Speaking');
      await expect(page.getByText(/^Question 1 had/)).toBeVisible();
      await state(page, 'Listening');
      await expect(page.getByText(/^Answered after/)).toBeVisible();
      await speak(page, 1);
      await expect(page.getByRole('alert')).toContainText('There is no voice for the language of this answer.');
      await button(page, 'Hang up').click();
    });
  });

  test('says what is wrong, and ends a call that cannot go on', async ({ page }) => {
    await open(page, 'Talk');
    await button(page, 'Load Omni LFM3 Omni').click();
    const refuse = (name: string) => page.evaluate((n) => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', n); }; }, name);
    await refuse('NotAllowedError');
    await button(page, 'Start call').click();
    await expect(page.getByRole('alert')).toContainText('blocks the microphone');
    await refuse('NotFoundError');
    await button(page, 'Start call').click();
    await expect(page.getByRole('alert')).toContainText('No microphone was found');
    await microphone(page);
    await button(page, 'Start call').click();
    await state(page, 'Listening');
    await expect(button(page, 'Interrupt')).toBeDisabled();
    // Another model takes its place.
    await page.locator('[popovertarget]').click();
    await page.getByRole('listitem').filter({ hasText: 'Alpha 1B' }).getByRole('button', { name: 'Load' }).click();
    await state(page, 'Call ended');
    await expect(page.getByRole('alert')).toHaveText('The model was needed for something else.');
    await expect(button(page, 'Start call')).toBeDisabled();
    await expect(button(page, 'Load Omni LFM3 Omni')).toBeVisible();
  });
});

test('Talk without such a model leads to the search', async ({ page }) => {
  await load(page);
  await open(page, 'Talk');
  await expect(page.getByRole('heading', { name: 'There is no model on this PC yet that hears you' })).toBeVisible();
  await button(page, 'Find one').click();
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
    await expect(page.getByRole('heading', { name: 'No decision model is loaded' })).toBeVisible();
    await expect(page.getByLabel('Text to decide about')).toBeEditable();
    await page.screenshot({ path: 'shots/decisions-idle.png' });
    await button(page, 'Load Judge Small').click();
    await expect(page.getByRole('heading', { name: 'Judge Small is ready' })).toBeVisible({ timeout: 15_000 });
    const decide = button(page, 'Decide');
    const rows = page.locator('main ol li');
    await expect(decide).toBeDisabled();
    await page.getByLabel('Text to decide about').fill('I was charged twice. This is about billing, and it is urgent today.');
    await page.getByLabel('Your question about it').fill('Is the customer angry?');
    await page.keyboard.press('Enter');
    await expect(rows).toHaveText([/Yes\s*90%/, /No\s*10%/]);
    await page.getByLabel('One of several').check();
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
    await page.getByLabel('On a scale').check();
    await page.getByLabel('Possible answers').fill('can wait\ntoday');
    await decide.click();
    // A scale keeps its order, whatever is likely.
    await expect(rows).toHaveText([/can wait\s*20%/, /today\s*80%/]);
    await expect(page.locator('.best')).toHaveText('today');
    await page.setViewportSize({ width: 680, height: 480 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: 'shots/small-decisions-found.png' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, 'API');
    await button(page, 'Send').click();
    const status = page.getByRole('status').last();
    await expect(status).toContainText('angry: yes 90%, no 10%');
    await page.getByLabel('Test', { exact: true }).selectOption('On a scale');
    await button(page, 'Send').click();
    await expect(status).toContainText('urgency: can wait 80%');
    await page.screenshot({ path: 'shots/decisions-api.png' });
    await open(page, 'Downloads');
    await button(page, 'Judge Small').click();
    await expect(page.getByRole('definition').filter({ hasText: 'Probabilities for typed questions' })).toBeVisible();
    await open(page, 'Chat');
    await expect(page.getByLabel('Message')).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'Judge Small answers typed questions and cannot chat' })).toBeVisible();
    await expect(button(page, 'Load Alpha 1B')).toBeEnabled();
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
    await expect(button(page, 'Choose a recording')).toBeDisabled();
    await expect(button(page, 'Record')).toBeDisabled();
    await page.screenshot({ path: 'shots/transcribe-idle.png' });
    await button(page, 'Load Ears Small').click();
    await expect(page.getByRole('heading', { name: 'Ears Small is ready' })).toBeVisible();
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
    await expect(page.getByRole('alert')).toContainText('could not be read as sound');
    await button(page, 'Dismiss').click();
    await button(page, 'Record').click();
    // The test tone can start late on a busy PC.
    await page.waitForTimeout(3000);
    await button(page, 'Stop recording').click();
    await expect(page.getByRole('heading', { name: 'My recording' })).toBeVisible();
    await expect(page.getByRole('log')).toContainText('Hello from my own PC.');
    await open(page, 'Chat');
    await expect(page.getByRole('heading', { name: 'Ears Small writes down speech and cannot chat' })).toBeVisible();
    await expect(page.getByLabel('Message')).toBeDisabled();
    await page.screenshot({ path: 'shots/transcribe-chat.png' });
    await open(page, 'API');
    await button(page, 'Send').click();
    await expect(page.getByRole('status').last()).toContainText('Hello from my own PC.');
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
  await button(page, 'Load: Whisper tiny').click();
  await expect(page.getByRole('heading', { name: 'Whisper tiny is ready' })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'note.wav', mimeType: 'audio/wav', buffer: Buffer.from(wavBytes(Float32Array.from({ length: 32_000 }, (_, i) => 0.3 * Math.sin(i / 4)), 16_000)) });
  await expect(page.getByRole('log')).toHaveText('Hello from GPU. auto end');
  await open(page, 'API');
  // The call that fits the model is open already.
  await page.getByLabel('Test', { exact: true }).selectOption('Subtitles');
  await button(page, 'Send').click();
  await expect(page.getByRole('status').last()).toContainText('00:00:01,500 --> 00:00:02,000');
  await page.screenshot({ path: 'shots/api-subtitles.png' });
});

test.describe('sound for other apps', () => {
  test.use({ models: ['Omni'] });
  test('a recording in a request, and one that is uploaded first', async ({ page }) => {
    await button(page, /Omni/).click();
    await open(page, 'API');
    await button(page, /Responses$/).click();
    await page.getByLabel('Test', { exact: true }).selectOption('Recording');
    await expect(page.getByLabel('Request')).toHaveValue(/base64,SAMPLE/);
    await expect(page.getByText('A short recording that says')).toBeVisible();
    await button(page, 'Send').click();
    // The engine gets the real recording. RIFF begins with these letters in base64.
    await expect(page.getByRole('status').last()).toContainText('data:audio/wav;base64,UklGR');
    await button(page, /Upload a file$/).click();
    await button(page, 'Send').click();
    await expect(page.getByRole('status').last()).toContainText('speech.wav');
    await button(page, /Delete a file$/).click();
    await expect(page.locator('pre').first()).toContainText('client.files.delete("file-');
    await expect(page.getByLabel('Id in the address')).toHaveValue(/^file-/);
    await button(page, 'Send').click();
    await expect(page.getByRole('status').last()).toContainText('deleted');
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
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.screenshot({ path: 'shots/models-speech.png' });
  await button(page, 'Download').click();
  await button(page, 'Load: Listen').click();
  await expect(page.getByRole('heading', { name: 'Listen is ready' })).toBeVisible();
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
  await expect(page.getByLabel('Run without this window', { exact: true })).toHaveValue('lomodo serve my-alpha');
  await open(page, 'Downloads');
  await button(page, 'Alpha 1B').click();
  await button(page, 'Change name').click();
  await page.getByLabel('Name for other apps').fill('');
  await page.keyboard.press('Enter');
  await expect(name).toHaveText('model');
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
  await page.locator('aside li').hover();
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
  await open(page, 'Settings');
  await page.getByRole('radio', { name: 'Dark' }).check();
  await page.getByLabel('Context length').selectOption('16384');
  await expect(page.getByText('llama.cpp 9.9.9 (b999)')).toBeVisible();
  await expect(page.getByText(/^Talk page: call a model/)).toBeVisible();
  await page.getByText(/^1\.0\.0,/).click();
  await expect(page.getByText('Record your voice, and hear answers read aloud, for models that can.')).toBeVisible();
  await expect(button(page, 'Reload model')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await open(page, 'Settings');
  await expect(page.getByLabel('Context length')).toHaveValue('16384');
  await expect(page.getByText('The model is unloaded and other apps lose the API.')).toBeVisible();
  await page.getByLabel('When an app names another model').selectOption('Refuse the request');
  await expect(page.getByText('Only you choose the model.')).toBeVisible();
  await page.getByLabel('Closing the window').selectOption('tray');
  await expect(page.getByText('Open or quit Lomodo with its icon next to the clock.')).toBeVisible();
  await page.screenshot({ path: 'shots/settings-tray.png' });
  await page.reload();
  await expect(page.getByLabel('Closing the window')).toHaveValue('tray');
  await expect(page.getByLabel('When an app names another model')).toHaveValue('refuse');
  await open(page, 'API');
  await expect(page.getByLabel('Run without this window', { exact: true })).toHaveValue('lomodo serve');
  await page.screenshot({ path: 'shots/api-serve.png' });
});

test('each screen has a plain address, and Back works', async ({ page }) => {
  await open(page, 'Models');
  await open(page, 'Settings');
  expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe('/settings');
  await page.reload();
  await expect(page.getByLabel('Context length')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Search Hugging Face')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Message')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
});

test('stays centred on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  await load(page);
  for (const [screen, part] of [['API', '.page'], ['Settings', '.page'], ['Chat', '.column']] as const) {
    await open(page, screen);
    const box = (await page.locator(part).boundingBox())!;
    const main = (await page.locator(screen === 'Chat' ? 'main > section' : 'main').boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - main.x - main.width / 2), screen).toBeLessThan(12);
    await page.screenshot({ path: `shots/wide-${screen.toLowerCase()}.png` });
  }
  await page.locator('[popovertarget]').click();
  await page.screenshot({ path: 'shots/wide-menu.png' });
});

test('works in a small window', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 480 });
  for (const screen of ['Chat', 'Talk', 'Transcribe', 'Embeddings', 'Decisions', 'Models', 'Downloads', 'API', 'Settings']) {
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

test.describe('without an engine', () => {
  test.use({ engine: 'missing', refusals: true });
  test('says why, and offers another try', async ({ page }) => {
    const notice = page.getByRole('status').filter({ hasText: 'The engine is not installed.' });
    await expect(notice).toContainText('GitHub no longer has this file.');
    await page.screenshot({ path: 'shots/no-engine.png' });
    await button(page, 'Download engine').click();
    await expect(notice).toBeVisible();
    await button(page, 'Load Alpha 1B').click();
    await expect(page.getByRole('alert')).toContainText('The engine is not installed yet.');
  });
});
