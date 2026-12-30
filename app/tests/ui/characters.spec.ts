import { type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardOf, readCard, withCard } from '../../src/lib/cards.ts';
import type { Character } from '../../src/lib/backend/types.ts';
import { expect, openPage, openTab, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
async function load(page: Page) { await button(page, 'Load Alpha 1B').click(); await expect(page.locator('form [popovertarget=chat-model-menu] .name')).toHaveText('Alpha 1B', { timeout: 15_000 }); await expect(page.locator('.bottom .line')).toHaveCount(0, { timeout: 15_000 }); }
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
  await expect(nav.getByRole('button', { name: 'Characters', exact: true })).toHaveAttribute('aria-current', 'page');
  const row = nav.getByRole('button', { name: /What does a falling/ }).first();
  await expect(row.locator('.tag')).toContainText('⚓');
  await expect(row).toHaveAttribute('title', /, Captain Ada$/);
  // Once is enough: not beside the chat too.
  await expect(page.getByText('Earlier chats')).toHaveCount(0);
  // The Chat page is for chats without a character.
  await openPage(page, 'Chat');
  await expect(page.getByRole('heading', { name: 'What do you want to ask?' })).toBeVisible();
  await expect(page.locator('.answer')).toHaveCount(0);
  await page.mouse.move(600, 300);
  await page.screenshot({ path: `shots/character-menu-${theme}.png` });
  // From the menu it opens on the page of its character.
  await row.click();
  await expect(page.locator('main header')).toContainText('Captain Ada');
  expect(new URL(page.url()).pathname).toBe('/characters');
  // Everything is there again after a restart of the page, and a branch has the same character.
  await page.reload();
  await nav.getByRole('button', { name: /What does a falling/ }).first().click();
  await expect(page.locator('.answer .face')).toHaveCount(1);
  await button(page, 'Go on from here in a new chat').last().click();
  await expect(page.locator('main header')).toContainText('Captain Ada');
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

test('the menu keeps few pages, and any page can be pinned or taken out', async ({ page }) => {
  const nav = page.getByRole('navigation');
  const group = nav.locator('.group');
  await expect(group.getByRole('button')).toHaveText(['Chat', 'Talk', 'Characters', 'Agents', 'Models', 'More']);
  await openPage(page, 'Decisions');
  await expect(group.getByRole('button', { name: 'Decisions' })).toHaveAttribute('aria-current', 'page');
  await openPage(page, 'Chat');
  await expect(group.getByRole('button', { name: 'Decisions' })).toHaveCount(0);
  await nav.getByRole('button', { name: 'More', exact: true }).click();
  await page.screenshot({ path: 'shots/menu-more.png' });
  // Each page has its sign there too.
  expect(await page.locator('#more-pages svg path').evaluateAll((all) => all.filter((one) => !one.getAttribute('d')).length)).toBe(0);
  await button(page, 'Keep API in the menu').click();
  const place = () => page.locator('#more-pages').boundingBox();
  const at = await place();
  await button(page, 'Move Talk under More').click();
  await button(page, 'Move Models under More').click();
  // The list does not slip away under the mouse.
  expect(await place()).toEqual(at);
  await page.keyboard.press('Escape');
  await expect(group.getByRole('button')).toHaveText(['Chat', 'Characters', 'Agents', 'API', 'More']);
  await page.reload();
  await expect(group.getByRole('button')).toHaveText(['Chat', 'Characters', 'Agents', 'API', 'More']);
  await openPage(page, 'Models');
  await expect(group.getByRole('button', { name: 'Models' })).toHaveAttribute('aria-current', 'page');
  await openPage(page, 'Chat');
  await nav.getByRole('button', { name: 'More', exact: true }).click();
  await button(page, 'Keep Talk in the menu').click();
  await page.keyboard.press('Escape');
  await expect(group.getByRole('button')).toHaveText(['Chat', 'Talk', 'Characters', 'Agents', 'API', 'More']);
  await button(page, 'Hide sidebar').click();
  await openPage(page, 'Skills');
  await expect(page.getByRole('heading', { name: 'Write your first skill' })).toBeVisible();
});

test('the API page asks a character, and keeps few tabs', async ({ page }) => {
  await load(page);
  await page.evaluate(() => fetch('/app/call/saveCharacter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ id: 'x', name: 'Ada', short: '', face: '⚓', picture: '', colour: '#7c4a26', about: '', who: 'A captain.', manner: '', rules: '', first: '', firsts: [], examples: [], starters: ['Is a red sky bad?'], model: '', temperature: null, maker: '', updated: 0 }]) }));
  await openPage(page, 'API');
  await expect(page.getByRole('tab')).toHaveText(['Ask a model', 'Ask a character', 'Ask an agent', 'Speech']);
  await openTab(page, 'Decide');
  await expect(page.getByRole('tab', { name: 'Decide' })).toHaveAttribute('aria-selected', 'true');
  await openTab(page, 'Ask a character');
  await expect(page.getByRole('tab')).toHaveCount(4);
  if (!(await page.getByText('character/ada').isVisible())) await button(page, 'Code').click();
  await expect(page.getByText('character/ada')).toBeVisible();
  await page.screenshot({ path: 'shots/api-character.png' });
  await page.getByLabel('Message', { exact: true }).fill('Is a red sky bad?');
  await page.keyboard.press('Enter');
  await expect(page.locator('.facts .good')).toHaveText('200');
});
