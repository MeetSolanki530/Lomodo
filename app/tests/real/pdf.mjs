// Makes PDF files in the real window of the app, which a browser cannot test. A window is seen for a few seconds.
// node tests/real/pdf.mjs <folder with Lomodo.exe and service> [folder for the results]
// It works beside the installed app only when that copy was built with another identifier (TAURI_CONFIG={"identifier":"..."}).
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Store } from '../../bridge/store.ts';
import { testHelper, testModel } from '../fixtures/gguf.ts';

const [, , folder, results] = process.argv;
const program = ['Lomodo.exe', 'core.exe'].map((n) => join(folder, n)).find(existsSync);
const home = mkdtempSync(join(tmpdir(), 'pdf-'));
const model = join(home, 'models', 'Alpha 1B');
mkdirSync(model, { recursive: true });
mkdirSync(join(home, 'data'));
writeFileSync(join(model, 'model-Q4_K_M.gguf'), testModel('Alpha 1B'));
writeFileSync(join(model, 'mmproj.gguf'), testHelper(['vision']));
const store = new Store(join(home, 'data', 'app.db'), { folder: join(home, 'models') });
store.saveSettings({ ...store.settings(), port: 5491, welcomed: true });
store.close();
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (work, seconds = 20) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(150)) { const found = await Promise.resolve().then(work).catch(() => null); if (found) return found; } return null; };

/** The words of a PDF, and its number of pages. */
async function read(file) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise;
  let text = '';
  for (let n = 1; n <= pdf.numPages; n++) text += (await (await pdf.getPage(n)).getTextContent()).items.map((i) => i.str).join(' ') + '\n';
  const [, , width, height] = (await pdf.getPage(1)).view;
  return { text, pages: pdf.numPages, size: [Math.round(width), Math.round(height)] };
}

const env = { ...process.env, APP_HOME: home, APP_PAGE_KEY: 'test-key', APP_ENGINES: '', ENGINE_COMMAND: JSON.stringify([process.execPath, resolve(import.meta.dirname, '../fixtures/engine.mjs')]), GPU_INFO: 'Test card, 4096, 1000, 10', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9336' };
const app = spawn(program, { env, stdio: 'ignore' });
try {
  const context = await until(async () => (await chromium.connectOverCDP('http://127.0.0.1:9336')).contexts()[0]);
  const page = await until(() => context?.pages().find((p) => p.url().startsWith('http://127.0.0.1')));
  if (!page) throw new Error('The window did not open.');
  await until(() => page.evaluate(() => !document.querySelector('.opening')));
  await until(async () => (await page.locator('[popovertarget=chat-model-menu] .name').textContent()) !== '');
  await page.locator('[popovertarget=chat-model-menu]').click();
  await page.locator('#chat-model-menu').getByRole('button', { name: /^Load Alpha 1B/ }).click();
  const make = async (name, text) => {
    await until(() => page.getByLabel('Message').isEnabled());
    await wait(500);
    await page.getByLabel('Message').fill(`Make file ${name} ${Buffer.from(text).toString('base64')}`);
    await page.keyboard.press('Enter');
    const open = page.getByRole('button', { name: `Open ${name}`, exact: true }).last();
    await open.waitFor({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 15_000 });
    if (!await page.getByRole('complementary', { name: 'Preview' }).getByRole('heading', { name }).count()) await open.click();
    const before = new Set(readdirSync(join(home, 'data')));
    const began = Date.now();
    await page.getByRole('complementary', { name: 'Preview' }).getByRole('button', { name: 'Download', exact: true }).click();
    await page.getByRole('button', { name: 'PDF (.pdf)' }).click();
    await until(async () => (await page.getByText(/^Saved as .*\.pdf$/).count()) || (await page.getByRole('alert').count()), 60);
    const made = readdirSync(join(home, 'data')).find((f) => f.endsWith('.pdf') && !before.has(f));
    if (!made) { check(`${name} as PDF`, false, await page.getByRole('alert').allTextContents()); return null; }
    if (results) { mkdirSync(results, { recursive: true }); copyFileSync(join(home, 'data', made), join(results, made)); }
    return { ...await read(join(home, 'data', made)), ms: Date.now() - began, head: readFileSync(join(home, 'data', made)).subarray(0, 5).toString() };
  };
  const long = Array.from({ length: 90 }, (_, i) => `Line ${i + 1} of a long list of things to pack.`).join('\n\n');
  const doc = await make('packing.md', `# Packing list\n\nFor **Skye**, in May.\n\n| Thing | Price |\n|---|---|\n| Boots | 90 |\n\nબૂટ અને નકશો\n\nनमस्ते दुनिया\n\n$$\\frac{a}{b}$$\n\n${long}`);
  if (doc) {
    check('a document: real PDF on A4, all pages', doc.head === '%PDF-' && doc.pages > 1 && Math.abs(doc.size[0] - 595) < 3 && Math.abs(doc.size[1] - 842) < 3, `${doc.pages} pages, ${doc.size}, ${doc.ms} ms`);
    check('its words, first and last', /Packing list/.test(doc.text) && /Line 90 of/.test(doc.text));
    check('Gujarati and Hindi letters', /[\u0a80-\u0aff]/.test(doc.text) && /[\u0900-\u097f]/.test(doc.text));
    check('no header of a browser', !/127\.0\.0\.1|preview\//.test(doc.text));
  }
  const site = await make('chart.html', '<!doctype html><title>Chart</title><style>body{background:#def}</style><h1 id="t">wait</h1><canvas id="c" width="200" height="80"></canvas><script>t.textContent="Drawn by its script";c.getContext("2d").fillRect(5,5,150,40);fetch("https://example.com").then(()=>{t.textContent="LEAK"},()=>{})</script>');
  if (site) check('a page: with what its script made, and still locked', /Drawn by its script/.test(site.text) && !/LEAK/.test(site.text), `${site.ms} ms`);
  await wait(600);
  check('no window stays behind', context.pages().filter((p) => p.url().includes('/app/preview/')).length === 0);
} catch (error) { bad++; console.log('FAIL', error.message); } finally {
  app.kill();
  await wait(1500);
  rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
console.log(bad ? `${bad} failed` : 'all good');
process.exit(bad ? 1 : 0);
