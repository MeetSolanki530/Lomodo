// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { Turns } from '../../bridge/api/turns.ts';
import { type Service, createService } from '../../bridge/service.ts';
import { Store } from '../../bridge/store.ts';
import { testDecider, testEmbedder, testHelper, testModel } from '../fixtures/gguf.ts';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

it('lets users of one model run together, and changes the model when they are done', async () => {
  const turns = new Turns();
  const said: string[] = [];
  const join = (name: string, change = false) => turns.enter(async (alone) => { if (change) await alone(); said.push(name); });
  const [a, b] = await Promise.all([join('a'), join('b')]);
  const changed = join('c', true);
  const later = join('d');
  a();
  a();
  await pause(5);
  expect(said).toEqual(['a', 'b']);
  b();
  (await changed)();
  await later;
  expect(said).toEqual(['a', 'b', 'c', 'd']);
  // A failed change does not stop those behind it.
  await expect(turns.enter(async () => { throw new Error('no'); })).rejects.toThrow('no');
  await join('e');
});

describe('a request that names a model', () => {
  let home: string;
  let service: Service;
  const PORT = 18480;
  const client = new OpenAI({ baseURL: `http://127.0.0.1:${PORT}/v1`, apiKey: 'sk-auto', maxRetries: 0 });
  const chat = (model: string, content = 'Hi') => client.chat.completions.create({ model, messages: [{ role: 'user', content }] });
  const loaded = () => service.status().modelId?.split('/')[0] ?? null;
  const decide = (body: object, query = '') => fetch(`http://127.0.0.1:${PORT}/v1/systemone${query}`, { method: 'POST', headers: { Authorization: 'Bearer sk-auto' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

  async function start(more: object = {}) {
    home = mkdtempSync(join(tmpdir(), 'app-load-'));
    vi.stubEnv('APP_HOME', home);
    vi.stubEnv('APP_ENGINES', '');
    vi.stubEnv('GPU_INFO', 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92');
    vi.stubEnv('ENGINE_COMMAND', JSON.stringify([process.execPath, resolve(import.meta.dirname, '../fixtures/engine.mjs')]));
    const files = { alpha: testModel('Alpha'), beta: testModel('Beta'), broken: testModel('Broken'), words: testEmbedder('Words'), judge: testDecider('Judge', 'laya', { 'llama.attention.causal': false }), eyes: testDecider('Eyes', 'openjev') };
    for (const [name, data] of Object.entries(files)) {
      mkdirSync(join(home, 'models', name), { recursive: true });
      writeFileSync(join(home, 'models', name, `${name}.gguf`), data);
    }
    writeFileSync(join(home, 'models/eyes/mmproj.gguf'), testHelper(['vision']));
    mkdirSync(join(home, 'data'));
    const store = new Store(join(home, 'data/app.db'), { folder: join(home, 'models') });
    store.saveSettings({ ...store.settings(), port: PORT, key: 'sk-auto', ...more });
    store.close();
    service = createService();
    await service.ready;
  }
  afterEach(async () => {
    service.close();
    vi.unstubAllEnvs();
    await vi.waitFor(() => rmSync(home, { recursive: true, force: true }), { timeout: 5000, interval: 100 });
  });

  it('loads the chosen model when the app starts, but not for a command, and forgets it when it is deleted', async () => {
    await start({ startModel: 'alpha/alpha.gguf' });
    expect([service.status().resting, loaded()]).toEqual([null, null]);
    service.close();
    service = createService({ window: true, keys: () => [process.execPath, '-e', 'setInterval(() => {}, 1000)'] });
    // Chosen from the first moment, so the chat need not ask.
    expect(service.status().resting).toBe('alpha/alpha.gguf');
    await service.ready;
    await vi.waitFor(() => expect(service.status()).toMatchObject({ state: 'running', modelId: 'alpha/alpha.gguf', resting: null }), { timeout: 10_000 });
    rmSync(join(home, 'models/alpha'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    service.close();
    service = createService({ window: true, keys: () => [process.execPath, '-e', 'setInterval(() => {}, 1000)'] });
    await service.ready;
    await pause(200);
    expect(service.status()).toMatchObject({ state: 'stopped', modelId: null, resting: null });
  });

  it('ends the loading with its reason, whatever fails before the engine runs, and loads the next one', async () => {
    await start({});
    mkdirSync(join(home, 'models/TinyASR'));
    writeFileSync(join(home, 'models/TinyASR/gu-bn.tzf.gz'), gzipSync('x'));
    // The part that runs it is not there.
    vi.stubEnv('APP_TINY', '');
    const load = async (id: string) => {
      const answer = { text: '', headersSent: false, writeHead() { return this; }, end(text: string) { this.text = text; } };
      await service.handle(Object.assign(Readable.from([Buffer.from(JSON.stringify([id]))]), { url: '/call/load', method: 'POST', headers: { host: '127.0.0.1:1', 'content-type': 'application/json' } }) as never, answer as never);
      return JSON.parse(answer.text).error?.message ?? 'loaded';
    };
    expect(await load('TinyASR/gu-bn.tzf.gz')).toContain('The part of Lomodo that runs TinyASR is missing.');
    expect(service.status()).toMatchObject({ state: 'failed', modelId: null, error: expect.stringContaining('TinyASR is missing') });
    expect(await load('alpha/alpha.gguf')).toBe('loaded');
    expect(service.status()).toMatchObject({ state: 'running', modelId: 'alpha/alpha.gguf' });
    expect(service.status().error).toBeUndefined();
  });

  it('asks the window for the folder of a skill', async () => {
    const pick = async (from: Service) => {
      const answer = { text: '', headersSent: false, writeHead() { return this; }, end(text: string) { this.text = text; } };
      const request = Object.assign(Readable.from([Buffer.from('[]')]), { url: '/call/pickSkill', method: 'POST', headers: { host: '127.0.0.1:1', 'content-type': 'application/json' } });
      await from.handle(request as never, answer as never);
      return JSON.parse(answer.text);
    };
    await start({});
    expect(await pick(service)).toEqual({ result: 'browser' });
    service.close();
    const folder = join(home, 'boat-check');
    mkdirSync(folder);
    writeFileSync(join(folder, 'SKILL.md'), '---\nname: boat-check\ndescription: Checks boats.\n---\nLook.');
    const answers = [folder, '', '?'];
    service = createService({ onFolder: () => setTimeout(() => service.chosen(answers.shift()!), 5) });
    await service.ready;
    expect(await pick(service)).toMatchObject({ result: { name: 'boat-check' } });
    expect(await pick(service)).toEqual({ result: null });
    expect(await pick(service)).toEqual({ result: 'browser' });
  });

  it('wakes a model that nobody used for a while', async () => {
    // Also when requests may not change the model.
    await start({ idleMinutes: 0.01, autoLoad: false });
    await service.load(service.models().find((m) => m.id.startsWith('alpha'))!.id);
    const asleep = () => vi.waitFor(() => expect(service.status()).toMatchObject({ state: 'stopped', modelId: null, resting: 'alpha/alpha.gguf' }), { timeout: 8000, interval: 50 });
    await asleep();
    // While it wakes it is always known which model that is.
    const seen = new Set<string | null>();
    const watch = setInterval(() => { const { modelId, resting } = service.status(); seen.add(modelId ?? resting); }, 1);
    // Without a name the last model answers, and all who ask at once wait for the same load.
    const ask = () => fetch(`http://127.0.0.1:${PORT}/v1/chat/completions`, { method: 'POST', headers: { Authorization: 'Bearer sk-auto' }, body: '{"messages":[{"role":"user","content":"Hi"}]}' }).then((r) => r.status);
    expect(await Promise.all([ask(), ask(), ask()])).toEqual([200, 200, 200]);
    expect([loaded(), service.status().resting]).toEqual(['alpha', null]);
    clearInterval(watch);
    expect([...seen]).toEqual(['alpha/alpha.gguf']);
    await asleep();
    expect((await chat('alpha')).choices[0]!.message.content).toBeTruthy();
    await asleep();
    await expect(chat('beta')).rejects.toMatchObject({ code: 'model_not_loaded' });
    await expect(chat('gpt-9')).rejects.toMatchObject({ status: 404 });
    expect(loaded()).toBeNull();
  }, 40_000);

  describe('with the setting on', () => {
    beforeEach(() => start());

    it('loads it, and the list shows all models with the loaded one first', async () => {
      const list = async () => (await client.models.list()).data.map((m) => [m.id, (m as any).status.value]);
      expect((await list()).every(([, state]) => state === 'unloaded')).toBe(true);
      expect((await chat('beta')).choices[0]!.message.content).toContain('reply');
      expect(loaded()).toBe('beta');
      expect((await list())[0]).toEqual(['beta', 'loaded']);
      expect(await list()).toHaveLength(6);
      expect(await client.models.retrieve('judge')).toMatchObject({ id: 'judge', architecture: { output_modalities: ['decisions'] }, status: { value: 'unloaded' } });
      expect(loaded()).toBe('beta');
      // Every kind of call, by any of the names.
      await client.embeddings.create({ model: 'Words', input: 'x' });
      expect(loaded()).toBe('words');
      await client.responses.create({ model: 'alpha/alpha.gguf', input: 'x' });
      expect(loaded()).toBe('alpha');
    }, 20_000);

    it('loads once for many requests at the same time, and serves two models in turn', async () => {
      await Promise.all([chat('alpha'), chat('alpha'), chat('beta'), chat('alpha'), chat('beta')]);
      expect(loaded()).toBe('beta');
    }, 20_000);

    it('waits until an answer in progress is done', async () => {
      const long = await client.chat.completions.create({ model: 'alpha', stream: true, messages: [{ role: 'user', content: 'long' }] });
      const other = chat('beta');
      await pause(600);
      expect(loaded()).toBe('alpha');
      long.controller.abort();
      await other;
      expect(loaded()).toBe('beta');
    }, 20_000);

    it('joins a load that a person began, and leaves an unknown name alone', async () => {
      const mine = service.load('alpha/alpha.gguf');
      await Promise.all([chat('alpha'), mine]);
      await expect(chat('gpt-4o')).rejects.toMatchObject({ status: 404, code: 'model_not_found' });
      expect(loaded()).toBe('alpha');
    }, 20_000);

    it('says why a model could not be loaded, and works again after that', async () => {
      await expect(chat('gpt-4o')).rejects.toMatchObject({ status: 404 });
      await expect(client.chat.completions.create({ model: '', messages: [] })).rejects.toMatchObject({ status: 503, code: 'model_not_loaded', message: expect.stringContaining("Name one of your models as 'model'") });
      await expect(chat('broken')).rejects.toMatchObject({ status: 503, code: 'out_of_memory' });
      await chat('alpha');
      expect(loaded()).toBe('alpha');
    }, 20_000);

    it('answers typed questions, and sends other calls to the right place', async () => {
      const state = 'A question about billing.';
      const questions = { team: { type: 'choice', instructions: 'Who?', criteria: { shipping: null, billing: null } }, angry: { type: 'noul', instructions: 'Angry?' } };
      expect(await decide({ model: 'judge', state, questions })).toMatchObject({ status: 200, model: 'judge', answers: { team: { choice: 'billing' }, angry: { noul: 0.9 } }, usage: { input_tokens: 42 } });
      expect(loaded()).toBe('judge');
      // The whole text must fit in one step, so the step is as long as the context.
      expect(await decide({ state: 'x'.repeat(5000), questions })).toMatchObject({ status: 400, error: { code: 'context_length_exceeded', param: 'state', message: expect.stringContaining('at most 4096') } });
      expect(await decide({ state })).toMatchObject({ status: 400, error: { message: '"questions" must be a non-empty object' } });
      expect(await decide({ state, questions, files: ['data:image/png;base64,AA=='] })).toMatchObject({ status: 400, error: { code: 'files_not_supported' } });
      expect(await decide({ state, questions, assets: { a: { type: 'image' } } })).toMatchObject({ status: 400, error: { code: 'assets_not_supported' } });
      await expect(chat('judge')).rejects.toMatchObject({ status: 400, code: 'chat_not_supported', message: expect.stringContaining('/v1/systemone') });
      expect(await decide({ state, questions, files: ['data:image/png;base64,AA=='] }, '?model=eyes')).toMatchObject({ status: 200, model: 'eyes' });
      expect(await decide({ model: 'alpha', state, questions })).toMatchObject({ status: 400, error: { code: 'decisions_not_supported' } });
      expect(((await client.models.list()) as any).body.models).toMatchObject([{ name: 'eyes' }, { name: 'judge' }]);
    }, 20_000);
  });

  it('refuses with the setting off, and lists only the loaded one', async () => {
    await start({ autoLoad: false });
    expect((await client.models.list()).data).toEqual([]);
    await expect(chat('alpha')).rejects.toMatchObject({ status: 503, code: 'model_not_loaded' });
    await service.load('alpha/alpha.gguf');
    await expect(chat('beta')).rejects.toMatchObject({ status: 400, code: 'model_not_loaded' });
    expect((await client.models.list()).data.map((m) => m.id)).toEqual(['alpha']);
  }, 20_000);
});

it('changes the old first value of the timeout once, and keeps a chosen one', () => {
  const home = mkdtempSync(join(tmpdir(), 'app-idle-'));
  const file = join(home, 'app.db');
  const open = <T>(use: (store: Store) => T) => { const store = new Store(file, { folder: home }); try { return use(store); } finally { store.close(); } };
  const old = (minutes: number) => { const db = new DatabaseSync(file); db.exec(`PRAGMA user_version = 0; UPDATE settings SET value = '${minutes}' WHERE name = 'idleMinutes'`); db.close(); };
  expect(open((s) => s.settings().idleMinutes)).toBe(5);
  old(10);
  expect(open((s) => s.settings().idleMinutes)).toBe(5);
  old(30);
  expect(open((s) => s.settings().idleMinutes)).toBe(30);
  // Chosen after the change, 10 stays 10.
  open((s) => s.saveSettings({ ...s.settings(), idleMinutes: 10 }));
  expect(open((s) => s.settings().idleMinutes)).toBe(10);
  rmSync(home, { recursive: true, force: true });
});
