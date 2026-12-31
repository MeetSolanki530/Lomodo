// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Service, createService } from '../../bridge/service.ts';
import { Store } from '../../bridge/store.ts';
import { atRate } from '../../bridge/engine/voice.ts';
import { isReadable, piecesOf, speakerFor, speakersOf, voiceKindOf } from '../../src/lib/voices.ts';
import { testModel, testVoice, testVoiceHelper } from '../fixtures/gguf.ts';

describe('a text for a voice', () => {
  it('is cut into whole sentences, the first ones short', () => {
    const pieces = piecesOf(`First. Second one here! ${'A sentence of usual length about a boat. '.repeat(20)}\n\n- a list\n- of two`);
    expect(pieces[0]).toMatch(/^First\. Second one here!/);
    expect(pieces[0]!.length).toBeLessThanOrEqual(140);
    expect(Math.max(...pieces.map((p) => p.length))).toBeLessThanOrEqual(300);
    expect(pieces.slice(-2)).toEqual(['- a list', '- of two']);
  });
  it('never has a piece without words, or one that is too long', () => {
    expect(piecesOf('... --- ...\n\n***')).toEqual([]);
    expect(Math.max(...piecesOf('word '.repeat(900)).map((p) => p.length))).toBeLessThanOrEqual(420);
    expect(piecesOf('x'.repeat(1500)).join('')).toHaveLength(1500);
  });
  it('is only read in English letters', () => {
    expect([isReadable('Café in Zürich, 12:30'), isReadable('नमस्ते दुनिया'), isReadable('123'), isReadable('Hello мир и все остальные')]).toEqual([true, false, true, false]);
    expect([isReadable('नमस्ते दुनिया, hello', ['en', 'hi']), isReadable('வணக்கம்', ['en', 'hi']), isReadable('வணக்கம்', ['ta'])]).toEqual([true, false, true]);
  });
  it('finds voices by their names, and by those of OpenAI', () => {
    expect(speakersOf('kokoro')).toHaveLength(28);
    expect(['', 'Heart', 'BF_EMMA', 'alloy', 'onyx', 'ef_dora', 'darth'].map((v) => speakerFor('kokoro', v)?.id)).toEqual(['af_heart', 'af_heart', 'bf_emma', 'af_alloy', 'am_onyx', undefined, undefined]);
    expect(['', 'nova', 'onyx'].map((v) => speakerFor('tiny_voca', v)?.id)).toEqual(['F2', 'F2', 'M2']);
  });
});

it('knows the voice models that work, by both of their files', () => {
  expect([voiceKindOf('kokoro', 'kokoro'), voiceKindOf('qwen3', 'soprano'), voiceKindOf('pockettts', 'pockettts_gen'), voiceKindOf('gpt2', 'chatterbox')]).toEqual(['kokoro', 'soprano', 'pockettts_gen', 'chatterbox']);
  // The Chatterbox for many languages, a chat model that speaks, and one that nobody has tried.
  expect([voiceKindOf('llama', 'chatterbox'), voiceKindOf('lfm3', 'lfm3a_gen'), voiceKindOf('minicpm', 'voxcpm2_gen')]).toEqual([null, null, null]);
});
it('brings sound to one rate', () => {
  const sound = Buffer.alloc(64_000);
  for (let i = 0; i < 32_000; i++) sound.writeInt16LE(Math.round(8000 * Math.sin(i / 20)), i * 2);
  const next = atRate(sound, 32_000);
  expect(next.length / 2).toBe(24_000);
  expect(Math.abs(next.readInt16LE(9000 * 2) - 8000 * Math.sin(12_000 / 20))).toBeLessThan(20);
  expect(atRate(sound, 24_000)).toBe(sound);
});

describe('reading aloud beside the model in use', () => {
  const PORT = 5261;
  let home: string;
  let service: Service;
  const status = () => { let said = ''; return new Promise<{ voice: { state: string; place: string | null } }>((done) => { const response = { writeHead() {}, write(line: string) { said ||= line; done(JSON.parse(said.slice(6)).status); } }; void service.handle({ url: '/events', headers: { host: '127.0.0.1:1' }, once() {} } as never, response as never); }); };
  const api = (path: string, body?: object) => fetch(`http://127.0.0.1:${PORT}/v1${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer sk-v', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const speech = (input: string, more = {}) => api('/audio/speech', { input, response_format: 'pcm', ...more });
  /** The program for tests says with its loudness where it runs. */
  const placesOf = (sound: Buffer) => [...new Set(Array.from({ length: Math.floor(sound.length / 2) }, (_, i) => sound.readInt16LE(i * 2)))].map((n) => (n === 2000 ? 'gpu' : 'cpu'));
  async function start(card = 'RTX, 8192, 500, 0') {
    vi.stubEnv('GPU_INFO', card);
    service = createService({ window: true, keys: () => [process.execPath, '-e', 'setInterval(() => {}, 1000)'] });
    await service.ready;
  }
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'voice-'));
    for (const [name, value] of Object.entries({ APP_HOME: home, APP_ENGINES: '', ENGINE_COMMAND: JSON.stringify([process.execPath, resolve('tests/fixtures/engine.mjs')]) })) vi.stubEnv(name, value);
    for (const name of ['alpha', 'Voice']) mkdirSync(join(home, 'models', name), { recursive: true });
    writeFileSync(join(home, 'models/alpha/alpha.gguf'), testModel('Alpha'));
    writeFileSync(join(home, 'models/Voice/voice.gguf'), testVoice('Voice One'));
    writeFileSync(join(home, 'models/Voice/mmproj.gguf'), testVoiceHelper());
    mkdirSync(join(home, 'data'));
    const store = new Store(join(home, 'data/app.db'), { folder: join(home, 'models') });
    store.saveSettings({ ...store.settings(), port: PORT, key: 'sk-v' });
    store.close();
  });
  afterEach(async () => { service.close(); vi.unstubAllEnvs(); await vi.waitFor(() => rmSync(home, { recursive: true, force: true }), { timeout: 5000, interval: 100 }); });

  it('is a model of its own kind, which cannot chat or be loaded', async () => {
    await start();
    const voice = service.models().find((m) => m.reads)!;
    expect(voice).toMatchObject({ name: 'Voice One', chats: false, embeds: false, transcribes: false, audioOut: true });
    await expect(service.load(voice.id)).rejects.toThrow('only reads texts aloud');
    const chat = await api('/chat/completions', { model: voice.short, messages: [{ role: 'user', content: 'Hi' }] });
    expect([chat.status, (await chat.json() as { error: { code: string } }).error.code]).toEqual([400, 'chat_not_supported']);
    const { data } = await (await api('/models')).json() as { data: { id: string; architecture: { output_modalities: string[] } }[] };
    expect(data.find((m) => m.id === voice.short)!.architecture.output_modalities).toEqual(['audio']);
    expect(((await (await api('/audio/voices')).json()) as { voices: unknown[] }).voices[0]).toEqual({ id: 'af_heart', name: 'Heart', languages: ['en-US'], gender: 'female', model: voice.short });
    // Without its second file it is no model.
    rmSync(join(home, 'models/Voice/mmproj.gguf'));
    expect(service.models().some((m) => m.reads)).toBe(false);
  });
  it('uses the graphics card when there is room, and the processor when not', { timeout: 40_000 }, async () => {
    await start();
    expect(placesOf(Buffer.from(await (await speech('Good morning.')).arrayBuffer()))).toEqual(['gpu']);
    expect((await status()).voice).toMatchObject({ state: 'on', place: 'gpu' });
    service.close();
    await start('RTX, 4096, 3000, 0');
    expect(placesOf(Buffer.from(await (await speech('Good morning.')).arrayBuffer()))).toEqual(['cpu']);
    expect((await status()).voice).toMatchObject({ place: 'cpu' });
  });
  it('leaves the card to a model that loads, and reads the rest without losing a word', async () => {
    await start();
    const words = 'This sentence is read slowly.';
    const reading = speech(Array(8).fill(`${words} ${'And then something longer comes along here. '.repeat(3)}`).join('\n\n'));
    // Some of it is there already when the model comes.
    const parts: Uint8Array[] = [];
    const sounds = (await reading).body!.getReader();
    parts.push((await sounds.read()).value!);
    await service.load(service.models().find((m) => m.chats)!.id);
    expect(service.status().state).toBe('running');
    for (let next = await sounds.read(); !next.done; next = await sounds.read()) parts.push(next.value);
    const sound = Buffer.concat(parts);
    expect(placesOf(sound)).toEqual(['gpu', 'cpu']);
    expect(sound.length / 2 / 4800).toBe(8 * (5 + 3 * 7));
    // The model in use was never touched.
    expect((await api('/chat/completions', { messages: [{ role: 'user', content: 'Hi' }] })).status).toBe(200);
  });
  it('says what is wrong in words that help', async () => {
    await start();
    const code = async (input: string, more = {}) => ((await (await speech(input, more)).json()) as { error: { code: string } }).error.code;
    expect([await code('नमस्ते आप कैसे हैं'), await code('Das ist nicht der richtige Weg für uns und die Kinder'), await code('Hi', { voice: 'darth' }), await code('Hi', { speed: 9 }), await code('... ---'), await code('Hi', { response_format: 'opus' }), await code('crash now')]).toEqual(['language_not_supported', 'language_not_supported', 'voice_not_found', 'invalid_speed', 'invalid_input', 'unsupported_format', 'model_failed']);
  });
  it('sends WAV with its length, WAV while it is made, and events', async () => {
    await start();
    const whole = Buffer.from(await (await speech('One two three.', { response_format: 'wav', model: 'tts-1', voice: 'nova' })).arrayBuffer());
    expect([whole.toString('latin1', 0, 4), whole.readUInt32LE(40), whole.readUInt32LE(24)]).toEqual(['RIFF', whole.length - 44, 24_000]);
    const live = Buffer.from(await (await speech('One two three.', { response_format: 'wav', stream_format: 'audio' })).arrayBuffer());
    expect([live.readUInt32LE(40), live.length]).toEqual([0xffff_ffff, whole.length]);
    const events = (await (await speech('One two three.', { stream_format: 'sse' })).text()).split('\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
    expect(events.map((e) => e.type)).toEqual(['speech.audio.delta', 'speech.audio.done']);
    expect(Buffer.from(events[0].audio, 'base64')).toHaveLength(whole.length - 44);
    // Faster is shorter.
    expect((await (await speech('One two three.', { speed: 2 })).arrayBuffer()).byteLength).toBe((whole.length - 44) / 2);
  });
  it('ends with the app, and leaves nothing behind', async () => {
    await start();
    await speech('Hi there.');
    const file = join(home, 'data/voice.pid');
    expect(existsSync(file)).toBe(true);
    await service.load(service.models().find((m) => m.chats)!.id);
    await vi.waitFor(() => expect(existsSync(file)).toBe(false));
  });
});

it('the API can stay off when the app opens, while the app itself goes on using it', async () => {
  const home = mkdtempSync(join(tmpdir(), 'off-'));
  for (const [name, value] of Object.entries({ APP_HOME: home, APP_ENGINES: '', ENGINE_COMMAND: JSON.stringify([process.execPath, resolve('tests/fixtures/engine.mjs')]) })) vi.stubEnv(name, value);
  mkdirSync(join(home, 'data'));
  const store = new Store(join(home, 'data/app.db'), { folder: join(home, 'models') });
  expect(store.settings().apiStart).toBe(true);
  store.saveSettings({ ...store.settings(), port: 5262, key: 'sk-o', apiStart: false });
  store.close();
  const ask = () => fetch('http://127.0.0.1:5262/v1/models', { headers: { Authorization: 'Bearer sk-o' } }).then((r) => r.status);
  const keys = () => [process.execPath, '-e', 'setInterval(() => {}, 1000)'];
  let service = createService({ window: true, keys });
  await service.ready;
  expect([service.status().paused, service.status().serves, await ask()]).toEqual([true, false, 503]);
  await service.tray('resume');
  expect([service.status().serves, await ask()]).toEqual([true, 200]);
  service.close();
  // A command in a terminal is there for the API.
  service = createService();
  await service.ready;
  expect([service.status().serves, await ask()]).toEqual([true, 200]);
  service.close();
  vi.unstubAllEnvs();
  await vi.waitFor(() => rmSync(home, { recursive: true, force: true }), { timeout: 5000, interval: 100 });
});
