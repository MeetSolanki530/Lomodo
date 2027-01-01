import type { Page } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeZip } from '../../src/lib/zip.ts';
import { expect, openPage, openPart, pickModel, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const open = openPage;
async function load(page: Page) {
  await pickModel(page, 'Alpha 1B');
  await expect(page.locator('[popovertarget=chat-model-menu] .name')).toHaveText('Alpha 1B', { timeout: 15_000 }); await expect(page.getByRole('region', { name: /^Loading / })).toHaveCount(0, { timeout: 15_000 });
}
async function ask(page: Page, text: string) { await page.getByLabel('Message').fill(text); await page.keyboard.press('Enter'); }
const bytes = (text: string) => new TextEncoder().encode(text);
/** Labels written by us, as in screens.spec.ts. */
const labels = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll<HTMLElement>('button, label, legend, h1, h2, dt, summary, p, span')]
    .filter((e) => !e.closest('[data-content]') && !e.querySelector('button, label, span') && e.checkVisibility())
    .map((e) => e.innerText.trim().toLowerCase()).filter(Boolean));
const once = async (page: Page, where: string) => { const seen = await labels(page);
  // The model is in the bar and in the message box.
  if (seen.filter((l) => l === 'alpha 1b').length > 1) seen.splice(seen.lastIndexOf('alpha 1b'), 1); expect(seen.filter((l, i) => seen.indexOf(l) !== i), `${where} repeats`).toEqual([]); };
async function make(page: Page, name = 'short-mail', text = 'Be brief.') {
  await open(page, 'Skills');
  await button(page, 'New skill').click();
  await page.getByLabel('Short name').fill(name);
  await page.getByLabel('What it does, and when to use it').fill(`Does ${name}.`);
  await page.getByLabel(/^Instructions/).fill(text);
  await button(page, 'Save').click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) test(`skills: write one, try it in a chat, switch it off (${theme})`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme });
  await load(page);
  await open(page, 'Skills');
  await expect(page.getByRole('heading', { name: 'Write your first skill' })).toBeVisible();
  await page.screenshot({ path: `shots/skills-empty-${theme}.png` });
  await make(page);
  await once(page, 'The page of a skill');
  await page.screenshot({ path: `shots/skill-${theme}.png` });
  await button(page, 'Try it in a chat').click();
  await expect(button(page, 'Don’t use short-mail')).toBeVisible();
  await ask(page, 'Berth 27');
  await expect(page.getByText('Used short-mail')).toBeVisible();
  await expect(page.getByText('Test reply')).toBeVisible();
  // It stays for the next question, also after a restart of the page.
  await page.reload();
  await button(page, 'Berth 27').click();
  await expect(button(page, 'Don’t use short-mail')).toBeVisible();
  await page.screenshot({ path: `shots/skill-chat-${theme}.png` });
  await button(page, 'Don’t use short-mail').click();
  await ask(page, 'And now?');
  await expect(page.getByText('Test reply')).toHaveCount(2);
  await expect(page.getByText('Used short-mail')).toHaveCount(1);
  await open(page, 'Skills');
  await once(page, 'The list of skills');
  await page.screenshot({ path: `shots/skills-${theme}.png` });
  await page.getByLabel('Use short-mail').uncheck();
  await open(page, 'Chat');
  await page.getByLabel('Message').fill('/');
  await expect(page.getByRole('option')).toHaveCount(1);
});

test('skills: without the window of the app, the browser asks for a folder', async ({ page, app }) => {
  // The service of the installer always has a window, so the answer comes from here.
  await page.route('**/app/call/pickSkill', (route) => route.fulfill({ json: { result: 'browser' } }));
  await open(page, 'Skills');
  const folder = join(app, 'boat-check');
  mkdirSync(folder);
  writeFileSync(join(folder, 'SKILL.md'), '---\nname: boat-check\ndescription: Checks boats.\n---\nLook.');
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Add a folder').click();
  await (await chooser).setFiles(folder);
  await expect(page.getByRole('dialog', { name: 'Add this skill?' })).toContainText('boat-check');
});

test('skills: / searches, the keys choose, and a whole line works at once', async ({ page }) => {
  await load(page);
  await make(page, 'receipt-table');
  await open(page, 'Skills');
  await make(page, 'short-mail');
  await open(page, 'Chat');
  await page.getByLabel('Message').fill('/');
  await expect(page.getByRole('option')).toHaveCount(3);
  await page.screenshot({ path: 'shots/skill-menu.png' });
  await page.getByLabel('Message').fill('/mai');
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Enter');
  await expect(button(page, 'Don’t use short-mail')).toBeVisible();
  await expect(page.getByLabel('Message')).toHaveValue('');
  await page.getByLabel('Message').fill('/');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await ask(page, '/receipt-table bread 4.10');
  await expect(page.getByText('Used short-mail and receipt-table')).toBeVisible();
  await expect(page.locator('.bubble')).toHaveText('bread 4.10');
});

test.describe('with a broken file', () => {
test.use({ refusals: true });
test('a program of a skill runs in a chat after a question, and an error is shown', async ({ page }) => {
  await open(page, 'Skills');
  const zip = Buffer.from(writeZip([{ path: 'count-words/SKILL.md', data: bytes('---\nname: count-words\ndescription: Counts words.\n---\nRun scripts/count.js with the text as input.') },
    { path: 'count-words/scripts/count.js', data: bytes("const t = require('fs').readFileSync(0, 'utf8').trim(); if (!t) { console.error('There is no text to count.'); process.exit(2); } console.log(t.split(/\\s+/).length + ' words');") }]));
  await page.locator('input[accept*=".zip"]').setInputFiles({ name: 'count-words.zip', mimeType: 'application/zip', buffer: zip });
  const box = page.getByRole('dialog', { name: 'Add this skill?' });
  await expect(box.getByText('Lomodo asks you each time', { exact: false })).toBeVisible();
  await page.screenshot({ path: 'shots/skill-program-add.png' });
  await button(page, 'Add and switch on').click();
  await open(page, 'Chat');
  await load(page);
  await ask(page, 'Use the count-words skill: call run_skill_program {"program":"count-words/scripts/count.js","input":"one two three"}');
  const asks = page.getByRole('group', { name: 'Allow the model to use a program of the skill?' });
  await expect(asks).toContainText('count-words/scripts/count.js');
  // It asks each time, so nothing here allows it for good.
  await expect(asks.getByRole('button')).toHaveText(['Allow', 'Don’t allow']);
  await page.screenshot({ path: 'shots/skill-program-ask.png' });
  await asks.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(page.locator('.answer').last()).toContainText('I got 3 words', { timeout: 30_000 });
  await ask(page, 'call run_skill_program {"program":"count-words/scripts/count.js"}');
  await asks.getByRole('button', { name: 'Allow', exact: true }).click();
  const answer = page.locator('.answer').last();
  await answer.getByText('A program of the skill didn’t work').click({ timeout: 30_000 });
  await expect(answer).toContainText('There is no text to count.');
  await page.screenshot({ path: 'shots/skill-program-error.png' });
});
test('skills: one from a file is looked at first, and its program is named', async ({ page }) => {
  await open(page, 'Skills');
  const zip = Buffer.from(writeZip([{ path: 'csv-check/SKILL.md', data: bytes('---\nname: csv-check\ndescription: Finds gaps in tables.\nlicense: MIT\ncompatibility: Python 3\n---\n# Check\n\nRun scripts/check.py.') }, { path: 'csv-check/scripts/check.py', data: bytes('print(1)') }]));
  await page.locator('input[accept*=".zip"]').setInputFiles({ name: 'csv-check.zip', mimeType: 'application/zip', buffer: zip });
  const box = page.getByRole('dialog', { name: 'Add this skill?' });
  await expect(box.getByText('This skill brings a program')).toBeVisible();
  await expect(box.getByText('scripts/check.py', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'shots/skill-add.png' });
  await button(page, 'Add, but leave off').click();
  await expect(page.getByLabel('Use csv-check')).not.toBeChecked();
  await page.locator('input[accept*=".zip"]').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('no zip') });
  await expect(page.getByRole('alert')).toContainText('no ZIP file');
});
});

for (const theme of ['light', 'dark'] as const) test(`projects: chats, files and instructions belong together (${theme})`, async ({ page }) => {
  await page.emulateMedia({ colorScheme: theme });
  await load(page);
  await ask(page, 'An old chat');
  await expect(page.getByText('Test reply')).toBeVisible();
  await button(page, 'New project').click();
  await page.getByLabel('Project name').fill('Boat');
  await page.getByLabel('Instructions, for every chat in it').fill('Use litres.');
  await page.screenshot({ path: `shots/project-new-${theme}.png` });
  await page.locator('dialog input[type=file]').setInputFiles({ name: 'oil.txt', mimeType: 'text/plain', buffer: Buffer.from('15W-40, 2.8 litres') });
  await button(page, 'Create').click();
  await expect(page.getByRole('heading', { name: 'Boat' })).toBeVisible();
  await expect(page.getByLabel('Read oil.txt')).toBeChecked();
  await once(page, 'The page of a project');
  // From the side panel into the project.
  await button(page, 'Move: An old chat').click();
  await page.locator('.menu:popover-open').getByRole('button', { name: 'Boat' }).click();
  await expect(page.locator('main').getByRole('button', { name: /An old chat/ })).toBeVisible();
  await page.screenshot({ path: `shots/project-${theme}.png` });
  await ask(page, 'Which oil?');
  await expect(page.getByText('Read the file of the project')).toBeVisible();
  await expect(page.getByText('Test reply')).toBeVisible();
  await button(page, 'Instructions and files').click();
  await page.screenshot({ path: `shots/project-chat-${theme}.png` });
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: 'Boat', exact: true }).click();
  await expect(page.getByText('Use litres.')).toBeVisible();
  await expect(page.locator('main li').filter({ hasText: 'Which oil?' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Boat' })).toBeVisible();
  // Folded, the side panel still has a way to the projects.
  await button(page, 'Hide sidebar').click();
  await button(page, 'Projects').click();
  await expect(button(page, 'Hide sidebar')).toBeVisible();
  await button(page, 'Delete project').click();
  await page.screenshot({ path: `shots/project-delete-${theme}.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Which oil?', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('button', { name: 'Boat', exact: true })).toHaveCount(0);
});

test('tools: @ finds one, a no is a no, and a project gives its own', async ({ page }) => {
  await load(page);
  const box = page.getByLabel('Message');
  const list = page.getByRole('listbox', { name: 'Your tools' });
  await box.fill('@');
  await expect(list.getByRole('option')).toHaveCount(7);
  await page.screenshot({ path: 'shots/tools-at.png' });
  // In the middle of a sentence too. An address of a mail or a lonely sign opens nothing.
  await box.fill('write to me@example');
  await expect(list).toBeHidden();
  await box.fill('Work this out @calc');
  await expect(list.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('Work this out');
  await expect(button(page, 'Stop using Calculator')).toBeVisible();
  await box.fill('call calculate {"sum":"12*7"}');
  await page.keyboard.press('Enter');
  const answer = page.locator('.answer').last();
  await expect(answer).toContainText('I got 84');
  await answer.getByText(/^Used Calculator/).click();
  await expect(answer.getByText('What came back')).toBeVisible();
  // What uses the internet asks first.
  await ask(page, 'What is the weather? call weather {"place":"Pune, India"}');
  const asks = page.getByRole('group', { name: 'Allow the model to use Weather?' });
  await expect(asks).toContainText('Pune, India');
  await page.screenshot({ path: 'shots/tools-ask.png' });
  await asks.getByRole('button', { name: 'Don’t allow' }).click();
  await expect(page.locator('.answer').last()).toContainText('Weather wasn’t allowed');
  await expect(page.locator('.answer').last()).toContainText('Refused');
  await once(page, 'A chat with tools');
  // Kept with the chat.
  await page.reload();
  await page.getByRole('button', { name: /^Work this out|call calculate/ }).first().click();
  await expect(button(page, 'Stop using Calculator')).toBeVisible();
  // In a project
  await button(page, 'New project').click();
  await page.getByLabel('Project name').fill('Sums');
  await button(page, 'Create').click();
  await button(page, 'Add a tool').click();
  await page.locator('.menu:popover-open').getByRole('button', { name: /^Calculator/ }).click();
  await expect(button(page, 'Stop using Calculator')).toBeVisible();
  await once(page, 'A project with a tool');
  await ask(page, 'call calculate {"sum":"2+2"}');
  await expect(page.locator('.answer').last()).toContainText('I got 4');
  // Switched off for the model, but still there to pick.
  await openPart(page, 'Tools in chats');
  await page.getByLabel('The model may use Calculator').uncheck();
  await once(page, 'The tools of all chats');
  await page.screenshot({ path: 'shots/tools-settings.png' });
});

test('text files: added, checked for size and kind, and kept with the question', async ({ page }) => {
  await load(page);
  const add = async (name: string, text: string) => { await button(page, 'Add').click(); const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Text file/ }).click()]); await chooser.setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) }); };
  await add('notes.md', '# Boat\n\nBerth 27');
  await expect(button(page, 'Remove notes.md')).toBeVisible();
  await page.screenshot({ path: 'shots/text-file.png' });
  await add('huge.txt', 'word '.repeat(20_000));
  await expect(page.getByRole('status').filter({ hasText: 'huge.txt has about' })).toBeVisible();
  await add('empty.txt', '');
  await expect(page.getByText('empty.txt is empty.')).toBeVisible();
  await add('binary.txt', 'a\u0000b');
  await expect(page.getByText(/binary\.txt couldn’t be read/)).toBeVisible();
  await expect(button(page, 'Remove huge.txt')).toHaveCount(0);
  await ask(page, 'What is this?');
  await expect(page.getByText('Test reply')).toBeVisible();
  await page.locator('.question summary').click();
  await expect(page.locator('.question pre')).toContainText('Berth 27');
  await page.reload();
  await button(page, 'What is this?').click();
  await expect(page.locator('.question summary')).toHaveText('notes.md');
});

test('a question does not leave before its file is read, and nothing is added twice', async ({ page }) => {
  await load(page);
  await page.evaluate(() => {
    const slow = new File(['Berth 27'], 'slow.txt', { type: 'text/plain' });
    slow.arrayBuffer = async () => { await new Promise((r) => setTimeout(r, 1500)); return new TextEncoder().encode('Berth 27').buffer; };
    const all = [slow, new File(['Berth 28'], 'quick.md')];
    document.querySelector('form:has(textarea)')!.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { files: all } }));
  });
  await expect(page.getByText('Reading slow.txt')).toBeVisible();
  await ask(page, 'Where?');
  await expect(page.locator('.bubble')).toHaveCount(0);
  await expect(button(page, 'Remove quick.md')).toBeVisible();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Where?');
  await page.keyboard.press('Enter');
  await expect(page.locator('.question summary')).toHaveText(['slow.txt', 'quick.md']);
});

test('a project with too many files says so, and unticking helps', async ({ page }) => {
  await load(page);
  await button(page, 'New project').click();
  await page.getByLabel('Project name').fill('Big');
  await page.locator('dialog input[type=file]').setInputFiles([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('word '.repeat(2400)) }, { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('other '.repeat(1500)) }]);
  await button(page, 'Create').click();
  await expect(page.getByRole('alert')).toContainText('too much for the model');
  await page.getByLabel('Read a.txt').uncheck();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Read a.txt')).not.toBeChecked();
  // What is left for the files of a question counts too.
  await page.locator('form').getByRole('button', { name: 'Add', exact: true }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Text file/ }).click()]);
  await chooser.setFiles({ name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('third '.repeat(1500)) });
  await expect(page.getByText(/c\.txt has about .* are left for files/)).toBeVisible();
});

test('files that the model makes: shown, opened, and saved under a safe name', async ({ page, app }) => {
  await load(page);
  await ask(page, 'Make a file: call create_file {"name":"../../list.csv","text":"item,price"}');
  await expect(button(page, 'Open list.csv')).toBeVisible();
  // The tool stays to be seen: what the model sent, and what the app did.
  await page.getByText(/^Made list\.csv, (under 1|\d+) s$/).click();
  // The tool, its permission and what came of it. The raw words only when somebody asks for them.
  await expect(page.locator('.answer dd')).toHaveText(['File', 'Not needed. It stays in the app until you export it.', 'The app made list.csv from it, with 1 line.']);
  await expect(page.locator('.raw + pre')).toContainText('text: item,price');
  await page.screenshot({ path: 'shots/tool-step.png' });
  // The thoughts about it are folded up, until somebody opens them.
  await expect(page.locator('.answer details:has(.thought)')).toHaveCount(2);
  await expect(page.locator('.answer details[open]:has(.thought)')).toHaveCount(0);
  // It opens beside the chat by itself, as a table.
  await expect(page.getByRole('complementary', { name: 'Preview' }).locator('th')).toHaveText(['item', 'price']);
  await button(page, 'Save list.csv').click();
  await expect(page.getByText(/Saved as .*data\\list\.csv/)).toBeVisible();
  expect(readFileSync(join(app, 'data', 'list.csv'), 'utf8')).toBe('item,price');
  await page.screenshot({ path: 'shots/made-file.png' });
});

test('ratings: up, down with a reason, saved for training, and taken back', async ({ page }) => {
  await load(page);
  await ask(page, 'Write a mail about the boiler');
  await button(page, 'Good answer').click();
  await expect(button(page, 'Remove rating')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Remove rating').click();
  await button(page, 'Not good').click();
  await button(page, 'Cancel').click();
  // From one thumb straight to the other, and nothing of the first stays.
  await button(page, 'Good answer').click();
  await button(page, 'Not good').click();
  await page.getByText('Too long', { exact: true }).click();
  await expect(page.getByLabel('Use for all answers')).toBeChecked();
  await page.getByLabel('What should be different').fill('Use kilograms.');
  await page.screenshot({ path: 'shots/rating.png' });
  await page.locator('.menu:popover-open').getByRole('button', { name: 'Save' }).click();
  await expect(button(page, 'Remove rating')).toBeVisible();
  await page.reload();
  await button(page, 'Write a mail about the boiler').click();
  await expect(button(page, 'Remove rating')).toBeVisible();
  await openPart(page, 'Learning from ratings');
  // No numbers and no list, only the switch and the file.
  await expect(page.getByText(/\d+ ratings?/)).toHaveCount(0);
  await button(page, 'Save file').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'shots/ratings.png' });
  await button(page, 'Save file').click();
  const said = await page.getByText(/^Saved as .*lomodo-ratings.*\.jsonl$/).innerText();
  const file = said.replace('Saved as ', '');
  expect(JSON.parse(readFileSync(file, 'utf8').trim())).toMatchObject({ prompt: [{ content: 'Write a mail about the boiler' }], label: false, reasons: ['long'], note: 'Use kilograms.' });
  // Taken back where it was given. Then there is nothing to save.
  await button(page, 'Write a mail about the boiler').click();
  await button(page, 'Remove rating').click();
  await openPart(page, 'Learning from ratings');
  await expect(page.getByLabel('Follow my ratings')).toBeVisible();
  await expect(button(page, 'Save file')).toHaveCount(0);
});

test('agents use skills', async ({ page }) => {
  await load(page);
  await make(page);
  await open(page, 'Agents');
  await button(page, 'New agent').click();
  await button(page, /^Add a tool to|^Add$/).first().click();
  await page.locator('aside').getByRole('button', { name: /^Skills/ }).click();
  await page.locator('aside').getByRole('button', { name: /^short-mail/ }).click();
  await expect(page.locator('[data-part="short-mail"]')).toContainText('Always used');
  await page.screenshot({ path: 'shots/agent-skill.png' });
});
