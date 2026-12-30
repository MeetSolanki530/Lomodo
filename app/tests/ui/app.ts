import { type Page, expect, test as base } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Store } from '../../bridge/store.ts';
import { testDecider, testEars, testEmbedder, testHelper, testModel, testWhisper } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

export { expect };
/** Opens a page from the menu, or from the tabs of the Playground. */
export async function openPage(page: Page, screen: string) {
  const nav = page.getByRole('navigation');
  const names: Record<string, string> = { Talk: 'Call', Models: 'Find models', Downloads: 'My models', Embeddings: 'Find by meaning', Decisions: 'Sort texts' };
  const name = names[screen] ?? screen;
  if (['Characters', 'Agents', 'Skills', 'Transcribe', 'Embeddings', 'Decisions', 'API'].includes(screen)) {
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    return page.getByRole('tablist', { name: 'Playground' }).getByRole('tab', { name, exact: true }).click();
  }
  await nav.getByRole('button', { name, exact: true }).first().click();
}
/** Opens a topic of Settings. */
export async function openPart(page: Page, part: 'Running a model' | 'Sound' | 'Dictation' | 'Learning from ratings' | 'Other apps and closing' | 'Appearance' | 'Updates' | 'Logs') {
  await openPage(page, 'Settings');
  await page.locator('main').getByRole('button', { name: part, exact: true }).click();
}
/** Chooses the model at the top left of the chat or of the call page. */
export async function pickModel(page: Page, name: string, of: 'chat' | 'talk' = 'chat') {
  await page.locator(`[popovertarget=${of}-model-menu]`).click();
  await page.locator(`#${of}-model-menu`).getByRole('button', { name: new RegExp(`^Load ${name}`) }).click();
}
const project = resolve(import.meta.dirname, '../..');

/** Each test gets the real service, with its own folder, a small engine and a small model site. */
export const test = base.extend<{ models: string[]; refusals: boolean; engine: 'ready' | 'missing'; idle: number; newest: string; menu: boolean; app: string }>({
  models: [['Alpha 1B'], { option: true }],
  /** The browser logs each refused request as an error. Set this where a refusal is part of the test. */
  refusals: [false, { option: true }],
  /** 'missing' has no engine, and no site that offers one. */
  engine: ['ready', { option: true }],
  /** Minutes until an unused model is unloaded. */
  idle: [5, { option: true }],
  /** The version of the app that its site offers. */
  newest: ['', { option: true }],
  /** The menu is open, with the names of the pages and the chats. At first it is folded. */
  menu: [true, { option: true }],
  app: [async ({ page, models, refusals, engine, idle, newest, menu }, use, info) => {
    const home = mkdtempSync(join(tmpdir(), 'app-ui-'));
    const port = 5200 + info.parallelIndex;
    for (const name of models) {
      const folder = join(home, 'models', name);
      mkdirSync(folder, { recursive: true });
      if (name.startsWith('Whisper')) { writeFileSync(join(folder, `ggml-${name.slice(8)}-q5_1.bin`), testWhisper()); continue; }
      const embeds = name.startsWith('Embed');
      writeFileSync(join(folder, 'model-Q4_K_M.gguf'), embeds ? testEmbedder(name) : name.startsWith('Ears') ? testEars(name) : name.startsWith('Judge') ? testDecider(name, 'laya') : testModel(name));
      if (embeds) continue;
      writeFileSync(join(folder, 'mmproj.gguf'), testHelper(name.startsWith('Omni') ? ['vision', 'audio', 'gen_audio'] : /^(Ears|Hears)/.test(name) ? ['audio'] : ['vision']));
    }
    mkdirSync(join(home, 'data'), { recursive: true });
    const store = new Store(join(home, 'data', 'app.db'), { folder: join(home, 'models') });
    store.saveSettings({ ...store.settings(), port: 5300 + info.parallelIndex, idleMinutes: idle, sidebar: menu });
    store.close();
    const hub = await startHub('maker/Beta-2B-GGUF', [
      { path: 'Beta-2B-Q4_K_M.gguf', data: testModel('Beta 2B', 14_000_000) },
      { path: 'Beta-2B-Q8_0.gguf', size: 5_200_000_000 },
      { path: 'Beta-2B-BF16.gguf', size: 900_000_000_000 },
      { path: 'mmproj-Beta-2B.gguf', data: testHelper(['vision']) },
    ], 60, [
      { id: 'maker/Giant-70B-GGUF', kind: 'llama', parameters: 70_000_000_000, updated: '2026-12-20T10:00:00Z', files: [{ path: 'Giant-70B-Q4_K_M.gguf', size: 45_000_000_000, data: testModel('Giant 70B') }] },
      { id: 'maker/Listen-GGUF', kind: 'qwen3vl', task: 'automatic-speech-recognition', files: [{ path: 'Listen-Q8_0.gguf', data: testEars('Listen') }, { path: 'mmproj-Listen-Q8_0.gguf', data: testHelper(['audio']) }] },
      { id: 'maker/Whisper-for-others', kind: 'whisper', task: 'automatic-speech-recognition', files: [{ path: 'w-Q8_0.gguf', size: 9 }] },
      { id: 'ggerganov/whisper.cpp', files: [{ path: 'ggml-tiny-q5_1.bin', data: testWhisper(1000) }, { path: 'ggml-large-v3-turbo-q5_0.bin', size: 574_000_000 }, { path: 'ggml-tiny.bin', size: 77_000_000 }] },
    ], newest ? { version: newest, data: Buffer.alloc(40_000_000, 'new') } : null);
    // APP_BUILT=1 tests the service and page of the installer instead of the dev server.
    const command = process.env.APP_BUILT ? [join(project, 'build/service/service.mjs')] : [join(project, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'];
    const server = spawn(process.execPath, command, {
      cwd: project, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
      env: {
        ...process.env, APP_PAGE_KEY: 'test-key', APP_PORT: String(port), APP_ENGINES: '', ENGINE_URL: `${hub.url}/release/`, UPDATE_URL: `${hub.url}/latest`, APP_HOME: home, HF_URL: hub.url, VITE_CACHE: `node_modules/.vite-ui-${info.parallelIndex}`,
        GPU_INFO: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92',
        ...(engine === 'ready' ? { ENGINE_COMMAND: JSON.stringify([process.execPath, join(project, 'tests/fixtures/engine.mjs')]) } : {}),
      },
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !(refusals && /status of [45]00/.test(m.text()))) errors.push(m.text()); });
    const url = `http://127.0.0.1:${port}`;
    try {
      await expect.poll(() => fetch(url).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(process.env.APP_BUILT ? 403 : 200);
      await page.goto(`${url}/?key=test-key`);
      // The first start of the development page takes longer on a busy PC.
      await expect(page.getByLabel('Message')).toBeVisible({ timeout: 20_000 });
      await use(home);
      expect(errors).toEqual([]);
    } finally {
      try { execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
      hub.close();
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, { auto: true }],
});
