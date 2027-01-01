import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TaskBook } from '../../bridge/tasks/book.ts';
import { dayOf, timeOf } from '../../src/lib/tasks.ts';
import type { Task, TaskRun } from '../../src/lib/backend/types.ts';
import { expect, openPage, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.locator('main').getByRole('button', { name, exact: typeof name === 'string' });
/** A task has the whole page. */
const panel = (page: Page) => page.locator('main .task');
const HOUR = 3_600_000;
const plan = (app: string, more: Partial<Task>, runs: Partial<TaskRun>[] = []) => {
  const book = new TaskBook(join(app, 'data', 'app.db'));
  const task: Task = { id: 't1', name: 'Harbour news', prompt: 'Summarise the news of the harbour', model: 'Alpha 1B/model-Q4_K_M.gguf', tools: [], skills: [], makes: 'document', thinks: false, time: { date: dayOf(Date.now() - 9 * 24 * HOUR), time: '23:58', repeat: 'daily' }, late: 'run', on: true, created: 1, updated: 1, ...more };
  book.save(task, Date.now());
  for (const [i, run] of runs.entries()) book.saveRun({ id: `r${i}${task.id}`, task: task.id, name: task.name, due: Date.now(), began: null, ended: null, state: 'done', tries: 1, model: 'Alpha 1B', runs: [], notes: [], tokensIn: 0, tokensOut: 0, output: '', ...run });
  book.close();
};

test('a task is written, checked, run, and its document is in the library', async ({ page, app }) => {
  await openPage(page, 'Tasks');
  // The calendar is there from the start. What a task is stands on a date that has none.
  await expect(page.getByText('Mon', { exact: true })).toBeVisible();
  await button(page, 'Today').click();
  await expect(page.getByText('A task gives a model work at a time you choose')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/tasks-empty.png' });
  // A sample fills in the popup, and nothing is saved by it.
  await button(page, 'Try Weekend plan').click();
  const sample = page.getByRole('dialog', { name: 'New task' });
  await expect(sample.getByLabel('Name', { exact: true })).toHaveValue('Weekend plan');
  await expect(sample.getByRole('button', { name: 'Tools: Weather' })).toBeVisible();
  await sample.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(sample.getByRole('button', { name: 'Friday' })).toHaveAttribute('aria-pressed', 'true');
  await sample.getByRole('button', { name: 'Close' }).click();
  await expect(button(page, 'Try Weekend plan')).toBeVisible();
  await button(page, 'Back').click();
  // Closed by mistake, a new task is there again. Cancel throws it away.
  const form = page.getByRole('dialog', { name: 'New task' });
  await button(page, 'New task').click();
  await form.getByLabel('Name', { exact: true }).fill('By mistake');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await button(page, 'New task').click();
  await expect(form.getByLabel('Name', { exact: true })).toHaveValue('By mistake');
  await form.getByRole('button', { name: 'Cancel' }).click();
  await button(page, 'New task').click();
  await expect(form.getByLabel('Name', { exact: true })).toHaveValue('');
  const sheet = page.getByRole('dialog', { name: 'New task' });
  /** The popup keeps its size and place whatever is chosen, and nothing in it is scrolled. */
  const size = async () => ({ ...(await sheet.boundingBox()), over: await sheet.locator('.body').evaluate((b) => b.scrollHeight > b.clientHeight + 1) });
  const same = { ...(await size()), over: false };
  const shot = async (name: string) => { await page.waitForTimeout(420); expect(await size(), name).toEqual(same); await page.screenshot({ path: `shots/tasks-${name}.png` }); };
  await shot('new');
  await expect(sheet.getByLabel('Name', { exact: true })).toBeFocused();
  const next = sheet.getByRole('button', { name: 'Next', exact: true });
  const words = sheet.getByLabel('Instructions', { exact: true });
  await expect(next).toBeDisabled();
  await sheet.getByLabel('Name', { exact: true }).fill('Evening report');
  await expect(sheet.getByText('Write what the model should do.')).toBeVisible();
  // One field for everything, with room to write, and nothing else about what the task is.
  await expect(sheet.locator('textarea')).toHaveCount(1);
  await expect(sheet.getByRole('radio')).toHaveCount(0);
  expect((await words.boundingBox())!.height).toBeGreaterThan(180);
  await words.fill('Write a short report');
  await expect(sheet.getByLabel('Model', { exact: true })).toContainText('Alpha 1B');
  await expect(sheet.getByText(/^Needs about [\d.]+ GB of /)).toBeVisible();
  await sheet.getByLabel('Context', { exact: true }).selectOption('4096');
  // The max tokens follow the context until somebody changes them, and can't be more than the context allows.
  const max = sheet.getByLabel('Max tokens');
  await expect(max).toHaveValue('1024');
  await sheet.getByLabel('Context', { exact: true }).selectOption('');
  await expect(max).toHaveValue('2048');
  await max.fill('5000');
  await expect(sheet.getByText('Max tokens can go from 128 to 4,096 with this context')).toBeVisible();
  await expect(next).toBeDisabled();
  await max.fill('600');
  await expect(next).toBeEnabled();
  // A tool is put into the text where one writes, and taken out of it again.
  await sheet.getByRole('button', { name: /^Tools/ }).click();
  await sheet.getByRole('checkbox', { name: /^Weather/ }).check();
  await expect(words).toHaveValue('Write a short report @weather');
  const [under, over] = [await sheet.getByRole('button', { name: /^Tools/ }).boundingBox(), await page.locator('#task-tools-list').boundingBox()];
  expect(over!.y).toBeGreaterThanOrEqual(under!.y + under!.height);
  expect(over!.y + over!.height).toBeLessThanOrEqual(740);
  await page.screenshot({ path: 'shots/tasks-tools.png' });
  await sheet.getByRole('checkbox', { name: /^Weather/ }).uncheck();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  await expect(words).toHaveValue('Write a short report');
  await words.fill('Write with @weather and @nothing');
  await expect(sheet.getByRole('button', { name: 'Tools: Weather' })).toBeVisible();
  await expect(sheet.getByText('There is no tool @nothing. Pick one from the list.')).toBeVisible();
  await words.fill('Sum up https://a.example/rss');
  await expect(sheet.getByText(/^The model can’t open an address by itself/)).toBeVisible();
  // An @ at the beginning of a word opens the list.
  await words.fill('');
  await words.pressSequentially('Look with @');
  await expect(page.locator('#task-tools-list')).toBeVisible();
  await sheet.getByRole('checkbox', { name: /^Weather/ }).check();
  await expect(words).toHaveValue('Look with @weather');
  await page.keyboard.press('Escape');
  await words.fill('Write a short report');
  // The model changes the text as one asks. Its name stands in the field, and the old text comes back.
  await sheet.getByRole('button', { name: 'Edit with AI' }).click();
  await expect(sheet.locator('.wish')).toContainText('Alpha 1B');
  await shot('ask');
  await sheet.getByRole('textbox', { name: 'Edit with AI' }).fill('shorter');
  await page.keyboard.press('Enter');
  await expect(words).toHaveValue('Chat completions reply', { timeout: 25_000 });
  await sheet.getByRole('button', { name: 'Undo' }).click();
  await expect(words).toHaveValue('Write a short report');
  // The second screen has the same size and place.
  await next.click();
  await shot('when');
  await sheet.getByLabel('Repeat').selectOption('daily');
  await expect(sheet.getByText(/^Next: \d+ \w+ \d{4}, .* at \d\d:\d\d$/)).toBeVisible();
  // The choice stays in sight after it was made, and can be taken back.
  const starts = sheet.getByRole('checkbox', { name: /^Start with Windows/ });
  await starts.check();
  await expect(starts).toBeChecked();
  await starts.uncheck();
  for (const day of ['Monday', 'Sunday']) await expect(sheet.getByRole('button', { name: day })).toHaveAttribute('aria-pressed', 'true');
  // A day taken out makes it a task of chosen days.
  await sheet.getByRole('button', { name: 'Monday' }).click();
  await expect(sheet.getByLabel('Repeat')).toHaveValue('weekly');
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(words).toHaveValue('Write a short report');
  await next.click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(panel(page).getByText(/^Every week \(.*Sunday.*\), \d\d:\d\d$/)).toBeVisible();
  await expect(panel(page).getByText(/^Next: /)).toBeVisible();
  await expect(page.locator('main .month')).toBeHidden();
  await expect(page.locator('main aside')).toHaveCount(0);
  await page.screenshot({ path: 'shots/tasks-task.png' });
  await button(page, 'Run now').click();
  await expect(page.locator('main').getByText('Done', { exact: true })).toBeVisible({ timeout: 25_000 });
  // Everything stands there in the order in which it happened.
  await expect(page.locator('main').locator('.kind')).toHaveText(['Loaded', 'Model', 'Made the document']);
  await page.locator('main').locator('summary').nth(1).click();
  await expect(page.locator('main').getByText('You do a planned task by yourself')).toBeVisible();
  await page.screenshot({ path: 'shots/tasks-run.png' });
  // Times, pencils and buttons stand in columns, whether a row has an arrow or not.
  const edges = (what: string) => page.locator('main .run').locator(what).evaluateAll((all) => [...new Set(all.map((e) => Math.round(e.getBoundingClientRect().right)))]);
  for (const what of ['summary > .muted', '.made button:nth-of-type(1)', '.made button:nth-of-type(2)']) expect(await edges(what), what).toHaveLength(1);
  // The line in the middle is dragged, and a double click brings the usual widths back.
  const left = async () => Math.round((await page.locator('main .run').boundingBox())!.width);
  const line = page.locator('main .both > .border-handle');
  const [was, at] = [await left(), (await line.boundingBox())!];
  await page.mouse.move(at.x, 300);
  await page.mouse.down();
  await page.mouse.move(at.x + 150, 300, { steps: 5 });
  await page.mouse.up();
  expect(Math.abs((await left()) - was - 150)).toBeLessThan(14);
  const there = (await line.boundingBox())!;
  await page.mouse.dblclick(there.x, 300);
  expect(Math.abs((await left()) - was)).toBeLessThan(3);
  // The files of the run: both can get another name, and the log is saved.
  await button(page, /^Rename Evening report .* log\.md$/).click();
  await page.keyboard.type('What happened');
  await page.keyboard.press('Enter');
  // It is a file already, and opens here. The library has only the document.
  await expect(button(page, 'Rename What happened.md')).toBeVisible();
  await page.locator('main .made').last().getByRole('button', { name: 'Open' }).click();
  await expect(page.getByRole('region', { name: 'Log' })).toContainText('Evening report');
  await page.screenshot({ path: 'shots/tasks-log.png' });
  await page.locator('main .made').last().getByRole('button', { name: 'Close' }).click();
  expect(readFileSync(join(app, 'logs', 'tasks', 'What happened.md'), 'utf8')).toMatch(/^# Evening report,[\s\S]*## 2\. Model[\s\S]*nobody is there to answer[\s\S]*## 3\. Made the document/);
  // The whole page belongs to the run: no calendar beside it, and the document at the right.
  await expect(page.locator('main .month')).toBeHidden();
  await expect(page.getByRole('region', { name: 'Result' })).toContainText('Test reply');
  await button(page, 'Open the document').click();
  await expect(page.locator('main aside').getByRole('heading', { name: /^Evening report \d{4}-\d\d-\d\d\.md$/ })).toBeVisible();
  // Beside it stands where it comes from, and all steps are one click away.
  await expect(page.getByText('From the task Evening report')).toBeVisible();
  await button(page, 'Show all steps').click();
  await expect(page.locator('main .run')).toBeVisible();
  // The run is open again. The menu leads back to the calendar.
  await openPage(page, 'Tasks');
  await button(page, 'All tasks').click();
  await button(page, /^Evening report/).last().click();
  await button(page, 'Pause').click();
  await expect(panel(page).getByText('Paused')).toBeVisible();
  await button(page, 'Delete').click();
  await panel(page).getByRole('button', { name: 'Delete' }).last().click();
  await expect(panel(page)).toHaveCount(0);
});

test('the calendar: month, day, what is planned and what waits for an answer', async ({ page, app }) => {
  const now = Date.now();
  plan(app, {}, [{ due: now - 26 * HOUR, state: 'failed', why: 'The model of this task is no longer on this PC.' }, { due: now - 60_000, state: 'asks', why: 'The PC was off or asleep at 08:00.' }]);
  for (let i = 2; i < 8; i++) plan(app, { id: `t${i}`, name: `Task number ${i}`, time: { date: dayOf(now), time: `23:5${i}`, repeat: 'weekdays' } });
  await page.reload();
  await openPage(page, 'Tasks');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
  await expect(page.locator('.day[aria-current=date]')).toBeVisible();
  await expect(page.getByText('The PC was off or asleep at 08:00.').first()).toBeVisible();
  // Everything fits at every size, and no bar is drawn.
  for (const [width, height] of [[1280, 800], [1000, 700], [680, 560], [1920, 1000]]) {
    await page.setViewportSize({ width: width!, height: height! });
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => { const box = document.querySelector('main .weeks')!.getBoundingClientRect(); return [...document.querySelectorAll('main .line')].filter((l) => { const r = l.getBoundingClientRect(), day = l.closest('.day')!.getBoundingClientRect(); return r.bottom > day.bottom + 1 || day.bottom > box.bottom + 2; }).length; }), `${width}`).toBe(0);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: 'shots/tasks-month.png' });
  await button(page, 'Next month').click();
  await button(page, 'Today').click();
  await expect(page.locator('main ol time').last()).toHaveText('23:58');
  const times = await page.locator('main ol time').allTextContents();
  expect(times).toEqual([...times].sort());
  await page.screenshot({ path: 'shots/tasks-day.png' });
  await page.locator('.asks').getByRole('button', { name: 'Leave it out' }).click();
  await expect(page.locator('.asks')).toHaveCount(0);
  // A day has each task once, with Edit, which comes back to the same day.
  await expect(page.locator('main ol .entry', { hasText: 'Harbour news' })).toHaveCount(1);
  await button(page, 'Edit: Harbour news').click();
  await expect(page.getByRole('dialog', { name: 'Edit' }).getByLabel('Name', { exact: true })).toHaveValue('Harbour news');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Edit: Harbour news')).toBeVisible();
  await button(page, 'Day before').click();
  await page.locator('main ol .entry').first().click();
  await expect(panel(page).getByRole('heading', { name: 'Harbour news' })).toBeVisible();
  await panel(page).locator('.past').last().click();
  await expect(page.locator('main .run').getByText('The model of this task is no longer on this PC.')).toBeVisible();
  // Back to the task, then to the day from which it was opened, and never to a panel beside it.
  await button(page, 'Back').click();
  await expect(panel(page)).toBeVisible();
  await button(page, 'Back').click();
  await expect(page.locator('main ol .entry').first()).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('main .month')).toHaveCount(0);
  // The date stands in the middle, between its arrows.
  const middle = await page.evaluate(() => { const [head, title] = ['main header', 'main header h1'].map((s) => document.querySelector(s)!.getBoundingClientRect()); return Math.abs(head!.left + head!.width / 2 - (title!.left + title!.width / 2)); });
  expect(middle).toBeLessThan(12);
  await button(page, 'Back').first().click();
  await expect(page.locator('main .month')).toBeVisible();
  // A run that was opened from its task leads back to the task.
  await button(page, 'All tasks').click();
  await button(page, /^Harbour news/).last().click();
  await expect(panel(page).getByRole('heading', { name: 'Harbour news' })).toBeVisible();
  await panel(page).locator('.past').last().click();
  await expect(page.locator('main .run')).toBeVisible();
  await button(page, 'Back').click();
  await expect(panel(page)).toBeVisible();
  for (const [width, height] of [[1000, 700], [680, 560]]) { await page.setViewportSize({ width: width!, height: height! }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: `shots/tasks-task-${width}.png` }); }
  await button(page, 'Back').click();
  await expect(page.locator('main .month')).toBeVisible();
});

test('a date and a time are picked in the look of the app, or typed', async ({ page }) => {
  await openPage(page, 'Tasks');
  await button(page, 'New task').click();
  const sheet = page.getByRole('dialog', { name: 'New task' });
  await sheet.getByLabel('Name', { exact: true }).fill('Early');
  await sheet.getByLabel('Instructions', { exact: true }).fill('Say hello');
  await sheet.getByRole('button', { name: 'Next', exact: true }).click();
  const [date, time] = [sheet.getByLabel('Date', { exact: true }), sheet.getByLabel('Time', { exact: true })];
  await date.fill('2027-03-15');
  await time.fill('21:53');
  const pick = (name: string) => sheet.getByRole('group', { name });
  for (const [width, height] of [[1280, 800], [1000, 700], [680, 560]]) {
    await page.setViewportSize({ width: width!, height: height! });
    for (const name of ['Pick a date', 'Pick a time']) {
      await sheet.getByRole('button', { name }).click();
      const at = (await pick(name).boundingBox())!;
      expect(at.y >= 0 && at.x >= 0 && at.y + at.height <= height! && at.x + at.width <= width!, `${name} at ${width}`).toBe(true);
      expect(await pick(name).evaluate((e) => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth), `${name} at ${width} fits`).toBe(true);
      await page.screenshot({ path: `shots/tasks-${name.slice(7)}-${width}.png` });
      // Esc closes only the list.
      await page.keyboard.press('Escape');
      await expect(pick(name)).toBeHidden();
      await expect(sheet).toBeVisible();
    }
  }
  await sheet.getByRole('button', { name: 'Pick a time' }).click();
  await expect(pick('Hour').getByRole('button', { name: '21' })).toHaveAttribute('aria-pressed', 'true');
  await pick('Hour').getByRole('button', { name: '07' }).click();
  await expect(time).toHaveValue('07:53');
  await pick('Minute').getByRole('button', { name: '30' }).click();
  await expect(time).toHaveValue('07:30');
  await expect(pick('Pick a time')).toBeHidden();
  await sheet.getByRole('button', { name: 'Pick a date' }).click();
  await expect(pick('Pick a date').getByText('March 2027')).toBeVisible();
  await pick('Pick a date').getByRole('button', { name: 'Next month' }).click();
  await pick('Pick a date').getByRole('button', { name: 'Thursday 1 April' }).press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(date).toHaveValue('2027-04-02');
  await expect(pick('Pick a date')).toBeHidden();
});

test('a task runs by the clock while nobody does anything', async ({ page }) => {
  test.slow();
  await openPage(page, 'Tasks');
  await button(page, 'New task').click();
  const sheet = page.getByRole('dialog', { name: 'New task' });
  await sheet.getByLabel('Name', { exact: true }).fill('By the clock');
  await sheet.getByLabel('Instructions', { exact: true }).fill('Say hello');
  await sheet.getByRole('button', { name: 'Next', exact: true }).click();
  const soon = Date.now() + 62_000;
  await sheet.getByLabel('Date', { exact: true }).fill(dayOf(soon));
  await sheet.getByLabel('Time', { exact: true }).fill(timeOf(soon));
  await sheet.getByLabel('Result').selectOption('answer');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.toast').getByText('By the clock is done')).toBeVisible({ timeout: 80_000 });
  await expect(panel(page).getByText('No further run')).toBeHidden();
});

test('the calendar is always there, and a date without tasks says so and offers examples', async ({ page, app }) => {
  // One that ran out long ago, as most of those that run once.
  plan(app, { name: 'Old one', time: { date: '2026-01-05', time: '08:00', repeat: 'once' } });
  await page.reload();
  await openPage(page, 'Tasks');
  await expect(page.getByText('Mon', { exact: true })).toBeVisible();
  await expect(page.getByText('Nothing is planned')).toBeHidden();
  await button(page, 'All tasks').click();
  await page.getByRole('button', { name: /^Old one/ }).click();
  await expect(page.getByRole('heading', { name: 'Old one' })).toBeVisible();
  // With something planned the calendar is there, and the examples are in its bar.
  const day = dayOf(Date.now() + 2 * 24 * HOUR);
  plan(app, { id: 't2', name: 'Later', time: { date: day, time: '23:00', repeat: 'once' } });
  await page.reload();
  await openPage(page, 'Tasks');
  await button(page, 'Examples').click();
  await page.screenshot({ path: 'shots/tasks-examples.png' });
  await page.getByRole('button', { name: /^Weekend plan/ }).click();
  const popup = page.getByRole('dialog', { name: 'New task' });
  await expect(popup.getByLabel('Name', { exact: true })).toHaveValue('Weekend plan');
  await popup.getByRole('button', { name: 'Close' }).click();
  // Today is empty, so it offers them too.
  await button(page, 'Today').click();
  await expect(page.getByRole('heading', { name: 'Nothing is planned' })).toBeVisible();
  await expect(button(page, 'Try Morning news')).toBeVisible();
  await page.screenshot({ path: 'shots/tasks-day-examples.png' });
  // The example begins on the date that is open.
  const open = dayOf(Date.now() + 24 * HOUR);
  await button(page, 'Next day').click();
  await button(page, 'Try Morning news').click();
  await popup.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(popup.locator('input[type=date]')).toHaveValue(open);
});
