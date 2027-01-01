import type { Page } from '@playwright/test';
import { expect, openPage, pickModel, test } from './app.ts';

/** What testers found in version 1.7.4 and what is not covered elsewhere. Each was seen by a person first. */
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const field = (page: Page) => page.getByLabel('Message');
async function ask(page: Page, text: string) { await field(page).fill(text); await page.keyboard.press('Enter'); }

test('a question that was sent does not come back, and one for another chat waits for its turn', async ({ page }) => {
  await pickModel(page, 'Alpha 1B');
  await ask(page, 'sent one');
  await expect(button(page, 'Try again')).toBeVisible();
  await openPage(page, 'Models');
  await page.getByRole('navigation').getByRole('button', { name: 'New chat', exact: true }).click();
  await expect(field(page)).toHaveValue('');
  await ask(page, 'long gamma');
  await expect(button(page, 'Stop')).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: /^sent one/ }).first().click();
  // What is typed before the other chat is there belongs to this one.
  await expect(page.getByRole('log').getByText('sent one')).toBeVisible();
  await ask(page, 'my second question');
  await expect(page.getByText('It is sent as soon as the other answer is finished.')).toBeVisible();
  await expect(page.getByRole('log').getByText('my second question')).toBeVisible({ timeout: 25_000 });
  await expect(field(page)).toHaveValue('');
});

test('a reload while a tool waits for an answer leaves no question without a line', async ({ page }) => {
  await pickModel(page, 'Alpha 1B');
  await ask(page, 'call weather {"place":"Pune"}');
  await expect(page.getByRole('group', { name: 'Allow the model to use Weather?' })).toBeVisible();
  await page.waitForTimeout(400);
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: /^call weather/ }).first().click();
  await expect(button(page, 'Try again')).toBeVisible();
  await expect(page.getByRole('log')).toContainText('Weather wasn’t used');
});

test('nothing moves the window, and what has no room in the bar is out of reach for the keyboard', async ({ page }) => {
  await openPage(page, 'Settings');
  for (const [width, height] of [[1000, 700], [680, 560]]) {
    await page.setViewportSize({ width: width!, height: height! });
    for (let i = 0; i < 24; i++) {
      await page.keyboard.press('Shift+Tab');
      const at = await page.evaluate(() => { const one = document.activeElement as HTMLElement | null; const box = one?.getBoundingClientRect(); return { top: document.scrollingElement!.scrollTop, hidden: !!one?.closest('footer') && box!.top > innerHeight - 4 }; });
      expect(at, `${width} wide, step ${i}`).toEqual({ top: 0, hidden: false });
    }
  }
});

test('tabs without room have an arrow on their side', async ({ page }) => {
  await openPage(page, 'Characters');
  await page.setViewportSize({ width: 680, height: 560 });
  await expect(button(page, 'More tools')).toBeVisible();
  await expect(button(page, 'Tools before these')).toHaveCount(0);
  await button(page, 'More tools').click();
  await expect(button(page, 'Tools before these')).toBeVisible();
  await page.getByRole('tab', { name: 'API' }).click();
  await expect(button(page, 'More tools')).toHaveCount(0);
});

test.describe('with a refusal', () => {
test.use({ refusals: true });
test('a function of your own: written or opened, read from its code, used and changed', async ({ page }) => {
  test.slow();
  await openPage(page, 'Tools');
  await button(page, 'New tool').click();
  const box = page.getByRole('dialog');
  const size = async () => { const b = await box.boundingBox(); return [Math.round(b!.width), Math.round(b!.height)]; };
  const first = await size();
  for (const kind of [/^MCP server/, /^Web request/, /^Function/]) {
    await page.getByRole('radio', { name: kind }).check();
    expect(await size()).toEqual(first);
    expect(await box.locator('.body').evaluate((e) => e.scrollHeight - e.clientHeight), String(kind)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `shots/new-tool-${String(kind).slice(3, 6)}.png` });
  }
  // Closed by mistake: what was typed is there again. Cancel throws it away.
  await box.getByLabel('Code', { exact: true }).fill('def kept(): pass');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await button(page, 'New tool').click();
  await expect(box.getByLabel('Code', { exact: true })).toHaveValue('def kept(): pass');
  await button(page, 'Cancel').click();
  await button(page, 'New tool').click();
  await expect(box.getByLabel('Code', { exact: true })).toHaveValue('');
  // The name and the values come from the code. Enter keeps the line where the last one began.
  const code = box.getByLabel('Code', { exact: true });
  await code.click();
  await page.keyboard.type('def add_tax(price: float, percent: float = 18):');
  await page.keyboard.press('Enter');
  await page.keyboard.type('  return 1');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('return 2');
  await expect(box.getByText(/^Line 3: /)).toBeVisible({ timeout: 30_000 });
  expect(await code.evaluate((e) => getComputedStyle(e).color)).toBe('rgba(0, 0, 0, 0)');
  await expect(box.locator('.colours .hljs-keyword').first()).toHaveText('def');
  // The coloured text lies exactly behind the one that is typed.
  expect(await box.locator('.sheet').evaluate((e) => { const [a, b] = [...e.children].map((c) => getComputedStyle(c)); return ['fontSize', 'fontFamily', 'lineHeight', 'paddingLeft', 'paddingTop', 'tabSize', 'letterSpacing', 'fontVariantLigatures'].filter((k) => a![k as never] !== b![k as never]); })).toEqual([]);
  await page.screenshot({ path: 'shots/new-tool-fault.png' });
  await code.fill('def add_tax(price: float, percent: float = 18):\n    ');
  await page.keyboard.press('Control+End');
  await page.keyboard.type('return round(price * (1 + percent / 100), 2)');
  await expect(box.getByText(/^Line /)).toHaveCount(0);
  await expect(code).toHaveValue('def add_tax(price: float, percent: float = 18):\n    return round(price * (1 + percent / 100), 2)');
  await expect(box.getByLabel('Name of the function')).toHaveValue('add_tax');
  await expect(box.getByLabel('Type of percent')).toHaveValue('number');
  await button(page, 'Save').click();
  await expect(box.getByRole('alert')).toContainText('Describe what it does');
  await box.getByLabel('What it does').fill('Adds a tax to a price');
  await box.getByLabel('Meaning of price').fill('The price without tax');
  expect(await box.locator('.facts').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'shots/new-tool-function.png' });
  await button(page, 'Save').click();
  await expect(box).toBeHidden();
  await expect(page.getByRole('row', { name: /^add_tax/ })).toContainText('Your function');
  const side = page.getByRole('complementary', { name: 'Details' });
  await expect(side.getByText('The price without tax')).toBeVisible();
  // A file brings its own language.
  await button(page, 'Edit').click();
  await box.locator('input[type=file]').setInputFiles({ name: 'tax.js', mimeType: 'text/javascript', buffer: Buffer.from('function add_tax(price, percent = 18) {\r\n  return price * 2;\r\n}') });
  await expect(box.getByLabel('Language')).toHaveValue('node');
  await expect(box.getByLabel('Meaning of price')).toHaveValue('The price without tax');
  await box.getByLabel('Type of price').selectOption('Number');
  await button(page, 'Save').click();
  await expect(box).toBeHidden();
  await side.getByLabel('price required').fill('21');
  await button(page, 'Test it').click();
  await expect(page.getByLabel('Result')).toHaveText('42', { timeout: 30_000 });
  await page.screenshot({ path: 'shots/tool-function.png' });
  await button(page, 'Delete').click();
  await side.locator('.end .danger').click();
  await expect(page.getByRole('row', { name: /^add_tax/ })).toHaveCount(0);
});
});

test('a tool shows what it takes and gives, with examples, also one that needs a folder', async ({ page }) => {
  await openPage(page, 'Tools');
  const side = page.locator('aside').last();
  for (const [name, field, output, tries] of [['weather', 'place required', 'Tomorrow, <date>', true], ['write_file', 'path required', 'Saved shopping.txt', false], ['current_time', 'date optional', 'days ago', true]] as const) {
    await page.locator('tr, li, button').filter({ hasText: new RegExp(`^${name}`) }).first().click();
    await expect(side.getByRole('table', { name: 'Examples' })).toContainText(output);
    await expect(side.getByText(field, { exact: true })).toBeVisible();
    await expect(button(side as never, 'Test it')).toHaveCount(tries ? 1 : 0);
    expect(await side.evaluate((e) => e.scrollWidth - e.clientWidth), name).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `shots/tool-${name}.png` });
  }
});

test('a message that waits for another chat leaves by itself, also after a look at that chat', async ({ page }) => {
  await pickModel(page, 'Alpha 1B');
  await ask(page, 'hello');
  await expect(button(page, 'Try again')).toBeVisible();
  await ask(page, 'long one');
  await expect(page.getByRole('log')).toContainText('word word');
  const menu = page.getByRole('navigation');
  await menu.getByRole('button', { name: 'New chat', exact: true }).click();
  await ask(page, 'Second of mine');
  await expect(page.getByText('It is sent as soon as the other answer is finished.')).toBeVisible();
  await menu.getByRole('button', { name: /^hello/ }).first().click();
  await expect(button(page, 'Stop')).toBeVisible();
  await button(page, 'Stop').click();
  await menu.getByRole('button', { name: 'New chat', exact: true }).click();
  await expect(page.getByRole('log')).toContainText('Second of mine');
  await expect(button(page, 'Try again')).toBeVisible();
});

test('a very long answer of a fast model does not freeze the window', async ({ page }) => {
  await pickModel(page, 'Alpha 1B');
  await ask(page, 'a torrent of words');
  await expect.poll(() => page.getByRole('log').innerText().then((t) => t.length), { timeout: 30_000 }).toBeGreaterThan(14_000);
  // How long the window stands still at most, in two seconds of it.
  const longest = await page.evaluate(() => new Promise<number>((done) => { const began = performance.now(); let [last, most] = [began, 0]; const look = (now: number) => { most = Math.max(most, now - last); last = now; if (now - began < 2000) requestAnimationFrame(look); else done(most); }; requestAnimationFrame(look); }));
  expect(longest).toBeLessThan(500);
  const began = Date.now();
  await button(page, 'Stop').click();
  await expect(button(page, 'Try again')).toBeVisible();
  expect(Date.now() - began).toBeLessThan(2500);
  // The end of what was written is there.
  const shown = await page.getByRole('log').innerText();
  expect(shown.length).toBeGreaterThan(14_000);
});

test('a new project tells which files it could not take, and a picked file can be left out again', async ({ page }) => {
  await page.getByRole('navigation').getByRole('button', { name: 'New project' }).click();
  const box = page.getByRole('dialog');
  await box.getByRole('textbox').first().fill('Bakery');
  const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  await box.locator('input[type=file]').setInputFiles([file('prices.txt', 'Bread 2'), file('wrong.txt', 'x'), file('nothing.txt', ''), { name: 'strange.xyz', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 2, 255, 0]) }]);
  await button(page, 'Leave out wrong.txt').click();
  await page.screenshot({ path: 'shots/project-files.png' });
  await box.getByRole('button', { name: 'Create' }).click();
  const told = page.locator('.toast', { hasText: 'nothing.txt is empty.' });
  await expect(told).toContainText('strange.xyz can’t be read');
  await expect(page.getByText('prices.txt')).toBeVisible();
  await expect(page.locator('main').getByText('wrong.txt')).toHaveCount(0);
});
