import { type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardOf, readCard, withCard } from '../../src/lib/cards.ts';
import type { Character } from '../../src/lib/backend/types.ts';
import { expect, openPage, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
async function load(page: Page) { await pickModel(page, 'Alpha 1B'); await expect(page.locator('[popovertarget=chat-model-menu] .name')).toHaveText('Alpha 1B', { timeout: 15_000 }); await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 }); }
const labels = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, label, legend, h1, h2, dt, summary, p, span')].filter((e) => !e.closest('[data-content]') && !e.querySelector('button, label, span') && e.checkVisibility()).map((e) => e.innerText.trim().toLowerCase()).filter(Boolean));
async function once(page: Page, where: string) { const seen = await labels(page); while (seen.filter((l) => l === 'alpha 1b').length > 1) seen.splice(seen.lastIndexOf('alpha 1b'), 1); expect(seen.filter((l, i) => seen.indexOf(l) !== i), `${where} repeats`).toEqual([]); }

for (const theme of ['light', 'dark'] as const) test(`characters: make one, try it, chat with it (${theme})`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme });
  await load(page);
  await openPage(page, 'Characters');
  await expect(page.getByRole('heading', { name: 'Make your first character' })).toBeVisible();
  await page.screenshot({ path: `shots/characters-empty-${theme}.png` });
  await button(page, 'New character').click();
  await page.getByLabel('Character name').fill('Captain Ada');
  await expect(button(page, 'Save')).toBeDisabled();
  await page.getByLabel('Who they are').fill('A captain in 1880.');
  await page.getByLabel('First message').fill('Sit down before the deck does it for you.');
  await button(page, 'Change the face').click();
  await page.getByLabel('Search, for example: fox').fill('ship');
  await page.screenshot({ path: `shots/character-face-${theme}.png` });
  await page.locator('#face-menu .faces button').first().click();
  await button(page, 'Add an example').click();
  await page.getByLabel('Example 1, you').fill('Red sky?');
  await page.getByLabel('Example 1, the answer').fill('In the morning, aye.');
  // Tried before it is saved.
  await page.getByLabel('Message to try').fill('Hello');
  await page.keyboard.press('Enter');
  await expect(page.locator('aside .said').last()).toContainText('Test reply');
  await once(page, 'The page of a character');
  await page.screenshot({ path: `shots/character-${theme}.png` });
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name: 'Captain Ada' })).toBeVisible();
  await button(page, 'Start a chat').click();
  await expect(page.getByText('Sit down before the deck does it for you.')).toBeVisible();
  await page.screenshot({ path: `shots/character-start-${theme}.png` });
  await page.getByLabel('Message', { exact: true }).fill('What does a falling barometer mean?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Test reply')).toBeVisible();
  // The welcome was read before, so it does not come again above the question.
  await expect(page.locator('.answer .face')).toHaveCount(1);
  await expect(page.getByText('Sit down before the deck does it for you.')).toHaveCount(0);
  await page.screenshot({ path: `shots/character-chat-${theme}.png` });
  // It has its own page, and its chat stands in the menu with the name of the character.
  const nav = page.getByRole('navigation');
  expect(new URL(page.url()).pathname).toBe('/characters');
  await expect(nav.getByRole('button', { name: 'Playground', exact: true })).toHaveAttribute('aria-current', 'page');
  const row = nav.getByRole('button', { name: /What does a falling/ }).first();
  await expect(row.locator('.tag')).toContainText('⚓');
  await expect(row).toHaveAttribute('title', /, Captain Ada$/);
  // Once is enough: not beside the chat too.
  await expect(page.getByText('Earlier chats')).toHaveCount(0);
  // The Chat page is for chats without a character.
  await openPage(page, 'New chat');
  await expect(page.locator('.ask h1')).toBeVisible();
  await expect(page.locator('.answer')).toHaveCount(0);
  await page.mouse.move(600, 300);
  await page.screenshot({ path: `shots/character-menu-${theme}.png` });
  // From the menu it opens on the page of its character.
  await row.click();
  await expect(page.locator('main .inside > header')).toContainText('Captain Ada');
  expect(new URL(page.url()).pathname).toBe('/characters');
  // Everything is there again after a restart of the page, and a branch has the same character.
  await page.reload();
  await nav.getByRole('button', { name: /What does a falling/ }).first().click();
  await expect(page.locator('.answer .face')).toHaveCount(1);
  await button(page, 'Continue from here in a new chat').last().click();
  await expect(page.locator('main .inside > header')).toContainText('Captain Ada');
  await openPage(page, 'Characters');
  await once(page, 'The list of characters');
  await page.screenshot({ path: `shots/characters-${theme}.png` });
  await button(page, 'Edit Captain Ada').click();
  await button(page, 'Delete').click();
  await button(page, 'Delete').click();
  await expect(page.getByRole('heading', { name: 'Make your first character' })).toBeVisible();
  await page.getByRole('navigation').getByRole('button', { name: /What does a falling/ }).first().click();
  await expect(page.locator('.answer')).toHaveCount(2);
  await expect(page.locator('.answer .face')).toHaveCount(0);
});

test('character cards: opened after a look, saved again with the same words, and refused when empty', async ({ page, app }) => {
  await openPage(page, 'Characters');
  const tom = { name: 'Old Tom', who: 'Keeper of a light. <script>window.HACKED=1</script>', manner: 'Mutters.', rules: 'Never leaves the rock.', first: 'Mind the third step.', firsts: ['Is that you, {{user}}?'], examples: [{ you: 'Hi', they: 'Hm.' }], about: 'Talks to gulls', maker: 'harbour' } as Character;
  const png = await page.evaluate(async () => { const c = Object.assign(document.createElement('canvas'), { width: 400, height: 600 }); c.getContext('2d')!.fillRect(0, 0, 200, 600); const b = await new Promise<Blob>((d) => c.toBlob((x) => d(x!), 'image/png')); return [...new Uint8Array(await b.arrayBuffer())]; });
  const picker = page.locator('input[accept=".png,.json"]');
  await picker.setInputFiles({ name: 'tom.png', mimeType: 'image/png', buffer: Buffer.from(withCard(Uint8Array.from(png), cardOf(tom))) });
  const box = page.getByRole('dialog', { name: 'Add this character?' });
  await expect(box.getByText('Mind the third step.')).toBeVisible();
  await expect(box.getByText('Made by harbour, character card V2')).toBeVisible();
  await page.screenshot({ path: 'shots/character-card.png' });
  await box.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel('Character name')).toHaveValue('Old Tom');
  await expect(page.locator('.tile img')).toBeVisible();
  await button(page, 'Save as a card').click();
  await expect(page.getByText(/Saved as .*old-tom\.png/)).toBeVisible();
  expect(readCard(readFileSync(join(app, 'data', 'old-tom.png')))).toMatchObject({ name: 'Old Tom', who: tom.who, manner: 'Mutters.', rules: 'Never leaves the rock.', firsts: tom.firsts, examples: tom.examples, maker: 'harbour' });
  expect(await page.evaluate(() => (window as unknown as { HACKED?: number }).HACKED)).toBeUndefined();
  await button(page, 'All characters').click();
  await picker.setInputFiles({ name: 'cat.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await expect(page.getByRole('alert')).toContainText('There is no character in cat.png');
});

test('the menu has few pages, and the Playground has the tools on tabs that make room', async ({ page }) => {
  const nav = page.getByRole('navigation');
  const group = nav.locator('.group');
  await expect(group.getByRole('button')).toHaveText(['New chat', 'Call', 'Library', 'Tasks', 'My models', 'Find models', 'Playground']);
  // The sign of a page only moves when the mouse comes to it, briefly, and then rests.
  const picture = (name: string) => group.getByRole('button', { name, exact: true }).locator('svg').evaluate((one) => one.outerHTML);
  const rest = await picture('Find models');
  await group.getByRole('button', { name: 'Find models', exact: true }).hover();
  await expect.poll(() => picture('Find models'), { intervals: [20] }).not.toBe(rest);
  await openPage(page, 'Models');
  await page.mouse.move(600, 500);
  await expect.poll(() => picture('Find models')).toBe(rest);
  await group.getByRole('button', { name: 'Playground', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: 'Playground' });
  await expect(tabs.getByRole('tab')).toHaveText(['Characters', 'Agents', 'Tools', 'Skills', 'Transcribe', 'Text to speech', 'Images', 'Search by meaning', 'Decisions', 'API']);
  await expect(tabs.getByRole('tab', { selected: true })).toHaveText('API');
  // The open one is seen at once: another ground than its neighbours, and a line below it.
  const look = (name: string) => tabs.getByRole('tab', { name }).evaluate((one) => { const style = getComputedStyle(one); return [style.backgroundColor, style.borderBottomColor]; });
  const [open, other] = [await look('API'), await look('Agents')];
  expect(open[0]).not.toBe(other[0]);
  expect(open[1]).not.toBe(other[1]);
  await page.screenshot({ path: 'shots/playground.png' });
  // In usual windows the pin stands beside the last tab, and not over it.
  for (const width of [1440, 1280, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    const [last, pin] = [(await tabs.getByRole('tab', { name: 'API' }).boundingBox())!, (await button(page, 'Unpin the bar').boundingBox())!];
    expect(last.x + last.width, `${width} wide`).toBeLessThanOrEqual(pin.x);
  }
  await page.setViewportSize({ width: 1180, height: 740 });
  // They stay in sight from the start. Let go, they make room after a choice, and the upper edge brings them back.
  await tabs.getByRole('tab', { name: 'Transcribe' }).click();
  await page.mouse.move(600, 500);
  await page.waitForTimeout(400);
  await expect(tabs).toHaveCSS('opacity', '1');
  await button(page, 'Unpin the bar').click();
  await tabs.getByRole('tab', { name: 'Skills' }).click();
  await page.mouse.move(600, 500);
  await expect(tabs).toHaveCSS('opacity', '0');
  await page.mouse.move(600, 3);
  await expect(tabs).toHaveCSS('opacity', '1');
  // Kept in sight, they stay after a choice, also the next time.
  await button(page, 'Pin the bar').click();
  await tabs.getByRole('tab', { name: 'Transcribe' }).click();
  await page.mouse.move(600, 500);
  await page.waitForTimeout(400);
  await expect(tabs).toHaveCSS('opacity', '1');
  await page.reload();
  await group.getByRole('button', { name: 'Playground', exact: true }).click();
  await expect(tabs.getByRole('tab', { selected: true })).toHaveText('Transcribe');
  // Let go, it stays while the mouse is on it, and then makes room.
  await button(page, 'Unpin the bar').click();
  await expect(tabs).toHaveCSS('opacity', '1');
  await page.mouse.move(600, 500);
  await expect(tabs).toHaveCSS('opacity', '0');
  await button(page, 'Hide sidebar').click();
  await openPage(page, 'Skills');
  await expect(page.getByRole('heading', { name: 'Write your first skill' })).toBeVisible();
});

test('the API page is the list of all calls, and the tools stand on the tabs above it', async ({ page }) => {
  await load(page);
  await openPage(page, 'API');
  const main = page.locator('main');
  await expect(page.getByLabel('Base URL', { exact: true })).toHaveValue(/^http:\/\/127\.0\.0\.1:\d+\/v1$/);
  await expect(page.getByRole('textbox', { name: 'API key' })).toHaveAttribute('type', 'password');
  await expect(main.getByRole('tab', { name: /^Ask|^Speech|^Decide/ })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /^(Other|Code)$/ })).toHaveCount(0);
  await expect(main.locator('.call', { hasText: '/characters' })).not.toHaveCount(0);
  await page.screenshot({ path: 'shots/api-character.png' });
});
