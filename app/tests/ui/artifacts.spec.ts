import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { readZip } from '../../src/lib/zip.ts';
import { expect, openPage, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Preview' });
const forms = (page: Page) => panel(page).locator('.menu[aria-label=Download] button');
const inside = (page: Page) => page.frameLocator('iframe');
async function load(page: Page) {
  await pickModel(page, 'Alpha 1B');
  await expect(page.locator('.ask h1')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
}
/** Shows a version by its number. */
async function version(page: Page, name: string, n: number) {
  await button(page, `Versions of ${name}`).click();
  await panel(page).getByRole('button', { name: new RegExp(`^Version ${n}\\b`) }).click();
}
/** The model makes a file with this text. */
async function make(page: Page, name: string, text: string) {
  await page.getByLabel('Message').fill(`Make file ${name} ${Buffer.from(text).toString('base64')}`);
  await page.keyboard.press('Enter');
  await expect(button(page, `Open ${name}`).last()).toBeVisible();
  await expect(button(page, 'Try again')).toBeVisible();
}
const PAGE = (words: string) => `<!doctype html>
<html lang="en"><head><title>Tides</title><style>body{font-family:sans-serif}button{font-size:18px}</style></head>
<body><h1>${words}</h1><button onclick="n.textContent=+n.textContent+1">Count</button> <b id="n">0</b></body></html>`;
const DOC = '# Packing list\n\nFor **Skye**, in May.\n\n1. Boots\n2. Map\n\n| Thing | Price |\n|---|---|\n| Boots | 90 |\n| Map | 12 |\n\nબૂટ અને નકશો';

test('a page opens beside the chat, works, and gets versions', async ({ page, app }) => {
  await load(page);
  await make(page, 'tides.html', PAGE('High at nine'));
  await expect(panel(page).getByRole('heading', { name: 'tides.html' })).toBeVisible();
  await expect(inside(page).locator('h1')).toHaveText('High at nine');
  await inside(page).getByRole('button', { name: 'Count' }).click();
  await expect(inside(page).locator('#n')).toHaveText('1');
  await expect(panel(page).getByRole('button', { name: /^Versions of/ })).toHaveCount(0);
  await page.screenshot({ path: 'shots/artifact-page.png' });

  // The same name again is the next version, and the old one stays to be seen.
  await make(page, 'tides.html', PAGE('High at ten'));
  await expect(inside(page).locator('h1')).toHaveText('High at ten');
  await expect(panel(page).getByText('2 of 2')).toBeVisible();
  await version(page, 'tides.html', 1);
  await expect(inside(page).locator('h1')).toHaveText('High at nine');
  await expect(panel(page).getByText('This is an older version.')).toBeVisible();
  await version(page, 'tides.html', 2);
  await expect(inside(page).locator('h1')).toHaveText('High at ten');
  await expect(panel(page).getByText('This is an older version.')).toHaveCount(0);

  await button(page, 'Show code').click();
  await expect(panel(page).locator('pre')).toContainText('<h1>High at ten</h1>');
  await panel(page).getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText().then((t) => t.replaceAll('\r', '')))).toBe(PAGE('High at ten'));
  await panel(page).getByRole('button', { name: 'Download', exact: true }).click();
  // A page with buttons is no document for Word, and a PDF needs the window of the app.
  await expect(forms(page)).toHaveText(['Web page (.html)']);
  await panel(page).getByRole('button', { name: 'Web page (.html)' }).click();
  await expect(panel(page).getByText(/^Saved as .*tides\.html$/)).toBeVisible();
  expect(readFileSync(join(app, 'data', 'tides.html'), 'utf8')).toContain('<head><meta charset="utf-8"><title>Tides</title>');

  await button(page, 'Close preview').click();
  await expect(panel(page)).toHaveCount(0);
  // The first card opens the version that it stands for.
  await button(page, 'Open tides.html').first().click();
  await expect(panel(page).getByText('1 of 2')).toBeVisible();
});

test.describe('pages with mistakes', () => {
test.use({ strange: true });
test('a page of a model cannot reach the app, the internet or the files', async ({ page }) => {
  // Stands for the internet, and counts who comes.
  const came: string[] = [];
  const server = createServer((request, response) => { came.push(request.url!); response.setHeader('Access-Control-Allow-Origin', '*'); response.end('x'); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const away = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await load(page);
  const bad = `<!doctype html><title>x</title><ul id="o"></ul><img src="${away}/image"><link rel="stylesheet" href="${away}/style"><script src="${away}/script"></script><iframe src="${away}/frame"></iframe><script>
const say = (name, what) => { const li = document.createElement('li'); li.textContent = name + ': ' + what; o.append(li); };
const tries = { parent: () => parent.document.title, top: () => { top.location = '${away}/top'; return 'went'; }, cookie: () => document.cookie || 'none', open: () => String(window.open('${away}/open')) };
for (const [name, work] of Object.entries(tries)) try { say(name, work()); } catch (e) { say(name, 'refused'); }
localStorage.setItem('a', '1'); say('store', localStorage.getItem('a') + localStorage.length);
Promise.allSettled([fetch('/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }), fetch('${away}/fetch')]).then((all) => { say('fetch', all.map((r) => r.status).join()); say('end', 'yes'); setTimeout(() => { location = '${away}/leave?secret=1'; }, 2500); });
</script>`;
  await make(page, 'bad.html', bad);
  await expect(inside(page).locator('li', { hasText: 'end: yes' })).toBeVisible();
  const said = await inside(page).locator('li').allTextContents();
  expect(said).toEqual(['parent: refused', 'top: refused', 'cookie: refused', 'open: null', 'store: 11', 'fetch: rejected,rejected', 'end: yes']);
  await expect(panel(page).getByText('This page wants files from the internet.')).toBeVisible();
  // It also cannot go somewhere else with what it knows. It tries after 2.5 s, so that its words can be read before on a busy PC too.
  await page.waitForTimeout(3200);
  server.close();
  expect(came).toEqual([]);
  expect(new URL(page.url()).hostname).toBe('127.0.0.1');
  // Opened by itself, its address is just as locked.
  const address = await page.locator('iframe').getAttribute('src');
  const alone = await page.request.get(new URL(address!, page.url()).href);
  expect(alone.headers()['content-security-policy']).toMatch(/^sandbox allow-scripts; default-src 'none'/);
});

test('a page that never ends does not stop the app, and a mistake is told', async ({ page }) => {
  await load(page);
  await make(page, 'wrong.html', '<!doctype html>\n<h1>Hi</h1>\n<script>nothing.here()</script>');
  await expect(panel(page).getByRole('alert')).toHaveText('The page has a mistake in line 3: Uncaught ReferenceError: nothing is not defined');
  await make(page, 'endless.html', '<!doctype html><h1>Hi</h1><script>setTimeout(() => { for (;;); }, 200)</script>');
  await page.waitForTimeout(700);
  const began = Date.now();
  await button(page, 'Close preview').click({ timeout: 5000 });
  await expect(panel(page)).toHaveCount(0);
  await page.getByLabel('Message').fill('Still here');
  await expect(page.getByLabel('Message')).toHaveValue('Still here');
  expect(Date.now() - began).toBeLessThan(4000);
});
});

for (const theme of ['Light', 'Dark'] as const) test(`a document: how it looks, as Word, as a page, and in the library (${theme})`, async ({ page, app }) => {
  await page.emulateMedia({ colorScheme: theme === 'Dark' ? 'dark' : 'light' });
  await load(page);
  await make(page, 'packing.md', DOC);
  await expect(panel(page).getByRole('heading', { name: 'Packing list' })).toBeVisible();
  await expect(panel(page).locator('td')).toHaveText(['Boots', '90', 'Map', '12']);
  await page.screenshot({ path: `shots/artifact-document-${theme.toLowerCase()}.png` });
  await panel(page).getByRole('button', { name: 'Download', exact: true }).click();
  await expect(forms(page)).toHaveText(['Markdown (.md)', 'Word (.docx)', 'Web page (.html)']);
  await page.screenshot({ path: `shots/artifact-download-${theme.toLowerCase()}.png` });
  await panel(page).getByRole('button', { name: 'Word (.docx)' }).click();
  await expect(panel(page).getByText(/packing\.docx$/)).toBeVisible();
  const files = await readZip(new Uint8Array(readFileSync(join(app, 'data', 'packing.docx'))), { files: 20, bytes: 1e7 });
  const words = new TextDecoder().decode(files.find((f) => f.path === 'word/document.xml')!.data);
  for (const part of ['Packing list', 'Skye', 'બૂટ અને નકશો', '<w:tbl>']) expect(words).toContain(part);
  await panel(page).getByRole('button', { name: 'Download', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Web page (.html)' }).click();
  await expect(panel(page).getByText(/packing\.html$/)).toBeVisible();
  // Copied with its look, for Word or a mail.
  await panel(page).getByRole('button', { name: 'Copy', exact: true }).click();
  await expect.poll(() => page.evaluate(async () => { const [one] = await navigator.clipboard.read(); return one!.types.includes('text/html') ? (await one!.getType('text/html')).text() : ''; })).toContain('Packing list</h1>');

  // In the library it stays, also without its chat.
  await openPage(page, 'Library');
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText(/Document, \d\d:\d\d/);
  await expect(page.locator('.card .thumb h1')).toHaveText('Packing list');
  await button(page, 'Open packing.md').click();
  // Its chat stands beside it, with the question, the tool and the answer.
  const talk = page.getByRole('log');
  await expect(talk).toContainText('Make file packing.md');
  await expect(talk.getByText(/^Made packing\.md, /)).toBeVisible();
  await expect(panel(page).getByRole('heading', { name: 'Packing list' })).toBeVisible();
  await page.screenshot({ path: `shots/library-open-${theme.toLowerCase()}.png` });
  // Without its chat it is still there, and the talk goes on from what the library kept.
  await button(page, 'Back to the library').click();
  await page.getByRole('navigation').locator('li').first().hover();
  await page.getByRole('navigation').getByRole('button', { name: /^Delete: / }).first().click();
  await page.getByRole('navigation').getByRole('button', { name: 'Delete', exact: true }).click();
  await openPage(page, 'Library');
  await button(page, 'Open packing.md').click();
  await expect(talk).toContainText('Make file packing.md');
  await expect(page.getByRole('navigation').locator('.title')).toHaveCount(0);
  await page.getByLabel('Message').fill('call edit_file {"name":"packing.md","old":"in May","new":"in June"}');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText('For Skye, in June.')).toBeVisible();
  await expect(panel(page).getByText('2 of 2')).toBeVisible();
  await expect(talk.getByText(/^Changed packing\.md, /)).toBeVisible();
  // The change is in the app already. Only an export saves something on the PC, and that is done from the open artifact.
  await expect(talk.getByRole('button', { name: 'Open packing.md' }).last()).toBeVisible();
  await expect(talk.locator('.answer').last().getByRole('button', { name: 'Save packing.md' })).toHaveCount(0);
  // In the order in which it happened: a thought, the tool with what it was asked, the next thought, the answer.
  const answer = talk.locator('.answer').last();
  const order = () => answer.evaluate((e) => [...e.children].filter((c) => c.textContent!.trim()).map((c) => c.querySelector('.thought') ? 'thought' : c.querySelector('dl') ? 'tool' : c.classList.contains('made') ? 'file' : c.classList.contains('body') ? 'answer' : '').filter(Boolean));
  await expect.poll(order).toEqual(['thought', 'tool', 'thought', 'answer', 'file']);
  await expect(answer.getByText('new: in June')).toBeVisible();
  await expect(answer.locator('.thought').first()).toBeHidden();
  await expect(talk.getByText('Not needed. The artifact is changed in the app.')).toBeVisible();
  // Now it is a chat again, and still one thing in the library.
  await expect(page.getByRole('navigation').locator('.title')).toHaveCount(1);
  await page.screenshot({ path: `shots/library-changed-${theme.toLowerCase()}.png` });
  await button(page, 'Back to the library').click();
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('Document, 2 versions');
});

test('changes by the person, and going back to an older version', async ({ page, app }) => {
  await load(page);
  await make(page, 'packing.md', DOC);
  await button(page, 'Edit').click();
  const box = panel(page).getByRole('textbox', { name: 'Text of packing.md' });
  await expect(box).toHaveValue(DOC);
  await expect(button(page, 'Save version')).toBeDisabled();
  await box.fill(DOC.replace('May', 'June'));
  await page.screenshot({ path: 'shots/artifact-edit.png' });
  await button(page, 'Save version').click();
  await expect(panel(page).getByText('2 of 2')).toBeVisible();
  await expect(panel(page).getByText('For Skye, in June.')).toBeVisible();
  // Cancel keeps nothing.
  await button(page, 'Edit').click();
  await box.fill('nothing');
  await panel(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(panel(page).getByText('2 of 2')).toBeVisible();
  // Whoever closes it while writing finds the text as the next version.
  await button(page, 'Edit').click();
  await box.fill(DOC.replace('May', 'July'));
  await button(page, 'Close preview').click();
  await button(page, 'Open packing.md').click();
  await button(page, 'Versions of packing.md').click();
  await expect(panel(page).locator('.menu[aria-label=Versions] .row')).toHaveText([/^Version 3By you, \d\d:\d\d$/, /^Version 2By you, /, /^Version 1By Alpha 1B, /]);
  await page.screenshot({ path: 'shots/artifact-versions.png' });
  await panel(page).getByRole('button', { name: /^Version 1\b/ }).click();
  await expect(panel(page).getByText('For Skye, in May.')).toBeVisible();
  await button(page, 'Use this version').click();
  await expect(panel(page).getByText('4 of 4')).toBeVisible();
  await expect(panel(page).getByText('For Skye, in May.')).toBeVisible();
  // Another chat is opened while one writes: the text goes to where it belongs, and not to the other one.
  await button(page, 'Edit').click();
  await box.fill(DOC.replace('May', 'August'));
  await page.getByRole('navigation').getByRole('button', { name: 'New chat', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.getByRole('navigation').locator('.title').first().click();
  await button(page, 'Open packing.md').click();
  await expect(panel(page).getByText('5 of 5')).toBeVisible();
  await expect(panel(page).getByText('For Skye, in August.')).toBeVisible();
  await version(page, 'packing.md', 4);
  await button(page, 'Use this version').click();
  await expect(panel(page).getByText('6 of 6')).toBeVisible();
  // One card in the chat, and all versions after a restart of the page and in the library.
  await expect(page.locator('.made')).toHaveCount(1);
  await page.reload();
  await page.getByRole('navigation').locator('.title').first().click();
  await button(page, 'Open packing.md').click();
  await expect(panel(page).getByText('6 of 6')).toBeVisible();
  await openPage(page, 'Library');
  await expect(page.locator('.card')).toContainText('Document, 6 versions');
  expect(readdirSync(join(app, 'library'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile())).toHaveLength(6);
  // Changed in the library, it is also changed in its chat.
  await button(page, 'Open packing.md').click();
  await button(page, 'Edit').click();
  await box.fill('# Only boots');
  await page.keyboard.press('Control+s');
  await expect(panel(page).getByRole('heading', { name: 'Only boots' })).toBeVisible();
  await expect(panel(page).getByText('7 of 7')).toBeVisible();
  await openPage(page, 'Chat');
  await button(page, 'Open packing.md').click();
  await expect(panel(page).getByText('7 of 7')).toBeVisible();
});

test('the model changes only the part that is marked', async ({ page }) => {
  await load(page);
  await make(page, 'packing.md', DOC);
  // Marked with the mouse, like any text.
  const words = panel(page).getByText('For Skye, in May.');
  const box = (await words.boundingBox())!;
  await page.mouse.move(box.x + 4, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 12, { steps: 4 });
  await page.mouse.up();
  await panel(page).locator('.spot').click();
  await expect(panel(page).locator('.marked')).toHaveText('For Skye, in May.');
  await panel(page).getByRole('textbox', { name: 'What should change in this part?' }).fill('Make this shorter');
  // The bar is the field, and has no second box inside.
  await expect(panel(page).getByRole('textbox', { name: 'What should change in this part?' })).toHaveCSS('border-top-width', '0px');
  await page.screenshot({ path: 'shots/artifact-part.png' });
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText('2 of 2')).toBeVisible();
  await expect(panel(page).getByText('Test reply with code.')).toBeVisible();
  await expect(panel(page).locator('.marked')).toHaveCount(0);
  // The rest is as it was. Two other words, a second time.
  await expect(panel(page)).toContainText('Map');
  await panel(page).getByRole('listitem').filter({ hasText: 'Map' }).evaluate((one) => { const walk = document.createTreeWalker(one, NodeFilter.SHOW_TEXT); let node = walk.nextNode()!; while (!node.textContent!.includes('Map')) node = walk.nextNode()!; const at = node.textContent!.indexOf('Map'); const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 3); getSelection()!.removeAllRanges(); getSelection()!.addRange(range); document.dispatchEvent(new PointerEvent('pointerup')); });
  await panel(page).locator('.spot').click();
  await panel(page).getByRole('textbox', { name: 'What should change in this part?' }).fill('Say compass');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText('3 of 3')).toBeVisible();
  // The wishes stand in the chat, with the part they are about.
  await expect(page.getByRole('log').getByText('About a part of packing.md')).toHaveCount(2);
  await expect(page.getByRole('log').getByText('Make this shorter')).toBeVisible();
  await expect(page.getByRole('log').getByText('I changed the part that was marked in colour. The rest is as it was.')).toHaveCount(2);
  // Stopped in the middle, nothing changes.
  await panel(page).getByRole('heading', { name: 'Packing list' }).evaluate((pre) => { const range = document.createRange(); range.selectNodeContents(pre); getSelection()!.removeAllRanges(); getSelection()!.addRange(range); document.dispatchEvent(new PointerEvent('pointerup')); });
  await panel(page).locator('.spot').click();
  await panel(page).getByRole('textbox', { name: 'What should change in this part?' }).fill('long text please');
  await page.keyboard.press('Enter');
  await expect(panel(page).getByText(/^Writing, \d+ characters$/)).toBeVisible();
  await panel(page).getByRole('button', { name: 'Stop' }).click();
  await expect(panel(page).getByRole('textbox', { name: 'What should change in this part?' })).toBeVisible();
  await expect(panel(page).getByText('3 of 3')).toBeVisible();
  await page.keyboard.press('Escape');
  // The chat is beside it, so no button leads there.
  await expect(panel(page).getByRole('button', { name: 'Ask for a change in the chat' })).toHaveCount(0);
});

test('the library: versions, search, pin, delete, and its files', async ({ page, app }) => {
  await load(page);
  await openPage(page, 'Library');
  await expect(page.getByRole('heading', { name: 'Nothing made yet' })).toBeVisible();
  await page.screenshot({ path: 'shots/library-empty.png' });
  await openPage(page, 'Chat');
  await make(page, 'tides.html', PAGE('One'));
  await make(page, 'tides.html', PAGE('Two'));
  await make(page, 'prices.csv', 'item,price\nTea,1.50\nBread,2.20');
  await make(page, 'cat.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><circle cx="40" cy="40" r="30" fill="teal"/></svg>');
  await expect(panel(page).getByRole('img', { name: 'cat.svg' })).toBeVisible();
  await openPage(page, 'Library');
  const names = page.locator('.card .name');
  await expect(names).toHaveText(['cat.svg', 'prices.csv', 'tides.html']);
  await expect(page.locator('.card').last()).toContainText('Web page, 2 versions');
  // Small pictures of what is inside. Nothing in them runs.
  await expect(page.locator('.thumb iframe')).toHaveAttribute('sandbox', '');
  await expect(page.frameLocator('.thumb iframe').locator('h1')).toHaveText('Two');
  await expect(page.locator('.thumb td')).toHaveText(['item', 'price', 'Tea', '1.50', 'Bread', '2.20']);
  await page.screenshot({ path: 'shots/library.png' });
  const files = () => readdirSync(join(app, 'library'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length;
  expect(files()).toBe(4);
  await button(page, 'Open tides.html').click();
  await expect(panel(page).frameLocator('iframe').locator('h1')).toHaveText('Two');
  await version(page, 'tides.html', 1);
  await expect(panel(page).frameLocator('iframe').locator('h1')).toHaveText('One');
  await button(page, 'Back to the library').click();
  await button(page, 'Pin prices.csv').click();
  await expect(button(page, 'Pin prices.csv')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Pinned' }).click();
  await expect(names).toHaveText(['prices.csv']);
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await page.getByLabel('Type').selectOption('Drawings');
  await expect(names).toHaveText(['cat.svg']);
  await page.getByLabel('Type').selectOption('Images');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.getByLabel('Type').selectOption('All types');
  await button(page, 'Show as a list').click();
  await expect(names).toHaveCount(3);
  await page.screenshot({ path: 'shots/library-list.png' });
  await page.setViewportSize({ width: 680, height: 560 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'shots/library-small.png' });
  await page.setViewportSize({ width: 1180, height: 740 });
  await button(page, 'Show as cards').click();
  await page.getByLabel('Search the library').fill('tides');
  await expect(names).toHaveText(['tides.html']);
  await button(page, 'Delete tides.html').click();
  await expect(page.getByText(/^Delete “[^”]+”( with its \d+ versions)?\?$/)).toBeVisible();
  await page.screenshot({ path: 'shots/library-delete.png' });
  await button(page, 'Delete').click();
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.getByLabel('Search the library').fill('');
  await expect(page.locator('.card')).toHaveCount(2);
  expect(files()).toBe(2);
});

test('a page inside an answer can be looked at too, and a small window fits', async ({ page, app }) => {
  await load(page);
  await page.setViewportSize({ width: 680, height: 560 });
  await page.getByLabel('Message').fill('show page please');
  await page.keyboard.press('Enter');
  await page.getByRole('log').getByRole('button', { name: 'Preview' }).click();
  await expect(panel(page).getByRole('heading', { name: 'Tide clock.html' })).toBeVisible();
  await expect(inside(page).locator('h1')).toHaveText('High at nine');
  const box = (await panel(page).boundingBox())!;
  const around = (await page.locator('.work').boundingBox())!;
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([Math.round(around.width), Math.round(around.height)]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'shots/artifact-small.png' });
  await button(page, 'Close preview').click();
  // A file that is made in a small window does not cover the chat by itself.
  await make(page, 'notes.md', '# Notes');
  await expect(panel(page)).toHaveCount(0);
  await button(page, 'Open notes.md').click();
  await expect(panel(page).getByRole('heading', { name: 'Notes', exact: true })).toBeVisible();
  await page.screenshot({ path: 'shots/artifact-small-document.png' });
  expect(existsSync(join(app, 'library'))).toBe(true);
});

test('a message beside something from the library loads its model, also when none is loaded', async ({ page }) => {
  await load(page);
  await make(page, 'packing.md', DOC);
  await openPage(page, 'Downloads');
  await page.locator('main').getByRole('button', { name: /^Unload/ }).click();
  await expect(page.locator('footer')).toContainText('Choose a model');
  await openPage(page, 'Library');
  await button(page, 'Open packing.md').click();
  await page.getByLabel('Message').fill('say something');
  await page.keyboard.press('Enter');
  await expect(page.getByText('It is sent as soon as the model is loaded.')).toBeVisible();
  await expect(page.getByRole('log').getByText('say something')).toBeVisible({ timeout: 25_000 });
});
