import type { Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { samplePicture } from '../../bridge/engine/sample.ts';
import { Shelf } from '../../bridge/media/shelf.ts';
import { expect, openPage, test } from './app.ts';

const button = (page: Page, name: string | RegExp) => page.locator('main').getByRole('button', { name, exact: typeof name === 'string' });
const picture = (page: Page, alt: string) => page.locator('main figure').getByRole('img', { name: alt });

test.describe('with an image model', () => {
  test.use({ models: ['Alpha 1B', 'Draw'] });

  test('an image is made, saved, kept in the library, and made again with its settings', async ({ page, app }) => {
    await openPage(page, 'Images');
    await expect(page.getByLabel('Model', { exact: true })).toContainText('Draw-SDXL');
    await expect(button(page, 'Make the image')).toBeDisabled();
    await page.screenshot({ path: 'shots/images-empty.png' });
    await page.getByLabel('What the image shows').fill('slowly a harbour');
    await page.getByLabel('Shape').selectOption('landscape');
    await expect(page.getByLabel('Shape')).toContainText('Landscape, 1280 × 832');
    await page.getByRole('radio', { name: /^More settings/ }).click();
    await page.getByLabel('Steps').fill('12');
    await page.getByLabel(/^Seed/).fill('42');
    await button(page, 'Make the image').click();
    await expect(page.getByText(/^Step \d+ of 12$/)).toBeVisible();
    await expect(page.getByRole('img', { name: 'The image so far' })).toBeVisible();
    await page.screenshot({ path: 'shots/images-making.png' });
    // Another page can be opened meanwhile.
    await openPage(page, 'Models');
    await openPage(page, 'Images');
    await expect(picture(page, 'slowly a harbour')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/^1280 × 832, 12 steps, seed 42, \d+ s$/)).toBeVisible();
    await button(page, 'Save').click();
    await expect(page.getByText('Saved as slowly a harbour.png')).toBeVisible();
    expect(readdirSync(join(app, 'data'))).toContain('slowly a harbour.png');
    // The same as a program.
    await page.getByRole('radio', { name: 'Code' }).click();
    await expect(page.locator('pre')).toContainText('client.images.generate(');
    await expect(page.locator('pre')).toContainText('size="1280x832"');
    await openPage(page, 'Library');
    await button(page, 'Open slowly a harbour').click();
    await expect(page.locator('main dl')).toContainText('Draw-SDXL');
    await expect(page.locator('main .made header')).toContainText('1280 × 832');
    await page.screenshot({ path: 'shots/images-library.png' });
    await button(page, 'Use these settings').click();
    await expect(page.getByLabel('What the image shows')).toHaveValue('slowly a harbour');
    await expect(page.getByLabel('Width', { exact: true })).toHaveValue('1280');
    // The other view tells how many of its settings are not the usual ones.
    await page.getByRole('radio', { name: 'More settings (2)' }).click();
    await expect(page.getByLabel(/^Seed/)).toHaveValue('42');
  });

  test('the model for images is shown in the bar while it is loaded, and a message says when it comes and goes', async ({ page }) => {
    await openPage(page, 'Images');
    const opener = page.locator('footer [popovertarget=model-menu]');
    await expect(opener).toHaveText('Choose a model');
    await opener.click();
    const menu = page.locator('#model-menu');
    await expect(menu.getByText('Makes images')).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Use Draw-SDXL' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByLabel('What the image shows').fill('slowly a harbour');
    await button(page, 'Make the image').click();
    await expect(page.locator('.toasts').getByText('Draw-SDXL is loaded on the GPU.')).toBeVisible();
    await expect(opener).toHaveText('Draw-SDXL');
    await opener.click();
    await expect(menu.getByText('Makes an image now')).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Unload: Draw-SDXL' })).toBeHidden();
    await page.screenshot({ path: 'shots/images-loaded.png' });
    await expect(menu.getByRole('button', { name: 'Unload: Draw-SDXL' })).toBeVisible({ timeout: 15_000 });
    await menu.getByRole('button', { name: 'Unload: Draw-SDXL' }).click();
    await expect(page.locator('.toasts').getByText('Draw-SDXL is unloaded.')).toBeVisible();
    await expect(opener).toHaveText('Choose a model');
  });

  test('wrong numbers are said at once, work can be stopped, and a picture can be the start', async ({ page }) => {
    await openPage(page, 'Images');
    await page.getByLabel('What the image shows').fill('slowly snow');
    await page.getByLabel('Shape').selectOption('own');
    await page.getByLabel('Width', { exact: true }).fill('9000');
    await expect(page.getByText('Each side can have 64 to 3840 pixels, and the image 8.3 million in all.')).toBeVisible();
    await expect(button(page, 'Make the image')).toBeDisabled();
    await page.getByLabel('Width', { exact: true }).fill('768');
    await page.locator('main input[type=file]').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==', 'base64') });
    await expect(page.getByText('garden.png')).toBeVisible();
    await page.getByRole('radio', { name: /^More settings/ }).click();
    await expect(page.getByLabel('How much the picture may change: 75%')).toBeVisible();
    await button(page, 'Make the image').click();
    await expect(page.getByText(/^Step \d+ of 20$/)).toBeVisible();
    await button(page, 'Stop').click();
    await expect(button(page, 'Make the image')).toBeEnabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test.describe('that fails', () => {
    test.use({ refusals: true });
    test('says why', async ({ page }) => {
      await openPage(page, 'Images');
      await page.getByLabel('What the image shows').fill('impossible');
      await button(page, 'Make the image').click();
      await expect(page.getByRole('alert')).toContainText('The engine couldn’t make this image');
    });
  });

  test('everything fits without a scrollbar, with every setting and with many images', async ({ page }) => {
    // As large as a real image, because those of the stand-in have one dot.
    const large = samplePicture(1024);
    await page.route('**/app/made/**', (route) => route.fulfill({ contentType: 'image/png', body: large }));
    /** What is higher than its place, and bars that are drawn. */
    const over = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main *')].filter((e) => e.scrollHeight > e.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY)).map((e) => `${e.tagName}.${e.className} ${e.scrollHeight} in ${e.clientHeight}`));
    const sizes = [[1280, 800], [1000, 700], [1920, 1000], [960, 640]] as const;
    const fits = async (what: string) => { for (const [width, height] of sizes) { await page.setViewportSize({ width, height }); await page.waitForTimeout(60); expect(await over(), `${what} at ${width} x ${height}`).toEqual([]); } await page.setViewportSize({ width: 1280, height: 800 }); };
    await openPage(page, 'Images');
    await page.getByLabel('What the image shows').fill('A harbour');
    await page.getByLabel('Shape').selectOption('own');
    await page.locator('main input[type=file]').setInputFiles({ name: 'garden.png', mimeType: 'image/png', buffer: large });
    await fits('the words');
    await page.getByRole('radio', { name: /^More settings/ }).click();
    await expect(page.getByLabel(/^How much/)).toBeVisible();
    await fits('the settings');
    for (const count of [1, 4, 10]) {
      await page.getByLabel('Number of images').selectOption(String(count));
      await button(page, 'Make the image').click();
      await expect(page.locator('main figure img')).toHaveCount(count, { timeout: 20_000 });
      await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('main figure img')].every((i) => i.complete));
      await fits(`${count} images`);
      if (count < 10) await page.screenshot({ path: `shots/images-${count}.png` });
    }
    // The same in the library, for many images and for one with a picture to start from.
    await openPage(page, 'Library');
    await expect(page.locator('main .card')).toHaveCount(3);
    for (const at of [0, 2]) {
      await page.locator('main .card .open').nth(at).click();
      await expect(page.locator('main figure img')).toHaveCount(at ? 1 : 10);
      await fits(`${at ? 1 : 10} images in the library`);
      await page.screenshot({ path: `shots/images-library-${at}.png` });
      await page.keyboard.press('Escape');
    }
    await openPage(page, 'Images');
    // In a very small window the parts stand below each other. It can be scrolled, and no bar is drawn.
    await page.setViewportSize({ width: 680, height: 560 });
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main .halves, main .input, main .result')].map((e) => getComputedStyle(e).scrollbarWidth))).toEqual(['none', 'none', 'none']);
  });

  test('image models stand in My models and can be found under Find models', async ({ page }) => {
    await openPage(page, 'Downloads');
    const row = page.locator('main tr', { hasText: 'Draw-SDXL' });
    await expect(row).toContainText('Making images');
    await expect(page.getByRole('heading', { name: /^2 models on this PC/ })).toBeVisible();
    await row.getByRole('button', { name: 'Draw-SDXL', exact: true }).click();
    await expect(page.getByLabel('Details')).toContainText('1024 × 1024, 20 steps');
    await page.screenshot({ path: 'shots/images-mine.png' });
    await button(page, 'Open: Draw-SDXL').click();
    await expect(page.getByLabel('What the image shows')).toBeVisible();
    await openPage(page, 'Models');
    await page.getByLabel('Kind of model').selectOption('draw');
    await expect(button(page, /Paint-SDXL/)).toBeVisible();
    await page.screenshot({ path: 'shots/images-models.png' });
    await openPage(page, 'Downloads');
    await page.locator('main tr', { hasText: 'Draw-SDXL' }).getByRole('button', { name: 'Draw-SDXL', exact: true }).click();
    await page.getByLabel('Details').getByRole('button', { name: 'Delete from PC' }).click();
    await page.getByLabel('Details').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('main tr', { hasText: 'Draw-SDXL' })).toHaveCount(0);
  });

  test('a full library shows as much as fits, and turns its pages', async ({ page, app }) => {
    // Seventy images, put in as the service does it.
    const shelf = new Shelf(join(app, 'library'), join(app, 'data', 'app.db'), () => {});
    for (let i = 1; i <= 70; i++) { shelf.add({ kind: 'image', prompt: `Harbour ${i}`, model: 'Draw', settings: { size: '1024x1024', steps: 4, seed: i }, by: 'app', ms: 900 }, [{ type: 'image/png', data: samplePicture(64) }], []); await new Promise((r) => setTimeout(r, 2)); }
    shelf.close();
    await openPage(page, 'Library');
    const cards = page.locator('main .card');
    const inside = () => page.evaluate(() => { const room = document.querySelector('main .room')!.getBoundingClientRect(); const all = [...document.querySelectorAll('main .card')].map((c) => c.getBoundingClientRect()); return { cut: all.filter((c) => c.bottom > room.bottom + 1 || c.right > room.right + 1).length, left: room.bottom - Math.max(...all.map((c) => c.bottom)) }; });
    for (const [width, height, least] of [[1280, 800, 20], [1000, 700, 12], [1920, 1000, 45], [680, 560, 6]] as const) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(least);
      // None is cut, and no room for another row is left.
      await expect.poll(async () => { const { cut, left } = await inside(); return cut === 0 && left < 172; }, { message: `${width} x ${height}` }).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: 'shots/library-full.png' });
    await expect(cards.first()).toContainText('Harbour 70');
    const per = await cards.count();
    await button(page, 'Older').click();
    await expect(cards.first()).toContainText(`Harbour ${70 - per}`);
    await expect(button(page, 'Newer')).toBeEnabled();
    // To the end, also past the first part that was read.
    for (let i = 0; i < 6 && await button(page, 'Older').isEnabled(); i++) { await button(page, 'Older').click(); await page.waitForTimeout(150); }
    await expect(cards.last()).toContainText('Harbour 1');
    await expect(page.getByText(/to 70 of 70$/)).toBeVisible();
    await page.getByLabel('Search the library').fill('Harbour 33');
    await expect(cards).toHaveCount(1);
    await expect(button(page, 'Older')).toHaveCount(0);
    await page.getByLabel('Search the library').fill('');
    await button(page, 'Show as a list').click();
    await expect.poll(async () => (await inside()).cut).toBe(0);
    await page.mouse.move(700, 400);
    await page.mouse.wheel(0, 200);
    await expect(cards.first()).not.toContainText('Harbour 70');
  });

  test('another program makes an image: the bar, the messages, the list of the API, and the chat model that comes back', async ({ page }) => {
    const { port, key } = await page.evaluate(() => fetch('/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }).then((r) => r.json())).then((r) => r.result as { port: number; key: string });
    const api = (path: string, body?: object) => fetch(`http://127.0.0.1:${port}/v1/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.json());
    const draws = async () => { const one = (await api('models')).data.find((m: { architecture?: { output_modalities: string[] } }) => m.architecture?.output_modalities.includes('image')); return [one.id, one.status.value]; };
    const opener = page.locator('footer [popovertarget=model-menu]');
    const [id, before] = await draws();
    expect(before).toBe('unloaded');
    const made = api('images/generations', { model: id, prompt: 'slowly a harbour', size: '512x512' });
    await expect(opener).toHaveText('Draw-SDXL');
    await expect(page.locator('.toasts').getByText('Draw-SDXL is loaded on the GPU.')).toBeVisible();
    expect((await made).data).toHaveLength(1);
    expect(await draws()).toEqual([id, 'loaded']);
    // My models says it too, and can unload it. The next image loads it again.
    await openPage(page, 'Downloads');
    const row = page.getByRole('row', { name: /Draw-SDXL/ });
    await expect(row).toContainText('In use');
    await row.getByRole('button', { name: 'Unload: Draw-SDXL' }).click();
    await expect(row).not.toContainText('In use');
    await expect.poll(draws).toEqual([id, 'unloaded']);
    await api('images/generations', { model: id, prompt: 'a harbour', size: '512x512' });
    await expect(row).toContainText('In use');
    // A chat model that loads takes its place.
    await opener.click();
    await page.locator('#model-menu').getByRole('button', { name: /^Load Alpha 1B/ }).click();
    await expect(opener).toHaveText('Alpha 1B');
    await expect(page.locator('.toasts').getByText('Draw-SDXL is unloaded.')).toBeVisible();
    await expect.poll(draws).toEqual([id, 'unloaded']);
  });

  test('the API page makes an image with a size from its list', async ({ page }) => {
    await openPage(page, 'API');
    await page.getByRole('button', { name: /images\/generations/ }).click();
    // As with other models: it says what has to be loaded, until it is there.
    await expect(page.getByText('Loads Draw-SDXL first.')).toBeVisible();
    await page.getByLabel('Size', { exact: true }).selectOption('1536x1024');
    await page.getByLabel('Quality').selectOption('low');
    await page.getByRole('main').getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('pre.answer')).toContainText('"size": "1536x1024"');
    await expect(page.locator('pre.answer')).toContainText('"steps": 12');
    await expect(page.getByText('Loads Draw-SDXL first.')).toBeHidden();
    await expect(page.locator('footer [popovertarget=model-menu]')).toHaveText('Draw-SDXL');
    await page.screenshot({ path: 'shots/images-api.png' });
    // A picture goes along, so the other call can be tried at once too.
    await page.getByRole('button', { name: /images\/edits/ }).click();
    await expect(page.getByText('PICTURE stands for a small picture of a hill, which goes along.')).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.locator('pre.answer')).toContainText('"size": "1024x1024"');
  });
});

test.describe('without an image model', () => {
  test.use({ models: ['Alpha 1B', 'Paint'] });
  test('one is found, downloaded, used, and deleted', async ({ page }) => {
    await openPage(page, 'Images');
    await button(page, /Paint-SDXL/).click();
    await expect(page.getByText('Licence: openrail++.')).toBeVisible();
    await expect(button(page, 'Download').last()).toBeDisabled();
    await page.screenshot({ path: 'shots/images-find.png' });
    await button(page, 'Download').first().click();
    // The page is ready for it as soon as it is here.
    await expect(page.getByLabel('Model', { exact: true })).toContainText('Paint-SDXL', { timeout: 20_000 });
    await page.getByLabel('What the image shows').fill('A garden');
    await button(page, 'Make the image').click();
    await expect(picture(page, 'A garden')).toBeVisible({ timeout: 15_000 });
    await button(page, 'Find others').click();
    await button(page, 'Delete Paint-SDXL from this PC').click();
    await button(page, 'Delete').click();
    await expect(page.getByLabel('Model', { exact: true })).toContainText('No image model yet');
  });
});
