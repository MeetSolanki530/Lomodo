import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openPage, openPart, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const toast = (page: Page, text: string | RegExp) => page.locator('.toast').filter({ hasText: text });
async function load(page: Page) {
  await pickModel(page, 'Alpha 1B');
  await expect(button(page, 'Send')).toBeVisible();
  await expect(toast(page, 'Alpha 1B is loaded')).toBeVisible();
}
async function ask(page: Page, text: string) { await page.getByLabel('Message').fill(text); await page.keyboard.press('Enter'); }
/** Nothing is wider than the window, and nothing is cut at its right edge. */
const fits = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main input, main h1, main h2, main p, main label')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.menu, .svelte-flow, .hidden-label')).filter((e) => { const box = e.getBoundingClientRect(); return box.width > 0 && box.right > innerWidth + 1; }).map((e) => e.outerHTML.slice(0, 120)));

test.describe('the first start', () => {
  test.use({ welcome: true, models: [] });
  test('four short screens with the keyboard, kept when the window closes in between, and never again afterwards', async ({ page }) => {
    await page.getByLabel('Your first name, for the greeting').fill('Asha Rao');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Your first model' })).toBeFocused();
    // The window is closed and opened again.
    await page.reload();
    await expect(page.getByLabel('Your first name, for the greeting')).toHaveValue('Asha');
    await button(page, 'Next').click();
    await button(page, 'Next').click();
    await page.getByRole('switch', { name: /^API for other programs/ }).uncheck();
    await button(page, 'Next').click();
    await expect(page.getByText('4 of 4')).toBeVisible();
    await page.screenshot({ path: 'shots/welcome-4.png' });
    await button(page, 'Back').click();
    await expect(page.getByRole('switch', { name: /^API for other programs/ })).not.toBeChecked();
    await button(page, 'Next').click();
    await button(page, 'Start chatting').click();
    await expect(page.locator('.ask h1')).toContainText('Asha');
    await page.reload();
    await expect(page.getByLabel('Message')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome to Lomodo' })).toHaveCount(0);
  });
  test('can be left at once, and fits a small window', async ({ page }) => {
    await page.setViewportSize({ width: 620, height: 560 });
    for (let i = 0; i < 3; i++) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await button(page, 'Next').click(); }
    await button(page, 'Skip').click();
    await expect(page.locator('.ask h1')).toBeVisible();
  });
});

test('messages tell what happened: loaded, unloaded, a chat copied and deleted', async ({ page }) => {
  await load(page);
  await page.screenshot({ path: 'shots/toast.png' });
  await toast(page, 'Alpha 1B is loaded').hover();
  await page.waitForTimeout(4200);
  await expect(toast(page, 'Alpha 1B is loaded')).toBeVisible();
  await page.mouse.move(600, 300);
  await expect(toast(page, 'Alpha 1B is loaded')).toBeHidden({ timeout: 7000 });
  await ask(page, 'Tell me about boats');
  await expect(button(page, 'Try again')).toBeVisible();
  await button(page, 'Continue from here in a new chat').click();
  await expect(toast(page, 'You are now in a new branch of this chat.')).toBeVisible();
  await page.locator('[popovertarget=chat-model-menu]').click();
  await page.locator('#chat-model-menu').getByRole('button', { name: 'Unload' }).click();
  await expect(toast(page, 'Alpha 1B is unloaded.')).toBeVisible();
  // It stands right above the message box, and right above the bar where nothing else is.
  const gap = async (what: string) => { const [card, below] = [await page.locator('.toast').last().boundingBox(), await page.locator(what).boundingBox()]; return below!.y - (card!.y + card!.height); };
  await expect.poll(() => gap('.bottom form')).toBeLessThan(14);
  expect(await gap('.bottom form')).toBeGreaterThan(5);
  await toast(page, 'Alpha 1B is unloaded.').hover();
  await page.getByRole('navigation').getByRole('button', { name: 'My models', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => gap('footer')).toBeLessThan(14);
});

test('the open chat can be pressed again while it asks, and the question stands below the words', async ({ page }) => {
  await load(page);
  await ask(page, 'call weather {"place":"Pune"}');
  const asks = page.getByRole('group', { name: 'Allow the model to use Weather?' });
  await expect(asks).toBeVisible();
  const row = page.getByRole('navigation').getByRole('button', { name: /^call weather/ }).first();
  await row.click();
  await expect(asks).toBeVisible();
  await button(page, 'New chat').first().click();
  await row.click();
  // It still waits there, also after another chat was open.
  await expect(asks).toBeVisible();
  await asks.getByRole('button', { name: 'Don’t allow' }).click();
  await expect(page.locator('.answer')).toContainText('Weather wasn’t allowed');
  await expect(page.locator('.answer .error')).toHaveCount(0);
});

test('nothing jumps when an answer is ready', async ({ page }) => {
  await load(page);
  await ask(page, 'Tell me about boats');
  const top = () => page.locator('.answer').last().evaluate((e) => e.getBoundingClientRect().top + e.closest('.view')!.scrollTop);
  await expect(page.locator('.answer .body').last()).not.toBeEmpty();
  const before = await top();
  await expect(button(page, 'Try again')).toBeVisible();
  expect(Math.abs((await top()) - before)).toBeLessThan(2);
});

test('the menu is narrow when folded, also after its border was dragged, and its hint is beside the mouse', async ({ page }) => {
  const border = page.getByRole('separator').first();
  const box = (await border.boundingBox())!;
  await page.mouse.move(box.x + 3, 400);
  const hint = page.locator('[popover=manual]:popover-open, .tip:popover-open').first();
  await expect(hint).toBeVisible();
  const at = (await hint.boundingBox())!;
  expect([Math.abs(at.x - box.x) < 60, Math.abs(at.y - 400) < 60]).toEqual([true, true]);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, 400, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  await expect(hint).toBeHidden();
  const width = () => page.locator('.side:has(nav)').evaluate((e) => (e as HTMLElement).offsetWidth);
  expect(await width()).toBeGreaterThan(300);
  await button(page, 'Hide sidebar').click();
  expect(await width()).toBe(48);
  await button(page, 'Show sidebar').click();
  expect(await width()).toBeGreaterThan(300);
  await page.setViewportSize({ width: 620, height: 700 });
  await expect.poll(width).toBe(48);
});

test('small windows: every page of the Playground and Settings fits', async ({ page }) => {
  await page.setViewportSize({ width: 620, height: 700 });
  for (const name of ['Characters', 'Agents', 'Tools', 'Skills', 'Transcribe', 'Speech', 'Embeddings', 'Decisions', 'Library', 'API']) {
    await openPage(page, name);
    await page.waitForTimeout(150);
    expect(await fits(page), name).toEqual([]);
    await page.screenshot({ path: `shots/small-${name}.png` });
  }
  await openPart(page, 'Tools in chats');
  const [words, control] = [await page.locator('label.row .about').first().boundingBox(), await page.locator('label.row input').first().boundingBox()];
  expect(control!.x).toBeGreaterThan(words!.x + words!.width - 1);
});

test('the API page says in one row that no model is loaded, and all calls are equally readable', async ({ page }) => {
  await page.route('**/*', (route) => route.continue());
  await openPart(page, 'Running a model');
  await openPage(page, 'API');
  const colours = await page.locator('.call .path').evaluateAll((all) => [...new Set(all.map((e) => getComputedStyle(e).color))]);
  expect(colours).toHaveLength(1);
  const top = await page.getByRole('region', { name: /calls/i }).or(page.locator('section.list')).first().evaluate((e) => e.getBoundingClientRect().top - document.querySelector('main')!.getBoundingClientRect().top);
  expect(top).toBeLessThan(2);
  await page.screenshot({ path: 'shots/api-row.png' });
});

test('on the API page every call stands in the same places', async ({ page }) => {
  for (const width of [1280, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    await openPage(page, 'API');
    const seen = new Set<string>();
    const fields = new Set<string>();
    const calls = page.locator('section.list .call:has(.path)');
    for (let i = 0; i < (await calls.count()); i++) {
      await calls.nth(i).click();
      const now = await page.evaluate(() => {
        const at = (e: Element | null) => { const b = e!.getBoundingClientRect(); return [Math.round(b.top), Math.round(b.height)]; };
        const id = document.querySelector('#call-id')?.getBoundingClientRect();
        return { places: JSON.stringify([at(document.querySelector('.call > .title')), ...[...document.querySelectorAll('.half > .bar')].map(at), at(document.querySelector('.title .address')), at(document.querySelector('.title .send'))]), id: id ? `${Math.round(id.left)} ${Math.round(id.top)} ${Math.round(id.height)}` : '' };
      });
      seen.add(now.places);
      if (width === 1280) expect(await page.locator('.call > .title p').evaluate((e) => [e.scrollWidth <= e.clientWidth, e.textContent!.length > 5])).toEqual([true, true]);
      if (now.id) fields.add(now.id);
    }
    expect([...seen], `${width}`).toHaveLength(1);
    expect([...fields], `${width}`).toHaveLength(1);
    const [, left, right] = JSON.parse([...seen][0]!) as number[][];
    // Side by side both begin at the same height, below each other they are equally high.
    if (width === 1280) expect(left).toEqual(right); else expect(left![1]).toBe(right![1]);
  }
});
test('the tool pages have one format', async ({ page }) => {
  const seen = new Set<string>();
  for (const name of ['Transcribe', 'Embeddings', 'Decisions', 'Speech']) {
    await openPage(page, name);
    await expect(page.locator('.halves .foot button').first()).toBeVisible();
    seen.add(await page.evaluate(() => { const at = (e: Element) => { const words = document.createRange(); words.selectNodeContents(e); const b = (e.matches('label') ? words : e).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.height)]; }; return JSON.stringify([...document.querySelectorAll('.halves .bar, .halves .foot, .halves label.name')].filter((e) => !e.matches('label') || e.textContent === 'Model').map(at)); }));
    // The large field stands last, above the button.
    expect(await page.locator('.halves .input > :last-child').evaluate((e) => e.classList.contains('grow')), name).toBe(true);
    await expect(page.locator('.halves .bar .says')).not.toBeEmpty();
  }
  expect([...seen]).toHaveLength(1);
});
test('the hint on the API page leads to a model that can do it', async ({ page }) => {
  await openPage(page, 'API');
  // A chat model is on this PC, and is loaded by the request itself.
  await expect(page.getByText('Loads Alpha 1B first.')).toBeVisible();
  await page.locator('section.list .call', { hasText: '/embeddings' }).click();
  await button(page, 'Load an embedding model').click();
  await expect(page.getByLabel('Kind of model')).toHaveValue('embeddings');
});
test('the lists of the message box: what is in use says so, and Escape takes back a sign from the menu', async ({ page }) => {
  const box = page.getByLabel('Message');
  await button(page, 'Add').click();
  await page.getByRole('button', { name: /^Tool/ }).click();
  await expect(box).toHaveValue('@');
  const last = page.getByRole('option', { name: /Tools in all chats/ });
  const [row, list] = [await last.boundingBox(), await page.getByRole('listbox').boundingBox()];
  expect(row!.y + row!.height).toBeLessThanOrEqual(list!.y + list!.height + 1);
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('');
  await box.fill('@calc');
  await page.keyboard.press('Enter');
  await box.fill('@calc');
  await expect(page.getByRole('option', { name: /^Calculator/ })).toContainText('Already in use');
});

test('Text to speech: a kind of its own in the search, and plain words for a text without words', async ({ page }) => {
  await openPage(page, 'Speech');
  await page.getByLabel('Text', { exact: true }).fill('??? ...');
  await expect(page.getByText('There are no words to read.')).toBeVisible();
  await expect(button(page, 'Read it aloud')).toBeDisabled();
  await button(page, 'Find others').click();
  await expect(page.getByLabel('Kind of model')).toHaveValue('voices');
  await expect(page.getByLabel('Kind of model').locator('option:checked')).toHaveText('Text to speech');
  await expect(button(page, /Speaker/)).toBeVisible();
});

/** Descriptions whose last line has only a word or two, while the line above is long. */
const leftovers = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('p, .muted, h1, h2')].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('.body, .answer, pre, .bubble') && ![...e.children].some((c) => getComputedStyle(c).display !== 'inline')).flatMap((e) => {
  const range = document.createRange();
  range.selectNodeContents(e);
  const lines = new Map<number, { left: number; right: number }>();
  for (const { top, left, right, width } of range.getClientRects()) { if (!width) continue; const at = [...lines.keys()].find((t) => Math.abs(t - top) < 6) ?? top; const now = lines.get(at); lines.set(at, { left: Math.min(left, now?.left ?? left), right: Math.max(right, now?.right ?? right) }); }
  const widths = [...lines.entries()].sort(([a], [b]) => a - b).map(([, l]) => l.right - l.left);
  return widths.length > 1 && widths.length < 7 && widths.at(-1)! < 0.4 * Math.max(...widths) ? [`${e.textContent!.trim().slice(0, 90)} (${widths.map(Math.round).join(', ')})`] : [];
}));
test.describe('without any model', () => {
  test.use({ models: [] });
  for (const width of [1280, 1536, 620]) test(`descriptions have no line with a word or two left over, ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const wrong: string[] = [];
    for (const name of ['Talk', 'Models', 'Downloads', 'Characters', 'Agents', 'Tools', 'Skills', 'Transcribe', 'Speech', 'Embeddings', 'Decisions', 'Library', 'API']) {
      await openPage(page, name);
      await page.waitForTimeout(250);
      wrong.push(...(await leftovers(page)).map((text) => `${name}: ${text}`));
      if (width !== 1536) await page.screenshot({ path: `shots/empty-${name}-${width}.png` });
    }
    for (const part of ['Running a model', 'Sound', 'Dictation', 'Tools in chats', 'Learning from ratings', 'Other apps and closing', 'Appearance', 'Updates'] as const) {
      await openPart(page, part);
      wrong.push(...(await leftovers(page)).map((text) => `${part}: ${text}`));
    }
    expect(wrong).toEqual([]);
  });
  test('suggests models where there are none, with whose voice speaks, and shows a download on every page', async ({ page }) => {
    await openPage(page, 'Talk');
    await expect(page.locator('main').getByText('Own voice')).toHaveCount(1);
    await expect(page.locator('main').getByText('Windows voice')).toHaveCount(2);
    // Side by side, names and buttons stand at the same height.
    const level = () => page.locator('main ul:has(.get) > li').evaluateAll((all) => all.slice(0, 2).map((li) => ['.what', '.size', '.get'].map((part) => { const box = li.querySelector(part)!.getBoundingClientRect(); return Math.round(box.top + box.height / 2); })));
    await page.setViewportSize({ width: 1400, height: 800 });
    await expect(button(page, 'Download Gemma 4 E2B')).toBeEnabled();
    const [one, two] = await level();
    expect(one).toEqual(two);
    await openPage(page, 'Downloads');
    await expect(page.getByRole('heading', { name: 'Good models to begin with' })).toBeVisible();
    // The page of the model that the test site sends slowly.
    await openPage(page, 'Models');
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await page.getByRole('radio', { name: /Q4_K_M/ }).check();
    await button(page, 'Download').click();
    await openPage(page, 'Skills');
    const card = page.getByRole('region', { name: /^Download of/ });
    await expect(card).toContainText('of 14 MB');
    await expect(card).toContainText('Beta-2B');
    // Small, and large again. It stays as it was chosen.
    await card.getByRole('button', { name: 'Make it small' }).click();
    await expect(card).toContainText('%');
    await expect(card.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    expect((await card.boundingBox())!.height).toBeLessThan(44);
    await page.screenshot({ path: 'shots/download-small.png' });
    await card.getByRole('button', { name: 'Show more' }).click();
    await expect(card.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await page.screenshot({ path: 'shots/download-card.png' });
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await expect(card).toHaveCount(0);
    await expect(toast(page, 'is downloaded')).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('the list of downloads', () => {
  test.use({ models: [] });
  test('keeps what was deleted, finds it, and forgets it without touching a file', async ({ page }) => {
    await page.getByRole('navigation').getByRole('button', { name: 'Downloads', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No downloads yet' })).toBeVisible();
    await button(page, 'Find more models').click();
    await page.getByLabel('Kind of model').selectOption('');
    await page.getByLabel('Search Hugging Face').fill('beta');
    await button(page, /Beta-2B/).click();
    await page.getByRole('radio', { name: /Q4_K_M/ }).check();
    await button(page, 'Download').click();
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible({ timeout: 30_000 });
    await openPage(page, 'Downloads');
    await button(page, 'Beta 2B').click();
    await button(page, 'Delete from PC').click();
    await button(page, 'Delete').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Downloads', exact: true }).click();
    const card = page.locator('.card').first();
    await expect(card).toContainText('Deleted');
    await expect(card.locator('.name > span').first()).toHaveCSS('text-decoration-line', 'line-through');
    await expect(card.getByRole('button', { name: 'Download again' })).toBeVisible();
    await page.screenshot({ path: 'shots/history.png' });
    await page.getByLabel('Search downloads').fill('zebra');
    await expect(page.getByText('Nothing found.')).toBeVisible();
    await page.getByLabel('Search downloads').fill('beta');
    await expect(card).toBeVisible();
    await button(page, 'Clear all').click();
    await expect(page.getByRole('heading', { name: 'No downloads yet' })).toBeVisible();
  });
});
test('a model that does not think says so, at the same place', async ({ page }) => {
  await load(page);
  await page.locator('[popovertarget=chat-model-menu]').click();
  await expect(page.getByRole('radiogroup', { name: 'Thinking of Alpha 1B' }).getByRole('radio').first()).toBeEnabled();
});
test.describe('without thinking', () => {
  test.use({ models: ['Plain 1B'] });
  test('the choice is there, switched off and disabled', async ({ page }) => {
    await pickModel(page, 'Plain 1B');
    await expect(toast(page, 'Plain 1B is loaded')).toBeVisible();
    await page.locator('[popovertarget=chat-model-menu]').click();
    const choice = page.getByRole('radiogroup', { name: 'Thinking of Plain 1B' });
    await expect(choice).toContainText('This model doesn’t think');
    await expect(choice.getByRole('radio', { name: 'Off' })).toBeChecked();
    for (const one of await choice.getByRole('radio').all()) await expect(one).toBeDisabled();
  });
});

test('the Engine page tells what is installed and what runs now', async ({ page, app }) => {
  await load(page);
  await openPage(page, 'Settings');
  await page.locator('main').getByRole('button', { name: 'Engine and graphics card', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Installed' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Alpha 1B', { timeout: 30_000 });
  await expect(page.locator('main')).toContainText('GB in RAM');
  await expect(page.locator('main')).toContainText('Skills and functions in Python run with');
  await expect(page.locator('main')).toContainText('Not used yet');
  // Fifty packages take one line until somebody wants to see them.
  const box = join(app, 'box');
  mkdirSync(join(box, 'node_modules'), { recursive: true });
  for (let i = 10; i < 58; i++) mkdirSync(join(box, 'python', 'Lib', 'site-packages', `${i === 30 ? 'a_package_with_a_very_long_name_that_somebody_has_chosen_for_it_without_much_thought' : `package_${i}`}-1.0.${i}.dist-info`), { recursive: true });
  writeFileSync(join(box, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/slugify': { version: '1.6.6' }, 'node_modules/left-pad': { version: '1.3.0' } } }));
  const packages = page.locator('.packages');
  await expect(packages).toContainText('50 packages', { timeout: 15_000 });
  await expect(packages.getByRole('listitem')).toHaveCount(0);
  await packages.locator('summary').click();
  await expect(packages.getByRole('listitem')).toHaveCount(50);
  await expect(packages.getByRole('button', { name: 'Remove slugify' })).toHaveText('Remove');
  await packages.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'shots/packages.png' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 620, height: 640 });
  await packages.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'shots/packages-small.png' });
  await page.setViewportSize({ width: 1180, height: 740 });
  await packages.getByRole('button', { name: 'Remove all' }).click();
  await packages.getByRole('group').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(packages).toHaveCount(0, { timeout: 15_000 });
  await button(page, 'Copy all details').click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain('Processor: ');
  expect(copied).not.toMatch(/Users/);
});

test('TinyASR is found, and shows the languages of each file', async ({ page }) => {
  await openPage(page, 'Models');
  await page.getByLabel('Search Hugging Face').fill('tinyasr');
  await page.keyboard.press('Enter');
  await page.getByText('TinyASR', { exact: true }).first().click();
  const sizes = page.getByRole('complementary', { name: 'Sizes' });
  await expect(sizes).toContainText('Gujarati, Bangla, Punjabi, Sinhala, Odia, Assamese');
  await expect(sizes.getByRole('radio')).toHaveCount(3);
  // The one with the language of this PC is chosen.
  await expect(sizes.getByRole('radio', { name: /^English/ })).toBeChecked();
  await page.screenshot({ path: 'shots/tinyasr.png' });
  await sizes.getByRole('button', { name: 'Download' }).click();
  await openPage(page, 'Transcribe');
  await page.getByLabel('Model', { exact: true }).selectOption({ label: 'TinyASR English, Spanish, Italian, Portuguese' });
});

test('empty pages have the same places for sign, heading, words, buttons and examples', async ({ page }) => {
  const seen: Record<string, string> = {};
  for (const name of ['Characters', 'Agents', 'Skills']) {
    await openPage(page, name);
    await expect(page.locator('.fresh .samples')).toBeVisible();
    seen[name] = await page.evaluate(() => JSON.stringify(['.fresh h1', '.fresh > p', '.fresh .ways', '.fresh .samples'].map((what) => Math.round(document.querySelector(what)!.getBoundingClientRect().top))));
  }
  expect(new Set(Object.values(seen)).size, JSON.stringify(seen)).toBe(1);
});
test('words that are typed without a chosen field go into the message', async ({ page }) => {
  await page.locator('.ask h1').click();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.type('Hello there');
  await expect(page.getByLabel('Message')).toHaveValue('Hello there');
  await expect(page.getByLabel('Message')).toBeFocused();
  // A button keeps its keys.
  await page.getByLabel('Message').fill('');
  await button(page, 'New chat').first().focus();
  await page.keyboard.press('x');
  await expect(page.getByLabel('Message')).toHaveValue('');
});
test('ready skills and characters are one click away', async ({ page }) => {
  await load(page);
  await openPage(page, 'Skills');
  await button(page, 'Try short-mail').click();
  await expect(page.getByLabel('Message')).toHaveValue(/landlord/);
  await expect(button(page, 'Stop using short-mail').or(page.getByRole('button', { name: /short-mail/ })).first()).toBeVisible();
  await openPage(page, 'Skills');
  await expect(button(page, 'Try short-mail')).toHaveCount(0);
  await expect(button(page, 'Try proofread')).toBeVisible();
  await openPage(page, 'Characters');
  await page.screenshot({ path: 'shots/samples-characters.png' });
  await button(page, 'Try Captain Ada').click();
  await expect(page.getByText('The barometer has dropped since noon.')).toBeVisible();
  await button(page, 'How did you become a captain?').click();
  await expect(page.locator('.answer .body').last()).not.toBeEmpty();
});
test('code says what to install first', async ({ page }) => {
  await openPage(page, 'API');
  await expect(page.getByText(/^pip install openai==/)).toBeVisible();
  await page.getByRole('radio', { name: 'JavaScript' }).first().click();
  await expect(page.getByText(/^npm install openai@/)).toBeVisible();
  await page.getByRole('radio', { name: 'curl' }).first().click();
  await expect(page.getByText(/npm install|pip install/)).toHaveCount(0);
});

test('in winter snow falls on an empty chat, can be taken, and lets every other click through', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 28, 12));
  await page.reload();
  const [snow, box, cursor] = [page.locator('main canvas'), page.locator('.bottom form'), () => page.evaluate(() => document.querySelector<HTMLElement>('.inside')!.style.cursor)];
  await expect(snow).toHaveCount(1);
  await expect(snow).toHaveCSS('pointer-events', 'none');
  // It lies on the message box already. The hand shows where it can be taken.
  const at = (await box.boundingBox())!;
  let found = 0;
  for (let x = at.x + 40; x < at.x + at.width - 40 && !found; x += 9) {
    await page.mouse.move(x, at.y - 40);
    await page.mouse.move(x, at.y - 2);
    if (await cursor() === 'grab') found = x;
  }
  expect(found).toBeGreaterThan(0);
  await page.mouse.down();
  await page.mouse.move(found - 60, at.y - 150, { steps: 5 });
  expect(await cursor()).toBe('grabbing');
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
  await page.screenshot({ path: 'shots/snow.png' });
  await page.mouse.up();
  expect(await cursor()).toBe('');
  await page.getByLabel('Message').click();
  await page.keyboard.type('Hello');
  await expect(page.getByLabel('Message')).toHaveValue('Hello');
  await page.locator('[popovertarget=chat-model-menu]').click();
  await expect(page.locator('#chat-model-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  // Off stays off.
  await page.getByRole('switch', { name: 'Snow' }).uncheck();
  await expect(snow).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Snow' })).not.toBeChecked();
  await expect(snow).toHaveCount(0);
});

test('without a season, or with less movement, nothing falls and no card is there', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 10, 12));
  await page.reload();
  await expect(page.locator('.ask h1')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Snow' })).toHaveCount(0);
  await page.clock.setFixedTime(new Date(2026, 11, 28, 12));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('.ask h1')).toBeVisible();
  await expect(page.locator('main canvas')).toHaveCount(0);
});

test('the length of the context can be changed from the bar at the bottom', async ({ page }) => {
  await load(page);
  const opener = page.locator('footer').getByRole('button', { name: /^Context: 8K tokens/ });
  await opener.click();
  const menu = page.locator('#context-menu');
  await expect(menu.getByRole('button', { name: /^8K tokens/ })).toHaveAttribute('aria-current', 'true');
  await page.screenshot({ path: 'shots/context-menu.png' });
  const box = (await menu.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('footer').boundingBox())!.y + 4);
  await menu.getByRole('button', { name: /^4K tokens/ }).click();
  await expect(menu).toBeHidden();
  // The model starts again with it, without a question.
  await expect(page.locator('footer').getByRole('button', { name: /^Context: 4K tokens/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Alpha 1B', { exact: true }).first()).toBeVisible();
  await openPart(page, 'Running a model');
  await expect(page.getByLabel('Context length')).toHaveValue('4096');
});

test('what models run on can be chosen in the bar at the bottom and in Settings', async ({ page }) => {
  const opener = page.locator('footer').getByRole('button', { name: /^Device: / });
  await expect(opener).toContainText('Automatic');
  await load(page);
  await expect(opener).toContainText('CUDA');
  await opener.click();
  const menu = page.locator('#device-menu');
  await expect(menu.getByRole('button', { name: /^Automatic/ })).toHaveAttribute('aria-current', 'true');
  await page.screenshot({ path: 'shots/device-menu.png' });
  await menu.getByRole('button', { name: /^Processor/ }).click();
  await expect(opener).toHaveText(/Device\s*CPU/, { timeout: 15_000 });
  await openPart(page, 'Running a model');
  await expect(page.getByLabel('Models run on')).toHaveValue('cpu');
  await page.getByLabel('Models run on').selectOption('auto');
  // Settings say that the model has to start again, and do not do it by themselves.
  await button(page, 'Reload model').click();
  await expect(opener).toContainText('CUDA', { timeout: 15_000 });
});
