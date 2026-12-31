// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { Library } from '../../bridge/models/library.ts';
import { Store } from '../../bridge/store.ts';
import { testModel } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

const closers: (() => unknown)[] = [];
afterEach(() => { closers.splice(0).reverse().forEach((close) => close()); });
function desk() {
  const home = mkdtempSync(join(tmpdir(), 'history-'));
  closers.push(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const store = new Store(join(home, 'app.db'), { folder: join(home, 'models') });
  closers.push(() => store.close());
  return { home, store };
}

it('writes down what was downloaded, cancelled or failed, and forgets it without touching a file', async () => {
  const { home, store } = desk();
  const hub = await startHub('maker/Boat-GGUF', [{ path: 'Boat-Q4_K_M.gguf', data: testModel('Boat', 3_000_000) }, { path: 'Boat-Q8_0.gguf', data: testModel('Boat', 6_000_000) }], 20);
  closers.push(hub.close);
  const library = new Library(() => join(home, 'models'), () => {}, hub.url, undefined, store);
  await library.download('maker/Boat-GGUF', 'Boat-Q4_K_M.gguf', false);
  await vi.waitFor(() => expect(store.pastDownloads()).toHaveLength(1), { timeout: 10_000 });
  expect(store.pastDownloads()[0]).toMatchObject({ name: 'Boat Q4_K_M', repo: 'maker/Boat-GGUF', file: 'Boat-Q4_K_M.gguf', modelId: 'Boat-GGUF/Boat-Q4_K_M.gguf', state: 'done' });
  expect(store.pastDownloads()[0]!.error).toBeUndefined();
  await library.download('maker/Boat-GGUF', 'Boat-Q8_0.gguf', false);
  library.cancel('maker/Boat-GGUF/Boat-Q8_0.gguf');
  await vi.waitFor(() => expect(store.pastDownloads().map((d) => d.state)).toEqual(['cancelled', 'done']), { timeout: 10_000 });
  store.forgetDownload(store.pastDownloads()[0]!.id);
  expect(store.pastDownloads().map((d) => d.state)).toEqual(['done']);
  store.forgetDownload(null);
  expect(store.pastDownloads()).toEqual([]);
  expect(library.models().map((m) => m.name)).toEqual(['Boat']);
  library.close();
}, 30_000);
it('says nothing about a download that only pauses because the app closes', async () => {
  const { home, store } = desk();
  const hub = await startHub('maker/Boat-GGUF', [{ path: 'Boat-Q8_0.gguf', data: testModel('Boat', 9_000_000) }], 60);
  closers.push(hub.close);
  const library = new Library(() => join(home, 'models'), () => {}, hub.url, undefined, store);
  await library.download('maker/Boat-GGUF', 'Boat-Q8_0.gguf', false);
  library.close();
  await new Promise((done) => setTimeout(done, 400));
  expect(store.pastDownloads()).toEqual([]);
}, 30_000);
it('keeps the last 500', () => {
  const { store } = desk();
  for (let i = 0; i < 503; i++) store.addDownload({ name: `M${i}`, repo: 'a/b', file: 'f', withHelper: false, modelId: 'b/f', bytes: 1, state: 'done', at: i });
  expect([store.pastDownloads().length, store.pastDownloads()[0]!.name]).toEqual([500, 'M502']);
});
