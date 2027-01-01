// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { engineFacts, memoryOf } from '../../bridge/engine/facts.ts';
import { PICTURES, PictureProgram } from '../../bridge/media/program.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { Engine, explain, openable } from '../../bridge/engine/engine.ts';
import { Gateway } from '../../bridge/api/gateway.ts';
import { parseGguf } from '../../bridge/models/gguf.ts';
import { Library, quantOf } from '../../bridge/models/library.ts';
import { createService, folders, isOwnPage } from '../../bridge/service.ts';
import { Setup } from '../../bridge/engine/setup.ts';
import { Store, createKey } from '../../bridge/store.ts';
import { wavBytes } from '../../src/lib/wav.ts';
import { listedFor } from '../../bridge/models/supported.ts';
import { RELEASE, WHISPER } from '../../bridge/engine/builds.ts';
import { makeGguf, testDecider, testEars, testEmbedder, testHelper, testModel, testVoice, testVoiceHelper } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

let home: string;
const closers: (() => unknown)[] = [];
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'app-test-')); });
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('home folder', () => {
  it('has one subfolder per job', () => {
    folders(home);
    expect(readdirSync(home).sort()).toEqual(['box', 'data', 'engine', 'library', 'logs', 'models', 'skills']);
  });
});

describe('Store', () => {
  const open = () => { const store = new Store(join(home, 'app.db'), { folder: home }); closers.push(() => store.close()); return store; };

  it('keeps chats, settings and the API key after a restart', () => {
    const first = open();
    const { key } = first.settings();
    expect(key).toMatch(/^sk-[0-9a-f]{48}$/);
    first.saveSettings({ ...first.settings(), context: 4096 });
    const chat = { id: 'a', title: 'One', updated: 5, messages: [{ id: '1', role: 'user' as const, text: 'hé 🙂' }, { id: '2', role: 'assistant' as const, text: 'b' }] };
    first.saveChat(chat);
    first.saveChat({ ...chat, updated: 6, messages: chat.messages.slice(0, 1) });
    const second = open();
    expect(second.settings()).toMatchObject({ key, context: 4096 });
    expect(second.chat('a')).toEqual({ ...chat, updated: 6, messages: chat.messages.slice(0, 1) });
    second.renameChat('a', ' New name ');
    expect(second.chats().find((c) => c.id === 'a')).toMatchObject({ title: 'New name', updated: 6 });
    second.removeChat('a');
    expect(second.chats()).toEqual([]);
    expect(second.chat('a')).toBeNull();
  });
  it('starts empty, and refuses a bad port', () => {
    const store = open();
    expect(store.chats()).toEqual([]);
    expect(() => store.saveSettings({ ...store.settings(), port: 80 })).toThrow('port');
    expect(createKey()).not.toBe(createKey());
  });
});

describe('GGUF', () => {
  it('reads facts past a word list, and survives a cut file', () => {
    const data = testModel('Tiny');
    expect(parseGguf(data)).toMatchObject({ 'general.name': 'Tiny', 'llama.context_length': 32768, 'general.license': 'mit' });
    for (let end = 24; end < data.length; end += 7) expect(() => parseGguf(data.subarray(0, end))).not.toThrow();
    expect(() => parseGguf(Buffer.from('nope, not a model file'))).toThrow('n’t a GGUF');
  });
  it.each([['Qwen3.5-4B-Q4_K_M.gguf', 'Q4_K_M'], ['a-UD-IQ2_XXS.gguf', 'UD-IQ2_XXS'], ['a.f16.gguf', 'F16'], ['plain.gguf', '']])(
    'finds the compression in %s', (name, quant) => expect(quantOf(name)).toBe(quant));
});

describe('Library', () => {
  const library = (hub = 'http://127.0.0.1:9') => { const l = new Library(() => join(home, 'models'), () => {}, hub); closers.push(() => l.close()); return l; };
  const add = (path: string, data = testModel(path)) => { const file = join(home, 'models', path); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, data); return file; };

  it('lists real models only, and pairs the image file', () => {
    const l = library();
    expect(l.models()).toEqual([]);
    add('good/m-Q4_K_M.gguf');
    add('good/mmproj-m.gguf');
    add('bad/broken.gguf', Buffer.from('not a model'));
    writeFileSync(`${add('part/p.gguf')}.base`, '1');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(l.models()).toMatchObject([{ id: 'good/m-Q4_K_M.gguf', vision: true, thinking: true, contextMax: 32768, quant: 'Q4_K_M', licence: 'mit' }]);
    l.remove('good/m-Q4_K_M.gguf');
    expect(existsSync(join(home, 'models', 'good'))).toBe(false);
    expect(() => l.remove('../outside.gguf')).toThrow('no longer');
  });

  it('knows what a model can see, hear and say', () => {
    const l = library();
    for (const [name, abilities] of [['eyes', ['vision']], ['ears', ['audio']], ['omni', ['vision', 'audio', 'gen_audio']], ['old', []]] as const) {
      add(`${name}/m.gguf`, testModel(name));
      add(`${name}/mmproj.gguf`, testHelper([...abilities]));
    }
    expect(Object.fromEntries(l.models().map((m) => [m.name, [m.vision, m.audioIn, m.audioOut]]))).toEqual({
      eyes: [true, false, false], ears: [false, true, false], omni: [true, true, true], old: [true, false, false],
    });
  });

  it('tells embedding models and rerankers from chat models', () => {
    const l = library();
    add('chat/m.gguf', testModel('chat'));
    for (const pooling of [1, 2, 3, 4]) add(`p${pooling}/m.gguf`, testEmbedder(`p${pooling}`, pooling));
    add('old/m.gguf', testEmbedder('old reranker', 0, { 'bert.attention.causal': false }));
    expect(Object.fromEntries(l.models().map((m) => [m.name, [m.embeds, m.pooling, m.thinking]]))).toEqual({
      chat: [false, 0, true], p1: [true, 1, false], p2: [true, 2, false], p3: [true, 3, false], p4: [false, 4, true], 'old reranker': [false, 4, true],
    });
  });

  it('knows decision models, also those built like a reranker, a speech or a chat model', () => {
    const l = library();
    add('laya/m.gguf', testDecider('laya', 'laya', { 'llama.attention.causal': false }));
    add('d1/m.gguf', testDecider('d1', 'lfm2-d1-omni'));
    add('d1/mmproj.gguf', testHelper(['vision', 'audio']));
    add('both/m.gguf', testDecider('both', 'granite-switch'));
    expect(Object.fromEntries(l.models().map((m) => [m.name, [m.decides, m.chats, m.embeds, m.transcribes, m.vision, m.thinking]]))).toEqual({
      laya: [true, false, false, false, false, false], d1: [true, false, false, false, true, false], both: [true, true, false, false, false, true],
    });
  });

  it('gives short names that stay, and takes others', () => {
    const l = library();
    add('one/Tiny-2B-Q8_0.gguf');
    const shorts = () => Object.fromEntries(l.models().map((m) => [m.id.split('/')[0], m.short]));
    expect(shorts()).toEqual({ one: 'tiny' });
    add('a/Tiny-9B-Q8_0.gguf');
    expect(shorts()).toEqual({ one: 'tiny', a: 'tiny-9b' });
    l.rename('a/Tiny-9B-Q8_0.gguf', ' My Big One! ');
    expect(shorts()).toEqual({ one: 'tiny', a: 'my-big-one' });
    expect(() => l.rename('one/Tiny-2B-Q8_0.gguf', 'my big one')).toThrow('already has the name');
    l.rename('a/Tiny-9B-Q8_0.gguf', '');
    expect(shorts()).toEqual({ one: 'tiny', a: 'tiny-9b' });
  });

  it('downloads in pieces, resumes, and checks the result', async () => {
    const data = Buffer.concat([testModel('Large'), randomBytes(33_000_000)]);
    const hub = await startHub('maker/Large-GGUF', [{ path: 'Large-Q8_0.gguf', data }]);
    closers.push(hub.close);
    const l = library(hub.url);
    expect(await l.search('large')).toEqual([{ id: 'maker/Large-GGUF', name: 'Large', publisher: 'maker', downloads: 12345 }]);
    const file = join(home, 'models', 'Large-GGUF', 'Large-Q8_0.gguf');
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(`${file}.part0`, data.subarray(0, 1000));
    await l.download('maker/Large-GGUF', 'Large-Q8_0.gguf', true);
    await vi.waitFor(() => expect(l.downloads()[0]?.state).toBe('done'), 15_000);
    expect(l.downloads()[0]).toMatchObject({ done: data.length, total: data.length, modelId: 'Large-GGUF/Large-Q8_0.gguf' });
    expect(l.models()[0]!.id).toBe(l.downloads()[0]!.modelId);
    l.cancel(l.downloads()[0]!.id);
    expect(l.downloads()).toEqual([]);
    expect(readFileSync(file).equals(data)).toBe(true);
    expect(readdirSync(join(file, '..'))).toEqual(['Large-Q8_0.gguf']);
    expect(hub.requests.filter((r) => r.includes('bytes=') && !/bytes=0-(32767|262143)$/.test(r))).toHaveLength(6);
    expect(hub.requests.some((r) => r.includes('bytes=1000-'))).toBe(true);
  }, 20_000);

  it('says before a download that the disk has no room', async () => {
    const hub = await startHub('maker/Full-GGUF', [{ path: 'Full-Q4_0.gguf', data: testModel('Full', 4000) }]);
    closers.push(() => hub.close());
    const l = new Library(() => home, () => {}, hub.url, 6, undefined, () => 5000);
    await l.download('maker/Full-GGUF', 'Full-Q4_0.gguf', false);
    await vi.waitFor(() => expect(l.downloads()[0]).toMatchObject({ state: 'failed', error: expect.stringMatching(/^There isn’t enough room on \w:/) }));
  });

  it('deletes a damaged download and says so', async () => {
    const hub = await startHub('maker/Bad', [{ path: 'b-Q4_0.gguf', data: testModel('Bad'), sha: '00' }]);
    closers.push(hub.close);
    const l = library(hub.url);
    await l.download('maker/Bad', 'b-Q4_0.gguf', false);
    await vi.waitFor(() => expect(l.downloads()[0]).toMatchObject({ state: 'failed', error: expect.stringContaining('damaged') }));
    expect(l.models()).toEqual([]);
    l.cancel(l.downloads()[0]!.id);
    expect(l.downloads()).toEqual([]);
  });

  it('prefers the 8-bit image file, else the smallest', async () => {
    const eyes = ['F16', 'Q4_0', 'Q8_0'].map((q, i) => ({ path: `mmproj-m-${q}.gguf`, data: testHelper(['vision']), size: [900, 200, 500][i]!, sha: '00' }));
    for (const [files, best] of [[eyes, 'Q8_0'], [eyes.slice(0, 2), 'Q4_0']] as const) {
      const hub = await startHub('maker/Eyes', [{ path: 'm-Q4_K_M.gguf', data: testModel('Eyes'), size: 9, sha: '00' }, ...files]);
      closers.push(hub.close);
      expect((await library(hub.url).repoFiles('maker/Eyes')).helper?.quant).toBe(best);
    }
  });

  it('only offers what the engine can run', async () => {
    const ears = testHelper(['audio']);
    const speech = 'automatic-speech-recognition';
    const files = (main: Buffer, helper?: Buffer) => [{ path: 'm-Q8_0.gguf', data: main }, ...(helper ? [{ path: 'mmproj-m-Q8_0.gguf', data: helper }] : [])];
    const hub = await startHub('a/Chat-GGUF', files(testModel('Chat')), 0, [
      { id: 'a/Ears-GGUF', kind: 'qwen3vl', task: speech, files: files(testEars('Ears'), ears) },
      { id: 'a/Listed-as-helper', kind: 'clip', files: files(testModel('x'), ears) },
      { id: 'a/Bert', kind: 'bert', task: 'feature-extraction', files: files(testEmbedder('Bert')) },
      // Made for other programs, or not a model that this app has a page for.
      { id: 'b/Whisper', kind: 'whisper', task: speech, files: files(makeGguf({ 'general.architecture': 'whisper' })) },
      { id: 'b/Deaf', kind: 'qwen3vl', task: speech, files: files(testEars('Deaf')) },
      { id: 'b/Foreign-helper', kind: 'qwen3vl', task: speech, files: files(testEars('x'), makeGguf({ 'general.architecture': 'pee' })) },
      { id: 'b/New-helper', kind: 'qwen3vl', task: speech, files: files(testEars('x'), testHelper(['audio'], { 'clip.projector_type': 'future' })) },
      { id: 'b/Unknown', files: files(makeGguf({ 'general.architecture': 'audiocpp' })) },
      { id: 'b/Voice', kind: 'qwen3', task: 'text-to-speech', files: files(testModel('x')) },
      // Voices of other programs are more popular. They must not push out the one that runs here.
      ...Array.from({ length: 70 }, (_, i) => ({ id: `b/Other-voice-${i}`, kind: i % 2 ? 'audiocpp' : 'qwen3', task: 'text-to-speech', files: files(testModel('x')) })),
      { id: 'b/Other-sound', kind: 'qwen3', task: 'text-to-speech', files: files(testModel('x'), ears) },
      { id: 'a/Speaker-GGUF', kind: 'kokoro', task: 'text-to-speech', files: files(testVoice('Speaker'), testVoiceHelper()) },
      { id: 'a/Decider', kind: 'llama', task: 'text-classification', tags: ['decision-model'], files: files(testDecider('D', 'laya')) },
      { id: 'b/Unknown-decider', kind: 'llama', task: 'text-generation', tags: ['decision-model'], files: files(testDecider('U', 'decision2')) },
      { id: 'b/tiny-for-testing-GGUF', kind: 'llama', task: 'text-generation', files: files(testModel('x')) },
      // Its files are in a folder, which the list of sizes does not show.
      { id: 'b/In-folders', kind: 'qwen3vl', task: speech, files: files(testEars('x'), ears).map((f) => ({ ...f, path: `gguf/${f.path}` })) },
      { id: 'b/Eyes-only', kind: 'qwen3vl', task: speech, files: files(testEars('x'), testHelper(['vision'])) },
      { id: 'b/Gone', files: [{ path: 'm.gguf', size: 9 }] },
      { id: 'b/Mixed', kind: 'llama', files: [...files(testModel('x')), { path: 'mtp-m-Q8_0.gguf', data: makeGguf({ 'general.architecture': 'gemma4-assistant' }) }, { path: 'rank.gguf', data: testEmbedder('r', 4) }] },
    ]);
    closers.push(hub.close);
    const l = library(hub.url);
    const names = async (...args: Parameters<typeof l.search>) => (await l.search(...args)).map((r) => r.name);
    expect(await names('')).toEqual(['Chat', 'Ears', 'Listed-as-helper', 'Bert', 'Speaker', 'Decider', 'Mixed']);
    expect(await l.search('', 'speech')).toMatchObject([{ name: 'Ears', kind: 'speech' }]);
    expect(await names('', 'embeddings')).toEqual(['Bert']);
    expect(await l.search('', 'voices')).toMatchObject([{ name: 'Speaker', kind: 'voices' }]);
    expect(await names('speaker', 'voices')).toEqual(['Speaker']);
    expect(await names('for-testing')).toEqual(['tiny-for-testing']);
    expect(await l.search('', 'decisions')).toMatchObject([{ name: 'Decider', kind: 'decisions' }]);
    expect((await l.repoFiles('b/Mixed')).files.map((f) => f.path)).toEqual(['m-Q8_0.gguf']);
    for (const id of ['b/In-folders', 'b/Eyes-only', 'b/Whisper', 'b/Deaf', 'b/Foreign-helper', 'b/New-helper', 'b/Unknown', 'b/Unknown-decider']) {
      expect((await l.repoFiles(id)).files, id).toEqual([]);
      await expect(l.download(id, 'm-Q8_0.gguf', true)).rejects.toThrow('can’t run here');
    }
    // The sound file comes along, also when nobody asks for it.
    expect(await l.repoFiles('a/Ears-GGUF')).toMatchObject({ transcribes: true, helper: { audioIn: true, vision: false } });
    await l.download('a/Ears-GGUF', 'm-Q8_0.gguf', false);
    await vi.waitFor(() => expect(l.models()).toMatchObject([{ name: 'Ears', transcribes: true, audioIn: true, vision: false, thinking: false }]));
  });
  it('says how large models are, leaves out what does not fit, and patches for other models', async () => {
    const file = [{ path: 'm-Q4_K_M.gguf', data: testModel('x') }];
    const hub = await startHub('a/Small-2B-GGUF', [...file, { path: 'm-LoRA.gguf', data: testModel('x') }, { path: 'patch-F16.gguf', data: makeGguf({ 'general.architecture': 'llama', 'general.type': 'adapter' }) }], 0, [
      // The page describes a small extra file, so the name tells.
      { id: 'a/Big-35B-A3B-GGUF', kind: 'llama', parameters: 27_000_000, updated: '2026-12-02T10:00:00Z', files: file },
      { id: 'a/Gem-E2B-GGUF', kind: 'llama', parameters: 4_600_000_000, updated: '2026-12-01T10:00:00Z', files: file },
      { id: 'a/Only-LoRA-GGUF', kind: 'llama', files: [{ path: 'x-lora-r2-F16.gguf', data: testModel('x') }] },
    ]);
    closers.push(hub.close);
    const l = library(hub.url);
    expect((await l.search('')).map((r) => [r.name, r.parameters])).toEqual([['Small-2B', 2e9], ['Big-35B-A3B', 35e9], ['Gem-E2B', 4.6e9]]);
    expect((await l.search('', undefined, { room: (bytes) => bytes < 5e9 })).map((r) => r.name)).toEqual(['Small-2B', 'Gem-E2B']);
    expect((await l.search('', undefined, { sort: 'updated' })).map((r) => r.name)).toEqual(['Big-35B-A3B', 'Gem-E2B', 'Small-2B']);
    expect(hub.requests.some((r) => r.includes('sort=lastModified'))).toBe(true);
    expect((await l.repoFiles('a/Small-2B-GGUF')).files.map((f) => f.path)).toEqual(['m-Q4_K_M.gguf']);
  });
  it('knows the model types of the engine in the installer', () => expect(listedFor, 'run node scripts/supported.mjs').toBe(RELEASE));

  it('downloads a file once, however often somebody presses', async () => {
    const hub = await startHub('maker/Tiny-GGUF', [{ path: 'Tiny-Q8_0.gguf', data: testModel('Tiny', 900_000) }], 60);
    closers.push(() => hub.close());
    const own = new Library(() => home, () => {}, hub.url);
    await Promise.all([1, 2, 3, 4].map(() => own.download('maker/Tiny-GGUF', 'Tiny-Q8_0.gguf', false)));
    expect(own.downloads()).toHaveLength(1);
    await vi.waitFor(() => expect(own.downloads()[0]).toMatchObject({ state: 'done' }), { timeout: 10_000 });
    expect(readdirSync(join(home, 'Tiny-GGUF'))).toEqual(['Tiny-Q8_0.gguf']);
    // After a failed question it can be tried again.
    await expect(own.download('maker/Tiny-GGUF', 'gone.gguf', false)).rejects.toThrow();
    await expect(own.download('maker/Tiny-GGUF', 'gone.gguf', false)).rejects.toThrow();
    expect(() => own.rename(own.models()[0]!.id, 'મારું મોડેલ')).toThrow('letters a to z');
  });
  it('refuses names that leave the model folder', async () => {
    await expect(library().repoFiles('maker/..')).rejects.toThrow('n’t a Hugging Face');
    await expect(library().search('x')).rejects.toThrow('Can’t reach');
  });
});

const setup = (port: number) => {
  vi.stubEnv('ENGINE_COMMAND', JSON.stringify([process.execPath, join(import.meta.dirname, '../fixtures/engine.mjs')]));
  vi.stubEnv('GPU_INFO', 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92');
  let settings = { port, network: false, key: 'sk-test', folder: '', context: 4096, idleMinutes: 10, runOn: 'auto' as 'auto' | 'gpu' | 'cpu', thinkTokens: 1024, efforts: {}, hearing: 'normal' as const, microphone: '', thinkingSound: 'bells' as const, callThinks: false, callMusic: true, captions: true, callPace: 1, windowsVoice: '', voice: 'male', readAloud: false, theme: 'system' as const, accent: 'green', iconAccent: '', cliAccent: '', tint: 'normal' as const, textSize: 'medium' as const, chatWidth: 'narrow' as const, font: 'atkinson' as const, contrast: false, messageStyle: 'standard' as const, times: false, userName: 'User', startModel: '', sidebar: true, dictation: false, dictationKeys: 'ctrl+win' as const, dictationModel: '', dictationLanguage: '', startup: false, apiStart: true, welcomed: true, chatTools: [], toolsAsk: true, autoLoad: false, tray: false, learn: true, season: true, updates: true };
  const store = new Store(join(home, 'api.db'), { folder: home });
  closers.push(() => store.close());
  const engine = new Engine(() => home, home, join(home, 'engine.log'), () => settings, new Gateway(store, () => settings.key, () => [model('good'), model('spare')]), () => {});
  closers.push(() => engine.stop().then(() => engine.gateway.close()));
  const model = (name: string) => ({ id: name, name, short: name, chats: true, transcribes: false, whisper: false, decides: false, decision: '', added: 0, file: `${name}.gguf`, visionFile: null, kind: '', pooling: 0, embeds: false, bytes: 1, quant: '', contextMax: 0, vision: false, audioIn: true, audioOut: true, thinking: false, licence: '' });
  return { engine, model, store, change: (more: Partial<typeof settings>) => { settings = { ...settings, ...more }; } };
};

describe('Service', () => {
  it('loads a model only after engines from before are stopped', async () => {
    setup(18439);
    vi.stubEnv('APP_HOME', home);
    const { data, models } = folders(home);
    writeFileSync(join(models, 'm-Q8_0.gguf'), testModel('Quick'));
    const store = new Store(join(data, 'app.db'), { folder: models });
    store.saveSettings({ ...store.settings(), port: 18439 });
    store.close();
    const steps: string[] = [];
    // Finding the right engine asks the graphics driver, which takes a moment.
    const slow = vi.spyOn(Setup.prototype, 'start').mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 300)));
    const clean = vi.spyOn(Engine.prototype, 'clearLeftover').mockImplementation(async () => void steps.push('clean'));
    closers.push(() => { slow.mockRestore(); clean.mockRestore(); });
    const service = createService({ onStatus: ({ state }) => { if (state === 'loading') steps.push('load'); } });
    closers.push(() => service.close());
    await service.load(service.models()[0]!.id);
    expect(service.status().state).toBe('running');
    expect([...new Set(steps)]).toEqual(['clean', 'load']);
  });
});

/** The model that other apps see. */
const loaded = async (engine: Engine) => (await (await engine.tryApi({ method: 'GET', path: '/v1/models' })).json()).data[0].id;

describe('Engine', () => {

  it('keeps a model that is needed for dictation, and lets no other one in while somebody speaks', async () => {
    const { engine, model, change } = setup(18438);
    await engine.start();
    await engine.load(model('good'));
    let speaking = true;
    engine.keeps = (id) => id === 'good';
    engine.held = (id = '') => (speaking && !engine.keeps(id) ? 'You are dictating now.' : '');
    await expect(engine.load(model('spare'))).rejects.toThrow('You are dictating now.');
    await engine.load(model('good'));
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'good' });
    // Nobody used it for long, but it stays.
    change({ idleMinutes: 1 });
    engine.gateway.turns.last = Date.now() - 120_000;
    await engine.guard();
    expect(engine.status.modelId).toBe('good');
    speaking = false;
    engine.keeps = () => false;
    engine.gateway.turns.last = Date.now() - 120_000;
    await engine.guard();
    expect(engine.status).toMatchObject({ modelId: null, resting: 'good' });
  });
  it('loads, reports stale settings, and unloads', async () => {
    const { engine, model, change } = setup(18431);
    await engine.start();
    expect(engine.status).toMatchObject({ engine: `llama.cpp 9.9.9 (b999), whisper.cpp ${WHISPER.version}`, device: 'RTX 3050 Ti', gpuLoad: 92, memoryTotal: 4096 * 1024 ** 2 });
    await engine.load(model('good'));
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'good' });
    expect(engine.status.ramUsed).toBeGreaterThan(0);
    expect(await (await engine.tryApi({ method: 'POST', path: '/v1/responses', body: '{"input":"x"}' })).text()).toContain('Responses:');
    change({ key: 'sk-new' });
    engine.settingsChanged();
    expect(engine.status).toMatchObject({ state: 'running', stale: false });
    expect(await loaded(engine)).toBe('good');
    change({ context: 8192 });
    engine.settingsChanged();
    expect(engine.status.stale).toBe(true);
    await engine.stop();
    expect(engine.status).toMatchObject({ state: 'stopped', modelId: null });
    expect(existsSync(join(home, 'engine.pid'))).toBe(false);
    // The address keeps answering, so other apps learn why.
    expect(await (await fetch('http://127.0.0.1:18431/v1/models', { headers: { Authorization: 'Bearer sk-new' } })).json()).toEqual({ object: 'list', data: [] });
    await engine.close();
    await vi.waitFor(() => expect(fetch('http://127.0.0.1:18431/health')).rejects.toThrow());
  });
  it('gives the reason when a model does not fit', async () => {
    const { engine, model } = setup(18432);
    await expect(engine.load(model('broken'))).rejects.toThrow('not enough memory');
    expect(engine.status).toMatchObject({ state: 'failed', modelId: null });
  });
  it('treats unloading during a load as normal', async () => {
    const { engine, model } = setup(18433);
    const loading = engine.load(model('slow'));
    await vi.waitFor(() => expect(existsSync(join(home, 'engine.pid'))).toBe(true));
    await engine.stop();
    await expect(loading).resolves.toBeUndefined();
    expect(engine.status.state).toBe('stopped');
  });
  it('runs one engine at a time, and the last choice wins', async () => {
    const { engine, model } = setup(18437);
    const seen = new Set<string>();
    const pid = () => { try { seen.add(readFileSync(join(home, 'engine.pid'), 'utf8')); } catch { /* None now. */ } };
    const watch = setInterval(pid, 2);
    await Promise.all(['one', 'slow', 'two', 'three'].map((name) => engine.load(model(name))));
    clearInterval(watch);
    pid();
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'three' });
    expect(await loaded(engine)).toBe('three');
    const alive = [...seen].filter((id) => { try { process.kill(Number(id), 0); return true; } catch { return false; } });
    expect(alive).toEqual([readFileSync(join(home, 'engine.pid'), 'utf8')]);
  });
  it('starts an embedding model with room for whole texts, and refuses a reranker', async () => {
    const { engine, model } = setup(18461);
    const started = async (more: object) => { await engine.load({ ...model('e'), embeds: true, ...more }); return (await engine.embed(['args'])).vectors.length; };
    expect(await started({ pooling: 1, contextMax: 2048 })).toBe(1);
    expect((await (await engine.tryApi({ method: 'POST', path: '/v1/embeddings', body: '{"input":"x"}' })).json()).data[0].embedding).toHaveLength(26);
    await expect(engine.embed(['x'.repeat(2049)])).rejects.toThrow('One text has 2049 tokens, and this model reads at most 2048.');
    // Never longer than the context length in the settings, which is 4096 here.
    expect(await started({ pooling: 3, contextMax: 32768 })).toBe(1);
    await expect(engine.embed(['x'.repeat(4097)])).rejects.toThrow('at most 4096');
    await expect(engine.load({ ...model('sorter'), pooling: 4 })).rejects.toThrow('only sorts search results');
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'e' });
    await engine.load(model('chat'));
    await expect(engine.embed(['x'])).rejects.toThrow('cannot make embeddings');
  });
  it('counts the length of the context before it loads, and says which one fits', async () => {
    const { engine, model, change } = setup(18438);
    // A graphics card that is full.
    vi.stubEnv('GPU_INFO', 'Test, 1000, 1000, 0');
    await engine.start();
    engine.freeMemory = () => 4 * 1024 ** 3;
    // 1 GB for 8K tokens. The tests use a context of 4096.
    const wide = { ...model('wide'), bytes: 1024 ** 3, talk: { fixed: 0, each: 131_072 } };
    await engine.load(wide);
    expect(engine.status.modelId).toBe('wide');
    await engine.stop();
    engine.freeMemory = () => 2.6 * 1024 ** 3;
    await expect(engine.load(wide)).rejects.toThrow(/Not enough free memory for wide\. It needs about 3\.0 GB[^K]*$/);
    change({ context: 8192 });
    engine.freeMemory = () => 3.2 * 1024 ** 3;
    await expect(engine.load(wide)).rejects.toThrow('With a context length of 4K tokens in Settings it fits.');
  });
  it('runs a model where the person wants it: wherever it fits, only whole on the graphics card, or on the processor', async () => {
    const { engine, model, change } = setup(18497);
    await engine.measure();
    await engine.load(model('half'));
    expect(engine.status.runs).toEqual({ on: 'both', layers: [10, 33] });
    change({ runOn: 'cpu' });
    engine.settingsChanged();
    expect(engine.status.stale).toBe(true);
    await engine.load(model('half'));
    expect([engine.status.state, engine.status.stale, engine.status.runs, engine.status.onlyCpu]).toEqual(['running', false, { on: 'cpu' }, false]);
    change({ runOn: 'gpu' });
    await engine.load(model('good'));
    expect(engine.status.runs?.on).toBe('cuda');
    await expect(engine.load(model('half'))).rejects.toThrow('does not fit whole on the graphics card: 10 of its 33 layers do');
    expect(engine.status).toMatchObject({ state: 'failed', error: expect.stringContaining('Choose Automatic') });
    engine.status = { ...engine.status, memoryTotal: 0, memoryUsed: 0 };
    await expect(engine.load(model('good'))).rejects.toThrow('no graphics card');
  }, 40_000);
  it('refuses a model without enough memory', async () => {
    const { engine, model } = setup(18438);
    await engine.start();
    await engine.load(model('good'));
    // Never possible on this PC: the model in use stays.
    await expect(engine.load({ ...model('giant'), bytes: 1e13 })).rejects.toThrow('more memory than this PC has');
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'good' });
    // Possible, but not with what is free now. 3 GB of GPU memory is free.
    engine.freeMemory = () => 2 * 1024 ** 3;
    await expect(engine.load({ ...model('large'), bytes: 4 * 1024 ** 3 })).rejects.toThrow('It needs about 2.6 GB of free RAM, and 2.0 GB is free.');
    expect(engine.status).toMatchObject({ state: 'failed', modelId: null });
    await engine.load({ ...model('fits'), bytes: 2 * 1024 ** 3 });
    expect(engine.status.state).toBe('running');
  });
  it('unloads when the PC is almost out of memory, but not for a short dip', async () => {
    const { engine, model } = setup(18439);
    await engine.load(model('good'));
    const low = () => 100 * 1024 ** 2;
    engine.freeMemory = low;
    await engine.guard(); await engine.guard();
    engine.freeMemory = () => 4 * 1024 ** 3;
    await engine.guard();
    engine.freeMemory = low;
    await engine.guard(); await engine.guard();
    expect(engine.status.state).toBe('running');
    await engine.guard();
    expect(engine.status).toMatchObject({ state: 'failed', modelId: null });
    expect(engine.status.error).toContain('almost out of memory');
    expect(existsSync(join(home, 'engine.pid'))).toBe(false);
  });
  it('gives Whisper a path without the letters of the user name', () => {
    expect(openable('C:\\Users\\李雷\\.lomodo\\models\\whisper.cpp\\ggml-tiny.bin', 'C:\\Users\\李雷\\.lomodo\\engine\\b1\\llama')).toBe('..\\..\\..\\models\\whisper.cpp\\ggml-tiny.bin');
    expect(openable('C:\\Users\\Me\\a.bin', 'C:\\x')).toBe('C:\\Users\\Me\\a.bin');
  });
  it('explains a stop without a known reason', () => { expect(explain(['x', 'error: odd'])).toBe('The engine stopped. error: odd'); });
  it('says when the port is busy, and keeps the API where it was', async () => {
    const { engine, model, change } = setup(18434);
    const other = createServer().listen(18435, '127.0.0.1');
    closers.push(() => other.close());
    await engine.load(model('good'));
    await expect(engine.moveApi({ ...engine.settings(), port: 18435 })).rejects.toThrow('Another program');
    expect(await loaded(engine)).toBe('good');
    await engine.moveApi({ ...engine.settings(), port: 18436 });
    change({ port: 18436 });
    expect(await loaded(engine)).toBe('good');
    await engine.stop();
    change({ port: 18435 });
    await expect(engine.load(model('good'))).rejects.toThrow('Another program');
    expect(engine.status.state).toBe('failed');
  });
});

describe('Gateway', () => {
  const start = async (port: number) => {
    const kit = setup(port);
    await kit.engine.load(kit.model('good'));
    const call = (path: string, body?: unknown, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
      method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body) } : {}), ...init, headers: { Authorization: 'Bearer sk-test', ...init.headers },
    });
    const respond = async (body: object) => { const r = await call('/v1/responses', body); return { status: r.status, body: await r.json() }; };
    return { ...kit, call, respond };
  };
  const textOf = (body: any) => body.output.at(-1).content[0].text as string;

  it('continues a response over several turns, without old thinking', async () => {
    const { respond, store } = await start(18441);
    const one = (await respond({ input: 'My cat is Pixel 🐈' })).body;
    expect(one.previous_response_id).toBeNull();
    const two = (await respond({ input: 'Second', previous_response_id: one.id })).body;
    expect(two.previous_response_id).toBe(one.id);
    const three = textOf((await respond({ input: [{ role: 'user', content: 'Third' }], previous_response_id: two.id })).body);
    const sent = JSON.parse(three.replace('Responses: ', ''));
    expect(sent.map((i: any) => i.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(sent[0].content).toBe('My cat is Pixel 🐈');
    expect(three).not.toContain('hidden');
    // An older answer can be continued in a second direction.
    expect(textOf((await respond({ input: 'Other', previous_response_id: one.id })).body)).not.toContain('Second');
    expect(store.history(two.id)).toHaveLength(4);
  });

  it('continues a streamed response, and keeps the stream intact', async () => {
    const { call, respond } = await start(18442);
    const events = (await (await call('/v1/responses', { input: 'Streamed é🙂', stream: true })).text()).split('\n\n').filter(Boolean)
      .map((e) => JSON.parse(e.split('\ndata: ')[1]!));
    expect(events.map((e) => e.type)).toEqual(['response.created', 'response.output_text.delta', 'response.completed']);
    expect(textOf((await respond({ input: 'next', previous_response_id: events.at(-1).response.id })).body)).toContain('Streamed é🙂');
  });

  it('takes sound in the Responses API, and keeps it for the next turn', async () => {
    const { respond, store, engine } = await start(18448);
    engine.gateway.target!.hears = true;
    const sound = (input_audio: object) => ({ input: [{ role: 'user', content: [{ type: 'input_audio', input_audio }, { type: 'input_text', text: 'What is said?' }] }] });
    const one = (await respond(sound({ data: 'UklGRg==', format: 'wav' }))).body;
    expect(textOf(one)).toContain('"image_url":"data:audio/wav;base64,UklGRg=="},{"type":"input_text"');
    expect(JSON.stringify(store.history(one.id))).toContain('"input_audio"');
    expect(textOf((await respond({ input: 'Again', previous_response_id: one.id })).body)).toContain('data:audio/wav;base64,UklGRg==');
    expect(await respond(sound({ data: 'x', format: 'ogg' }))).toMatchObject({ status: 400, body: { error: { code: 'invalid_audio' } } });
    engine.gateway.target!.hears = false;
    expect(await respond(sound({ data: 'x', format: 'wav' }))).toMatchObject({ status: 400, body: { error: { code: 'audio_not_supported' } } });
  });

  it('reads, deletes and refuses responses like OpenAI does', async () => {
    const { call, respond } = await start(18443);
    const { body } = await respond({ input: 'a' });
    expect(await (await call(`/v1/responses/${body.id}`)).json()).toEqual(body);
    expect(await (await call(`/v1/responses/${body.id}`, undefined, { method: 'DELETE' })).json()).toEqual({ id: body.id, object: 'response', deleted: true });
    expect((await call(`/v1/responses/${body.id}`)).status).toBe(404);
    expect(await respond({ input: 'b', previous_response_id: body.id })).toMatchObject({ status: 400, body: { error: { code: 'previous_response_not_found', param: 'previous_response_id' } } });
    const unsaved = (await respond({ input: 'c', store: false })).body;
    expect((await respond({ input: 'd', previous_response_id: unsaved.id })).status).toBe(400);
    expect((await respond({ input: 5 })).status).toBe(400);
    expect((await call('/v1/responses', undefined, { method: 'POST', body: '{nope' })).status).toBe(400);
  });

  it('does not think when told so, not even with a JSON schema', async () => {
    const { call, respond } = await start(18464);
    const response_format = { type: 'json_schema', json_schema: { name: 'a', schema: {} } };
    const thought = async (body: object) => (await (await call('/v1/chat/completions', { messages: [{ role: 'user', content: 'x' }], response_format, ...body })).json()).choices[0].message.reasoning_content;
    expect([await thought({}), await thought({ chat_template_kwargs: { enable_thinking: false } }), await thought({ reasoning_effort: 'none' })]).toEqual(['Hm', undefined, undefined]);
    const { body } = await respond({ input: 'x', reasoning: { effort: 'none' }, text: { format: { type: 'json_schema' } } });
    expect(body.output.map((o: { type: string }) => o.type)).toEqual(['message']);
  });

  it('takes tools together with a JSON schema, whole and streamed', async () => {
    const { call } = await start(18465);
    const ask = async (content: string, stream: boolean) => (await call('/v1/chat/completions', { stream, messages: [{ role: 'user', content }], tools: [{ type: 'function', function: { name: 'look' } }], response_format: { type: 'json_schema', json_schema: { schema: {} } } })).text();
    for (const stream of [false, true]) {
      expect(await ask('use a tool', stream)).toMatch(/"look".*(tool_calls|DONE)/s);
      const plain = await ask('answer', stream);
      expect(plain).toContain('{\\"a\\":1}');
      expect(plain).not.toContain('Without a schema');
    }
  });

  it('works with the official OpenAI client', async () => {
    await start(18445);
    const client = new OpenAI({ baseURL: 'http://127.0.0.1:18445/v1', apiKey: 'sk-test', maxRetries: 0 });
    const one = await client.responses.create({ model: 'good', input: 'First', reasoning: { effort: 'none' } });
    expect(one.output.map((o) => o.type)).toEqual(['message']);
    let id = '';
    for await (const event of await client.responses.create({ model: 'good', input: 'Second', previous_response_id: one.id, stream: true })) {
      if (event.type === 'response.completed') id = event.response.id;
    }
    expect((await client.responses.create({ model: 'good', input: 'Third', previous_response_id: id })).output_text).toMatch(/First.*Second.*Third/);
    expect((await client.responses.retrieve(id)).previous_response_id).toBe(one.id);
    await client.responses.delete(id);
    await expect(client.responses.create({ model: 'good', input: 'x', previous_response_id: id })).rejects.toMatchObject({ status: 400, code: 'previous_response_not_found' });
    expect((await client.models.list()).data.map((m) => m.id)).toEqual(['good']);
    await expect(new OpenAI({ baseURL: client.baseURL, apiKey: 'no', maxRetries: 0 }).models.list()).rejects.toBeInstanceOf(OpenAI.AuthenticationError);
  });

  it('speaks and listens, and accepts the voice names of OpenAI', async () => {
    const { call, engine } = await start(18446);
    expect(engine.status.voices).toEqual(['female', 'male']);
    const said = async (body: object) => { const r = await call('/v1/audio/speech', { model: 'good', input: 'Hi', ...body }); return [r.status, (await r.arrayBuffer()).byteLength > 1000]; };
    expect(await said({ voice: 'alloy' })).toEqual([200, true]);
    expect(await said({ voice: 'male' })).toEqual([200, true]);
    expect((await said({ voice: 'nobody' }))[0]).toBe(400);
    const own = await engine.speak('Hi', AbortSignal.timeout(5000));
    expect(decodeURIComponent(own.headers.get('x-test')!)).toBe('male:Hi');
    const numbers = await engine.speak('It costs 23 dollars.', AbortSignal.timeout(5000));
    expect(decodeURIComponent(numbers.headers.get('x-test')!)).toBe('male:It costs twenty-three dollars.');
    expect((await engine.tryApi({ method: 'POST', path: '/v1/audio/speech', body: '{"input":"Hi"}' })).headers.get('content-type')).toBe('audio/wav');
    expect(await (await engine.tryApi({ method: 'POST', path: '/v1/audio/transcriptions', body: '{"response_format":"text"}' })).text()).toBe('Hello from my own PC.');
    // An error is an answer too. Only the API can be called.
    const refusal = await engine.tryApi({ method: 'POST', path: '/v1/chat/completions', body: '{oops' });
    expect([refusal.status, await refusal.text()]).toEqual([400, expect.stringContaining('invalid_json')]);
    await expect(engine.tryApi({ method: 'GET', path: '@example.com/v1/models' })).rejects.toThrow('n’t an address');
    Object.assign(engine.gateway.target!, { speaks: false, hears: false });
    for (const [path, code] of [['speech', 'speech_not_supported'], ['transcriptions', 'audio_not_supported']]) {
      const refused = await call(`/v1/audio/${path}`, { model: 'good', input: 'Hi' });
      expect([refused.status, (await refused.json()).error.code]).toEqual([400, code]);
    }
  });

  it('answers in the form of Anthropic', async () => {
    const { engine } = await start(18463);
    const post = (body: object, path = '') => fetch(`http://127.0.0.1:18463/v1/messages${path}`, { method: 'POST', headers: { 'x-api-key': 'sk-test', 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: 'good', max_tokens: 9, ...body }) });
    const messages = [{ role: 'user', content: 'Hi' }];
    const answer = await post({ messages });
    expect(answer.headers.get('request-id')).toMatch(/^req_\w+$/);
    expect(await answer.json()).toMatchObject({ id: 'msg_1', type: 'message', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '{"how":{"enable_thinking":false},"extra":{"thinking_budget_tokens":0},"last":"Hi"}' }] });
    expect(await (await post({ messages }, '/count_tokens')).json()).toEqual({ input_tokens: 12 });
    const streamed = async (body: object) => (await (await post({ messages, stream: true, ...body })).text()).split('\n\n').filter(Boolean).map((e) => { if (!e.includes('data: ')) throw new Error(e); const data = JSON.parse(e.split('\ndata: ')[1]!); expect(e.startsWith(`event: ${data.type}\n`)).toBe(true); return data; });
    const events = await streamed({ tools: [{ name: 'weather', input_schema: {} }] });
    expect(events.map((e) => e.delta?.type ?? e.type)).toEqual(['message_start', 'content_block_start', 'thinking_delta', 'signature_delta', 'content_block_stop', 'content_block_start', 'input_json_delta', 'input_json_delta', 'content_block_stop', undefined, 'message_stop'].map((t) => t ?? 'message_delta'));
    expect(events[5].content_block).toEqual({ type: 'tool_use', id: 'x1', name: 'weather', input: {} });
    expect((await streamed({ messages: [{ role: 'user', content: 'break' }] })).at(-1)).toMatchObject({ type: 'error', error: { type: 'api_error' } });
    for (const [body, status, type, code] of [[{ messages, model: 'gpt' }, 404, 'not_found_error', 'model_not_found'], [{}, 400, 'invalid_request_error', 'invalid_request'], [{ messages: [{ role: 'user', content: 'x'.repeat(9) }], model: 'spare' }, 400, 'invalid_request_error', 'model_not_loaded']] as const) {
      const refused = await post(body);
      const said = await refused.json();
      expect([refused.status, said.type, said.error.type, said.error.details.error_code, said.request_id]).toEqual([status, 'error', type, code, refused.headers.get('request-id')]);
    }
    const list = await (await fetch('http://127.0.0.1:18463/v1/models', { headers: { 'x-api-key': 'sk-test', 'anthropic-version': '2023-06-01' } })).json();
    expect(list).toMatchObject({ data: [{ id: 'good', type: 'model', display_name: 'good' }], has_more: false, first_id: 'good', last_id: 'good' });
    await engine.stop();
    expect(await (await post({ messages })).json()).toMatchObject({ type: 'error', error: { type: 'api_error', code: 'model_not_loaded' } });
  });

  it('makes embeddings for the official OpenAI client', async () => {
    const { engine, model, call } = await start(18462);
    const client = new OpenAI({ baseURL: 'http://127.0.0.1:18462/v1', apiKey: 'sk-test', maxRetries: 0 });
    const input = ['red cat', 'blue dog'];
    await expect(client.embeddings.create({ model: 'good', input })).rejects.toMatchObject({ status: 400, code: 'embeddings_not_supported' });
    await engine.load({ ...model('e'), embeds: true, pooling: 1, contextMax: 512 });
    // The client asks for base64 by itself.
    const { data, usage } = await client.embeddings.create({ model: 'e', input });
    expect(data.map((d) => [d.index, d.embedding.length])).toEqual([[0, 26], [1, 26]]);
    expect(usage.prompt_tokens).toBe(2);
    const plain = await client.embeddings.create({ model: 'e', input, encoding_format: 'float' });
    plain.data[0]!.embedding.forEach((n, i) => expect(n).toBeCloseTo(data[0]!.embedding[i]!, 6));
    for (const more of [{}, { encoding_format: 'float' as const }]) {
      const [short] = (await client.embeddings.create({ model: 'e', input: 'red cat', dimensions: 5, ...more })).data;
      expect(short!.embedding).toHaveLength(5);
      expect(Math.hypot(...short!.embedding)).toBeCloseTo(1, 5);
      expect(short!.embedding[0]! / short!.embedding[2]!).toBeCloseTo(plain.data[0]!.embedding[0]! / plain.data[0]!.embedding[2]!, 4);
    }
    for (const dimensions of [0, 1.5, 27]) await expect(client.embeddings.create({ model: 'e', input, dimensions })).rejects.toMatchObject({ status: 400, code: 'invalid_dimensions' });
    await expect(client.embeddings.create({ model: 'e', input: 'x'.repeat(600) })).rejects.toMatchObject({ status: 400, code: 'context_length_exceeded' });
    await expect(client.embeddings.create({ model: 'e', input: [] })).rejects.toMatchObject({ status: 400 });
    await expect(client.chat.completions.create({ model: 'e', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ status: 400, code: 'chat_not_supported' });
    await expect(client.responses.create({ model: 'e', input: 'x' })).rejects.toMatchObject({ status: 400, code: 'chat_not_supported' });
    expect((await client.models.list()).data.map((m) => m.id)).toEqual(['e']);
    expect((await call('/v1/embeddings', { input }, { headers: { Authorization: 'Bearer no' } })).status).toBe(401);
  });

  it('gives every failure a code and a reason that other apps can show', async () => {
    const { engine, model } = setup(18463);
    await engine.start();
    const client = new OpenAI({ baseURL: 'http://127.0.0.1:18463/v1', apiKey: 'sk-test', maxRetries: 0 });
    const chat = (name: string, content = 'Hi') => client.chat.completions.create({ model: name, messages: [{ role: 'user', content }] });
    expect((await client.models.list()).data).toEqual([]);
    await expect(chat('good')).rejects.toMatchObject({ status: 503, code: 'model_not_loaded' });
    await expect(engine.load(model('broken'))).rejects.toThrow('memory');
    await expect(chat('good')).rejects.toMatchObject({ status: 503, code: 'out_of_memory', message: expect.stringContaining('smaller model') });
    const loading = engine.load(model('slow'));
    await vi.waitFor(() => expect(chat('slow')).rejects.toMatchObject({ status: 503, code: 'model_loading' }));
    await engine.load(model('good'));
    await loading;
    expect((await client.models.retrieve('good')).id).toBe('good');
    await chat('GOOD');
    const unknown = { status: 404, code: 'model_not_found', message: expect.stringContaining("The loaded model is 'good'") };
    const file = new File(['x'], 'a.wav');
    await Promise.all([chat('gpt-4o'), client.models.retrieve('gpt-4o'), client.responses.create({ model: 'gpt-4o', input: 'x' }), client.embeddings.create({ model: 'gpt-4o', input: 'x' }),
      client.audio.speech.create({ model: 'gpt-4o', voice: 'alloy', input: 'x' }), client.audio.transcriptions.create({ model: 'gpt-4o', file })].map((work) => expect(work).rejects.toMatchObject(unknown)));
    await expect(chat('spare')).rejects.toMatchObject({ status: 400, code: 'model_not_loaded', message: expect.stringContaining("'spare' is on this PC") });
    await expect(chat('good', 'x'.repeat(20_001))).rejects.toMatchObject({ status: 400, code: 'context_length_exceeded', param: 'messages' });
    expect(await client.audio.transcriptions.create({ model: 'good', file, response_format: 'text' })).toBe('Hello from my own PC.');
    await expect(client.audio.transcriptions.create({ model: 'good', file, response_format: 'srt' })).rejects.toMatchObject({ status: 400, code: 'unsupported_format' });
    // The PC runs out of memory while an answer is written.
    engine.freeMemory = () => 1;
    for (let i = 0; i < 3; i++) await engine.guard();
    await expect(chat('good')).rejects.toMatchObject({ status: 503, code: 'out_of_memory' });
  });

  it('splits a long WAV file for models that only take short sounds', async () => {
    const { engine } = await start(18464);
    const client = new OpenAI({ baseURL: 'http://127.0.0.1:18464/v1', apiKey: 'sk-test', maxRetries: 0 });
    const tone = (seconds: number) => Float32Array.from({ length: seconds * 8000 }, (_, i) => 0.3 * Math.sin(i / 3));
    const file = (seconds: number) => new File([wavBytes(tone(seconds), 8000)], 'a.wav');
    const sent = vi.spyOn(engine.gateway, 'transcribe');
    const line = 'Hello from my own PC.';
    expect((await client.audio.transcriptions.create({ model: 'good', file: file(20) })).text).toBe(line);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0]![0].get('temperature')).toBe('0');
    expect((await client.audio.transcriptions.create({ model: 'good', file: file(65) })).text).toBe([line, line, line].join(' '));
    expect(await client.audio.transcriptions.create({ model: 'good', file: file(35), response_format: 'text' })).toBe(`${line} ${line}`);
    const events = [];
    for await (const event of await client.audio.transcriptions.create({ model: 'good', file: file(35), stream: true })) events.push(event);
    expect(events).toMatchObject([{ type: 'transcript.text.delta', delta: line }, { type: 'transcript.text.delta', delta: ` ${line}` }, { type: 'transcript.text.done', text: `${line} ${line}` }]);
  });

  it('joins a live voice connection only with the right key', async () => {
    const { engine } = await start(18447);
    const open = (path: string, headers: string) => new Promise<string>((resolve) => {
      let seen = '';
      const socket = connect(18447, '127.0.0.1', () => socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: test\r\nConnection: Upgrade\r\n${headers}\r\n\r\n`));
      socket.on('data', (data) => {
        seen += data;
        if (seen.includes('101') && !seen.includes('echo')) socket.write('hello');
        if (seen.includes('echo hello')) socket.end();
      });
      socket.on('close', () => resolve(seen));
      socket.on('error', () => {});
    });
    expect(await open('/v1/realtime', 'Authorization: Bearer sk-test')).toContain('echo hello');
    expect(await open('/v1/realtime', 'Authorization: Bearer no')).toContain('401');
    expect(await open('/v1/realtime', 'Authorization: Bearer sk-test\r\nOrigin: https://evil.test')).toContain('403');
    expect(await open('/other', 'Authorization: Bearer sk-test')).toContain('404');
    // One that is still open must not keep the gateway from closing.
    const left = connect(18447, '127.0.0.1', () => left.write('GET /v1/realtime HTTP/1.1\r\nHost: x\r\nUpgrade: test\r\nConnection: Upgrade\r\nAuthorization: Bearer sk-test\r\n\r\n'));
    left.on('error', () => {});
    const ended = new Promise((resolve) => left.on('close', resolve));
    await new Promise((resolve) => left.once('data', resolve));
    await engine.gateway.close();
    await ended;
  });

  it('checks the key and the website, and hides the rest of the engine', async () => {
    const { call, engine } = await start(18444);
    const status = async (path: string, headers: Record<string, string>) => (await call(path, undefined, { headers })).status;
    expect(await status('/v1/models', { Authorization: 'Bearer sk-wrong' })).toBe(401);
    expect(await status('/v1/models', { Authorization: '' })).toBe(401);
    expect(await status('/v1/models', { Authorization: '', 'x-api-key': 'sk-test' })).toBe(200);
    expect(await status('/v1/models', { Origin: 'https://evil.test' })).toBe(403);
    expect(await status('/v1/models', { Origin: 'http://localhost.evil.test' })).toBe(403);
    expect(await status('/health', {})).toBe(404);
    const page = await call('/v1/models', undefined, { method: 'OPTIONS', headers: { Origin: 'http://localhost:3000', Authorization: '', 'Access-Control-Request-Headers': 'authorization' } });
    expect([page.status, page.headers.get('access-control-allow-origin')]).toEqual([204, 'http://localhost:3000']);
    // The engine itself refuses the public key.
    expect((await fetch(`${engine.gateway.target!.url}/v1/models`, { headers: { Authorization: 'Bearer sk-test' } })).status).toBe(401);
  });
});

describe('isOwnPage', () => {
  const host = '127.0.0.1:5173';
  it('lets this page in', () => { expect(isOwnPage({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin' })).toBe(true); });
  it.each([[{ host: 'evil.test' }], [{ host, origin: 'https://evil.test' }], [{ host, 'sec-fetch-site': 'cross-site' }], [{}]])(
    'keeps %o out', (headers) => expect(isOwnPage(headers)).toBe(false));
});

describe('what the Engine page tells', () => {
  it('reads the installed parts from the folder, and leaves out what is not there', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'facts-')), 'b1-cuda13.5');
    for (const [folder, bytes] of [['llama', 3000], ['cudart', 500]] as const) { mkdirSync(join(root, folder), { recursive: true }); writeFileSync(join(root, folder, 'x.dll'), Buffer.alloc(bytes)); }
    const box = join(root, 'box');
    for (const at of ['python/Lib/site-packages/pyyaml-6.0.3.dist-info', 'python/Lib/site-packages/yaml', 'python/Lib/site-packages/pip-26.1.dist-info', 'node_modules']) mkdirSync(join(box, at), { recursive: true });
    writeFileSync(join(box, 'node_modules', '.package-lock.json'), JSON.stringify({ packages: { 'node_modules/left-pad': { version: '1.3.0' }, 'node_modules/@a/b': { version: '2.0.0' }, 'node_modules/x/node_modules/left-pad': { version: '1.3.0' } } }));
    writeFileSync(join(box, 'python', 'pyvenv.cfg'), 'home = C:\\Python314\r\ninclude-system-site-packages = false\r\nversion = 3.14.6\r\n');
    // A junction needs no special rights. This one leads nowhere.
    symlinkSync(join(root, 'nowhere'), join(box, 'node_modules', 'gone'), 'junction');
    const shelf = join(root, 'packs');
    mkdirSync(shelf);
    writeFileSync(join(shelf, 'python.nupkg'), Buffer.alloc(70));
    const facts = await engineFacts(root, box, shelf);
    expect(facts).toMatchObject({ cuda: '13.5', folder: root, packages: { python: ['pyyaml 6.0.3'], node: ['@a/b 2.0.0', 'left-pad 1.3.0'], bytes: expect.any(Number) }, python: { version: '3.14.6', own: false }, node: process.version.slice(1) });
    expect(facts.parts.filter((p) => p.id !== 'tiny')).toMatchObject([{ id: 'llama', version: RELEASE, bytes: 3000 }, { id: 'cuda', version: '13.5', bytes: 500 }, { id: 'node', version: process.version.slice(1) }, { id: 'python', bytes: 70 }]);
    // The engine for images, as it came with the installer.
    const drawn = new PictureProgram(join(root, 'engine'), shelf, { ...PICTURES, name: 'python.nupkg', bytes: 70 }, '');
    expect((await engineFacts(root, box, shelf, [['pictures', drawn]])).parts).toContainEqual({ id: 'pictures', version: '1352', bytes: 70 });
    expect(facts.processor.threads).toBeGreaterThan(0);
    expect(facts.ram.free).toBeLessThan(facts.ram.total);
    expect((await engineFacts(join(root, '../b1-cpu'))).cuda).toBe('');
    rmSync(join(root, '..'), { recursive: true });
  });
  it('counts the memory of a program that runs, and says nothing about one that does not', async () => {
    expect(await memoryOf([])).toEqual([]);
    const [own, none] = await memoryOf([{ pid: process.pid, program: 'llama', name: 'A', use: 'model' }, { pid: 999_999_996, program: 'llama', name: 'B', use: 'voice' }]);
    expect(own!.ram).toBeGreaterThan(20_000_000);
    expect(none).toMatchObject({ name: 'B', card: null, ram: null });
  }, 40_000);
});
