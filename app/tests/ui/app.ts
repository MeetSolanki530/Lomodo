import { type Page, expect, test as base } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { Store } from '../../bridge/store.ts';
import { testDecider, testEars, testEmbedder, testHelper, testModel, testPlain, testVoice, testVoiceHelper, testPictures, testWhisper } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';
import { SUGGESTED } from '../../src/lib/suggested.ts';

export { expect };
/** Opens a page from the menu, or from the tabs of the Playground. */
export async function openPage(page: Page, screen: string) {
  const nav = page.getByRole('navigation');
  const names: Record<string, string> = { Talk: 'Call', Models: 'Find models', Downloads: 'My models', Embeddings: 'Search by meaning', Decisions: 'Decisions', Speech: 'Text to speech' };
  if (screen === 'Chat') {
    // Back to the last chat over the list. Without one, the empty chat.
    const row = nav.locator('.title');
    return (await row.count() ? row : nav.getByRole('button', { name: 'New chat', exact: true })).first().click();
  }
  const name = names[screen] ?? screen;
  if (['Characters', 'Agents', 'Tools', 'Skills', 'Transcribe', 'Speech', 'Images', 'Embeddings', 'Decisions', 'API'].includes(screen)) {
    await nav.getByRole('button', { name: 'Playground', exact: true }).click();
    return page.getByRole('tablist', { name: 'Playground' }).getByRole('tab', { name, exact: true }).click();
  }
  await nav.getByRole('button', { name, exact: true }).first().click();
}
/** Opens a topic of Settings. */
export async function openPart(page: Page, part: 'Running a model' | 'Sound' | 'Dictation' | 'Tools in chats' | 'Learning from ratings' | 'Other apps and closing' | 'Appearance' | 'Updates' | 'Logs') {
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
export const test = base.extend<{ models: string[]; refusals: boolean; strange: boolean; engine: 'ready' | 'missing'; idle: number; newest: string; menu: boolean; welcome: boolean; app: string }>({
  models: [['Alpha 1B'], { option: true }],
  /** The browser logs each refused request as an error. Set this where a refusal is part of the test. */
  refusals: [false, { option: true }],
  /** A page of a model makes mistakes or tries what it may not. Its own errors are no errors of the app. */
  strange: [false, { option: true }],
  /** 'missing' has no engine, and no site that offers one. */
  engine: ['ready', { option: true }],
  /** Minutes until an unused model is unloaded. */
  idle: [5, { option: true }],
  /** The version of the app that its site offers. */
  newest: ['', { option: true }],
  /** The menu is open, with the names of the pages and the chats. At first it is folded. */
  menu: [true, { option: true }],
  /** The app opens for the first time. */
  welcome: [false, { option: true }],
  app: [async ({ page, models, refusals, strange, engine, idle, newest, menu, welcome }, use, info) => {
    const home = mkdtempSync(join(tmpdir(), 'app-ui-'));
    const port = 5200 + info.parallelIndex;
    for (const name of models) {
      if (name === 'Paint') continue;
      const folder = join(home, 'models', name);
      mkdirSync(folder, { recursive: true });
      if (name.startsWith('Whisper')) { writeFileSync(join(folder, `ggml-${name.slice(8)}-q5_1.bin`), testWhisper()); continue; }
      if (name === 'Draw') { rmSync(folder, { recursive: true }); mkdirSync(join(home, 'models/Images/Draw'), { recursive: true }); writeFileSync(join(home, 'models/Images/Draw/Draw-SDXL.safetensors'), testPictures()); continue; }
      if (name === 'Tiny') { writeFileSync(join(folder, 'gu-bn.tzf.gz'), gzipSync('x')); continue; }
      if (name.startsWith('Voice')) { writeFileSync(join(folder, 'model-F32.gguf'), testVoice(name)); writeFileSync(join(folder, 'mmproj.gguf'), testVoiceHelper()); continue; }
      const embeds = name.startsWith('Embed');
      writeFileSync(join(folder, 'model-Q4_K_M.gguf'), embeds ? testEmbedder(name) : name.startsWith('Ears') ? testEars(name) : name.startsWith('Judge') ? testDecider(name, 'laya') : name.startsWith('Plain') ? testPlain(name) : testModel(name));
      if (embeds) continue;
      writeFileSync(join(folder, 'mmproj.gguf'), testHelper(name.startsWith('Omni') ? ['vision', 'audio', 'gen_audio'] : /^(Ears|Hears)/.test(name) ? ['audio'] : ['vision']));
    }
    mkdirSync(join(home, 'data'), { recursive: true });
    const store = new Store(join(home, 'data', 'app.db'), { folder: join(home, 'models') });
    store.saveSettings({ ...store.settings(), port: 5300 + info.parallelIndex, idleMinutes: idle, sidebar: menu, welcomed: !welcome });
    store.close();
    const hub = await startHub('maker/Beta-2B-GGUF', [
      { path: 'Beta-2B-Q4_K_M.gguf', data: testModel('Beta 2B', 14_000_000) },
      { path: 'Beta-2B-Q8_0.gguf', size: 5_200_000_000 },
      { path: 'Beta-2B-BF16.gguf', size: 900_000_000_000 },
      { path: 'mmproj-Beta-2B.gguf', data: testHelper(['vision']) },
    ], 60, [
      { id: 'maker/Giant-70B-GGUF', kind: 'llama', parameters: 70_000_000_000, updated: '2026-12-20T10:00:00Z', files: [{ path: 'Giant-70B-Q4_K_M.gguf', size: 45_000_000_000, data: testModel('Giant 70B') }] },
      { id: 'maker/Listen-GGUF', kind: 'qwen3vl', task: 'automatic-speech-recognition', files: [{ path: 'Listen-Q8_0.gguf', data: testEars('Listen') }, { path: 'mmproj-Listen-Q8_0.gguf', data: testHelper(['audio']) }] },
      { id: 'maker/Speaker-GGUF', kind: 'kokoro', task: 'text-to-speech', files: [{ path: 'Speaker-F32.gguf', data: testVoice('Speaker') }, { path: 'mmproj-Speaker-F32.gguf', data: testVoiceHelper() }] },
      // What the app suggests where there is no model yet.
      ...[...new Set(Object.values(SUGGESTED).map((one) => one.repo))].filter((repo) => !/whisper\.cpp$|TinyASR$/.test(repo)).map((id) => ({ id, kind: 'llama', files: [{ path: `${id.split('/')[1]!.replace('-GGUF', '')}-Q4_K_M.gguf`, data: testModel(id.split('/')[1]!) }, ...(/Omni|Audio/.test(id) ? [{ path: 'mmproj.gguf', data: testHelper(['vision', 'audio', 'gen_audio']) }] : [])] })),
      { id: 'TelegramMessenger/TinyASR', files: [{ path: 'README.md', size: 9 }, { path: 'models/tinylid.bin.gz', size: 3_877_996 }, { path: 'models/en-es-it-pt.tzf.gz', data: gzipSync('en') }, { path: 'models/gu-bn-pa-si-or-as.tzf.gz', size: 38_290_793 }, { path: 'models/bg-sr-hr-bs-sl-mk.tzf.gz', size: 36_792_910 }] },
      ...(models.some((m) => /^Draw|^Paint/.test(m)) ? [{ id: 'maker/Paint-SDXL', tags: ['safetensors', 'license:openrail++'], task: 'text-to-image', files: [{ path: 'Paint-SDXL.safetensors', data: testPictures(3_000_000) }, { path: 'Paint-SDXL-large.safetensors', size: 900_000_000_000, data: testPictures() }] }] : []),
      { id: 'maker/Whisper-for-others', kind: 'whisper', task: 'automatic-speech-recognition', files: [{ path: 'w-Q8_0.gguf', size: 9 }] },
      { id: 'ggerganov/whisper.cpp', files: [{ path: 'ggml-tiny-q5_1.bin', data: testWhisper(1000) }, { path: 'ggml-large-v3-turbo-q5_0.bin', size: 574_000_000 }, { path: 'ggml-tiny.bin', size: 77_000_000 }] },
    ], newest ? { version: newest, data: Buffer.alloc(40_000_000, 'new') } : null);
    // APP_BUILT=1 tests the service and page of the installer instead of the dev server.
    const command = process.env.APP_BUILT ? [join(project, 'build/service/service.mjs')] : [join(project, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'];
    const server = spawn(process.execPath, command, {
      cwd: project, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true,
      env: {
        ...process.env, APP_PAGE_KEY: 'test-key', APP_PORT: String(port), APP_ENGINES: '', ENGINE_URL: `${hub.url}/release/`, UPDATE_URL: `${hub.url}/latest`, APP_HOME: home, HF_URL: hub.url, VITE_CACHE: `node_modules/.vite-ui-${info.parallelIndex}`,
        // Its model is there, and the part that runs it is not.
        ...(models.includes('Tiny') ? { APP_TINY: '' } : {}),
        PICTURES_COMMAND: JSON.stringify([process.execPath, join(project, 'tests/fixtures/pictures.mjs')]), PICTURES_LEAST: '1', TASKS_EVERY: '1000',
        GPU_INFO: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92',
        ...(engine === 'ready' ? { ENGINE_COMMAND: JSON.stringify([process.execPath, join(project, 'tests/fixtures/engine.mjs')]) } : {}),
      },
    });
    const errors: string[] = [];
    const ofPage = (place: string, text = '') => /Blocked script execution in '[^']+\/app\/thumb\//.test(text) || strange && (place.includes('/app/preview/') || /frame-src '(?:self|none)'/.test(text));
    page.on('pageerror', (e) => { if (!ofPage(e.stack ?? '')) errors.push(e.message); });
    page.on('console', (m) => { if (m.type() === 'error' && !ofPage(`${m.location().url} ${m.text()}`, m.text()) && !(refusals && /status of [45]00/.test(m.text()))) errors.push(`${m.text()} ${m.location().url.replace(/^http:\/\/[^/]+/, '')}`.trim()); });
    const url = `http://127.0.0.1:${port}`;
    try {
      await expect.poll(() => fetch(url).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(process.env.APP_BUILT ? 403 : 200);
      await page.goto(`${url}/?key=test-key`);
      // The first start of the development page takes longer on a busy PC.
      await expect(welcome ? page.getByRole('heading', { name: 'Welcome to Lomodo' }) : page.getByLabel('Message')).toBeVisible({ timeout: 20_000 });
      await use(home);
      expect(errors).toEqual([]);
    } finally {
      try { execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
      hub.close();
      rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, { auto: true }],
});
