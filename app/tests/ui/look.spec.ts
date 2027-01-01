import type { Page } from '@playwright/test';
import { expect, openPage, openPart, pickModel, test } from './app.ts';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pick = (page: Page, group: string, name: string) => page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true }).click();
const px = (page: Page, where: string, what: string) => page.locator(where).first().evaluate((e, name) => parseFloat(getComputedStyle(e).getPropertyValue(name)), what);
async function start(page: Page) {
  await pickModel(page, 'Alpha 1B');
  await expect(page.locator('[popovertarget=chat-model-menu] .name')).toHaveText('Alpha 1B', { timeout: 15_000 }); await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
}
async function ask(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.keyboard.press('Enter');
  await expect(button(page, 'Try again')).toBeVisible({ timeout: 15_000 });
}
/** Nothing stands out of the window to the side, on this page. */
const sideways = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main *')]
  .filter((e) => e.checkVisibility() && !e.closest('pre, .table, [role=tablist], [popover], .hidden-label, svg, textarea') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => `${e.tagName}.${e.className}`).slice(0, 3));

test('appearance: size, width and font change the chat at once, and stay', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 800 });
  await start(page);
  await ask(page, 'Hello');
  // The answer is as large as the question.
  expect(await px(page, '.answer > .body', 'font-size')).toBe(16);
  expect(await px(page, '.bubble', 'font-size')).toBe(16);
  const wide = () => page.locator('[role=log]').evaluate((e) => Math.round(e.getBoundingClientRect().width));
  expect(await wide()).toBe(768);
  await openPart(page, 'Appearance');
  for (const [size, expected] of [['Small', 14], ['Large', 18.4], ['Largest', 21.6]] as const) {
    await pick(page, 'Text size', size);
    await openPage(page, 'Chat');
    for (const where of ['.answer > .body', '.bubble', 'textarea[aria-label="Message"]']) expect(await px(page, where, 'font-size'), `${size} ${where}`).toBeCloseTo(expected, 1);
    // Only chats grow. The menu keeps its size.
    expect(await px(page, 'nav button', 'font-size')).toBeLessThan(16);
    await openPart(page, 'Appearance');
  }
  await pick(page, 'Chat width', 'Wide');
  await openPage(page, 'Chat');
  expect(await wide()).toBe(1080);
  await page.screenshot({ path: 'shots/look-large-wide.png' });
  await openPart(page, 'Appearance');
  await pick(page, 'Chat width', 'Full window');
  await page.getByLabel('Font', { exact: true }).selectOption({ label: 'OpenDyslexic' });
  await openPage(page, 'Chat');
  expect(await wide()).toBeGreaterThan(1200);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => [...document.fonts].some((f) => f.family.includes('OpenDyslexic') && f.status === 'loaded'))).toBe(true);
  await page.reload();
  await button(page, 'Hello').click();
  await expect(page.locator('.answer > .body')).toBeVisible();
  expect([await px(page, '.bubble', 'font-size') > 21, await wide() > 1200, (await page.evaluate(() => getComputedStyle(document.body).fontFamily)).startsWith('OpenDyslexic')]).toEqual([true, true, true]);
  await page.screenshot({ path: 'shots/look-dyslexic-full.png' });
});

for (const theme of ['Light', 'Dark']) test(`appearance: bubbles, like a page, time and contrast (${theme})`, async ({ page }) => {
  await start(page);
  await ask(page, 'Hello');
  await ask(page, 'And a second question');
  const colour = (where: string, what: string) => page.locator(where).first().evaluate((e, name) => getComputedStyle(e).getPropertyValue(name), what);
  await expect(page.locator('time')).toHaveCount(0);
  await openPart(page, 'Appearance');
  await pick(page, 'Theme', theme);
  await page.getByLabel('Time and duration').check();
  await pick(page, 'Messages', 'Bubbles');
  await openPage(page, 'Chat');
  await expect(page.locator('time')).toHaveCount(4);
  await expect(page.locator('time').first()).toHaveText(/^\d\d:\d\d$/);
  await expect(page.getByText(/^answered in (under 1|\d+) s$/)).toHaveCount(2);
  expect(await colour('.answer > .body', 'border-top-left-radius')).toBe('16px');
  expect(await colour('.bubble', 'background-color')).not.toBe(await colour('.answer > .body', 'background-color'));
  await page.screenshot({ path: `shots/look-bubbles-${theme.toLowerCase()}.png` });
  await openPart(page, 'Appearance');
  await pick(page, 'Messages', 'Like a page');
  await openPage(page, 'Chat');
  // Questions begin where the answers begin.
  const left = (where: string) => page.locator(where).first().evaluate((e) => Math.round(e.getBoundingClientRect().left));
  expect(await left('.bubble')).toBe(await left('.answer > .body'));
  // A bar at the bottom shows a fact as a whole or not at all.
  expect(await page.evaluate(() => { const row = document.querySelector('footer .facts')!.getBoundingClientRect(); return [...document.querySelectorAll('footer .facts div')].map((e) => e.getBoundingClientRect()).filter((b) => b.top < row.bottom - 2 && b.right > row.right + 1).length; })).toBe(0);
  await page.screenshot({ path: `shots/look-page-${theme.toLowerCase()}.png` });
  await openPart(page, 'Appearance');
  const grounds = () => page.evaluate(() => ['--surface', '--ground', '--panel', '--code', '--line'].map((name) => getComputedStyle(document.documentElement).getPropertyValue(name)).join());
  const before = await grounds();
  await page.getByLabel('Higher contrast').check();
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  expect(await grounds()).toBe(before);
  expect(await colour('body', 'color')).toBe(theme === 'Light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)');
  await page.getByRole('radiogroup', { name: 'Messages' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `shots/look-settings-${theme.toLowerCase()}.png` });
  await openPage(page, 'Chat');
  await page.screenshot({ path: `shots/look-contrast-${theme.toLowerCase()}.png` });
});

test('the greeting uses the first name, which can be changed or left out', async ({ page }) => {
  const greeting = page.locator('.ask h1');
  await expect(greeting).toContainText('User');
  await openPart(page, 'Appearance');
  const name = page.getByLabel('Your first name');
  await expect(name).toHaveValue('User');
  await name.fill('Priya Sharma');
  await name.press('Tab');
  // Only the first one is kept.
  await expect(name).toHaveValue('Priya');
  await openPage(page, 'Chat');
  await expect(greeting).toContainText('Priya');
  await expect(greeting).not.toContainText('Sharma');
  await page.screenshot({ path: 'shots/greeting-name.png' });
  await page.reload();
  await expect(greeting).toContainText('Priya');
  await openPart(page, 'Appearance');
  await name.fill('');
  await name.press('Tab');
  await openPage(page, 'Chat');
  await expect(greeting).not.toContainText(/Priya|User| ,/);
});

test('appearance: every font of the list is really used', async ({ page }) => {
  await openPart(page, 'Appearance');
  const list = page.getByLabel('Font', { exact: true });
  const width = () => page.evaluate(() => { const probe = document.body.appendChild(document.createElement('span')); probe.textContent = 'The quick brown fox jumps over the lazy dog'; const { width } = probe.getBoundingClientRect(); probe.remove(); return Math.round(width * 10) / 10; });
  const seen = new Set<number>();
  for (const [value, family] of [['atkinson', 'Atkinson'], ['windows', 'Segoe UI'], ['calibri', 'Calibri'], ['verdana', 'Verdana'], ['georgia', 'Georgia'], ['dyslexic', 'OpenDyslexic']] as const) {
    await list.selectOption(value);
    await expect(page.locator('html')).toHaveAttribute('data-font', value);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain(family);
    await page.waitForTimeout(200);
    seen.add(await width());
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `shots/font-${value}.png` });
  }
  // A font that is missing would look like another one, and be as wide.
  expect(seen.size).toBe(6);
});

test('closing: the logo comes back, and leaves before the window does', async ({ page }) => {
  await start(page);
  await page.evaluate(() => dispatchEvent(new Event('lomodo-closing')));
  const logo = page.locator('.opening.closing .ground');
  await expect(logo).toBeVisible();
  // The window waits 520 ms (core/src/farewell.rs). By then the logo has to be gone.
  const length = await page.evaluate(() => Math.max(...document.querySelector('.opening')!.getAnimations({ subtree: true }).map((a) => Number(a.effect!.getComputedTiming().endTime))));
  expect(length).toBeLessThanOrEqual(500);
  await expect(logo).toHaveCSS('opacity', '0');
});

test('appearance: the widest font and the largest text fit a small window on every page', async ({ page }) => {
  await page.setViewportSize({ width: 620, height: 700 });
  await start(page);
  await ask(page, 'Hello, this question has so many words that it has to break into several lines in a small window');
  await openPart(page, 'Appearance');
  await pick(page, 'Text size', 'Largest');
  await pick(page, 'Messages', 'Bubbles');
  await page.getByLabel('Time and duration').check();
  await page.getByLabel('Font', { exact: true }).selectOption({ label: 'OpenDyslexic' });
  await page.evaluate(() => document.fonts.ready);
  for (const screen of ['Chat', 'Talk', 'Characters', 'Agents', 'Transcribe', 'Models', 'Downloads', 'Skills', 'Speech', 'Embeddings', 'Decisions', 'Library', 'API', 'Settings']) {
    await openPage(page, screen);
    await page.waitForTimeout(150);
    expect.soft(await sideways(page), screen).toEqual([]);
    await page.screenshot({ path: `shots/look-small-${screen.toLowerCase()}.png` });
  }
});

test('small icons stand still under the mouse, and the few that move are quick', async ({ page }) => {
  /** Where each line of the icon stands, and how clear it is. */
  const look = (name: string) => page.getByRole('button', { name, exact: true }).first().locator('svg').evaluate((one) => [...one.querySelectorAll('*')].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [x, y, width, height].map((n) => n.toFixed(1)).join(' ') + getComputedStyle(e).opacity + getComputedStyle(e).strokeDashoffset; }).join());
  for (const name of ['Add', 'Make a project', 'Search chats']) {
    const button = page.getByRole('button', { name, exact: true }).first();
    if (!await button.count()) continue;
    const before = await look(name);
    await button.hover();
    for (let i = 0; i < 8; i++) { expect(await look(name), name).toBe(before); await page.waitForTimeout(40); }
  }
  // This one shows where the sidebar goes.
  const still = await look('Hide sidebar');
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).hover();
  await expect.poll(() => look('Hide sidebar'), { intervals: [15] }).not.toBe(still);
  await page.waitForTimeout(400);
  expect(await look('Hide sidebar')).toBe(still);
});
