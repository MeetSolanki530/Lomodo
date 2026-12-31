import { readWav, wavBytes } from '../../src/lib/wav.ts';
// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Files } from '../../bridge/api/files.ts';
import { Gateway } from '../../bridge/api/gateway.ts';
import { readable, withChatSound, withSound, wavOf } from '../../bridge/api/sound.ts';
import { type Written, shape } from '../../bridge/api/whisper.ts';
import { Engine } from '../../bridge/engine/engine.ts';
import { Library } from '../../bridge/models/library.ts';
import { WHISPER_PAGE, isOffered, isWhisper, quantOfWhisper, whisperName } from '../../bridge/models/whisper.ts';
import { Store } from '../../bridge/store.ts';
import { testModel, testWhisper } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

let home: string;
const closers: (() => unknown)[] = [];
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'app-sound-')); });
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

/** A sound that can be heard. */
const tone = (seconds = 1) => { const all = Buffer.alloc(seconds * 32_000); for (let i = 0; i < all.length / 2; i++) all.writeInt16LE(Math.round(9000 * Math.sin(i / 5)), i * 2); return all; };
const link = (type: string, data: Buffer) => `data:${type};base64,${data.toString('base64')}`;
const code = (work: Promise<unknown>) => work.then(() => 'fine', (error) => error.code);

describe('Whisper files', () => {
  it('are known by their head, and not by their name', () => {
    expect(isWhisper(testWhisper())).toBe(true);
    // The model that finds speech has the same first letters.
    expect(isWhisper(testWhisper(0, { sound: 512 }))).toBe(false);
    expect(isWhisper(testWhisper(0, { width: 77 }))).toBe(false);
    for (const data of [Buffer.alloc(0), Buffer.alloc(100), testModel('x'), testWhisper().subarray(0, 20)]) expect(isWhisper(data)).toBe(false);
  });
  it('get a readable name', () => {
    expect([whisperName('a/ggml-large-v3-turbo-q5_0.bin'), quantOfWhisper('ggml-large-v3-turbo-q5_0.bin')]).toEqual(['Whisper large v3 turbo', 'Q5_0']);
    expect([whisperName('ggml-tiny.en.bin'), quantOfWhisper('ggml-tiny.en.bin')]).toEqual(['Whisper tiny (English only)', 'F16']);
    expect(whisperName('whisper-medical.bin')).toBe('Whisper medical');
  });
  it('are offered when they run here', () => {
    for (const name of ['ggml-tiny-q8_0.bin', 'ggml-base.en-q5_1.bin', 'ggml-large-v3-turbo-q5_0.bin']) expect(isOffered(name), name).toBe(true);
    for (const name of ['ggml-tiny-encoder.mlmodelc.zip', 'ggml-large-v1.bin', 'ggml-silero-v5.bin', 'x/ggml-tiny-q8_0.bin', 'README.md']) expect(isOffered(name), name).toBe(false);
  });
  it('are found, downloaded and listed', async () => {
    const hub = await startHub('maker/Chat', [{ path: 'c-Q8_0.gguf', data: testModel('Chat') }], 0, [
      { id: WHISPER_PAGE, files: [{ path: 'ggml-tiny-q5_1.bin', data: testWhisper(500) }, { path: 'ggml-tiny-encoder.mlmodelc.zip', size: 5 }, { path: 'ggml-base-q8_0.bin', size: 9000 }] },
    ]);
    closers.push(hub.close);
    const l = new Library(() => home, () => {}, hub.url);
    expect((await l.search('', 'speech'))[0]).toMatchObject({ id: WHISPER_PAGE, name: 'Whisper', kind: 'speech' });
    expect((await l.search('whisper'))[0]).toMatchObject({ id: WHISPER_PAGE });
    expect((await l.search('')).map((r) => r.name)).not.toContain('Whisper');
    expect(await l.search('whisper', 'embeddings')).toEqual([]);
    expect(await l.repoFiles(WHISPER_PAGE)).toMatchObject({ files: [{ quant: 'tiny-q5_1' }, { quant: 'base-q8_0' }], helper: null, transcribes: true });
    await l.download(WHISPER_PAGE, 'ggml-tiny-q5_1.bin', false);
    await vi.waitFor(() => expect(l.downloads()[0]).toMatchObject({ state: 'done', name: 'Whisper tiny-q5_1' }));
    writeFileSync(join(home, 'whisper.cpp', 'pytorch_model.bin'), Buffer.alloc(100));
    expect(l.models()).toMatchObject([{ id: l.downloads()[0]!.modelId, name: 'Whisper tiny', short: 'whisper-tiny', quant: 'Q5_1', whisper: true, transcribes: true, chats: false, audioIn: true, licence: 'mit' }]);
  });
});

const start = async (port: number, name = 'ggml-tiny-q5_1.bin', card = 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 1000, 92') => {
  vi.stubEnv('ENGINE_COMMAND', JSON.stringify([process.execPath, join(import.meta.dirname, '../fixtures/engine.mjs')]));
  vi.stubEnv('GPU_INFO', card);
  vi.stubEnv('APP_DECODER', '');
  const models = join(home, 'models');
  mkdirSync(models);
  writeFileSync(join(models, name), testWhisper());
  writeFileSync(join(models, 'chat-Q8_0.gguf'), testModel('Chat'));
  const store = new Store(join(home, 'api.db'), { folder: models });
  closers.push(() => store.close());
  const settings = { ...store.settings(), port, key: 'sk-test' };
  const library = new Library(() => models, () => {});
  const states: string[] = [];
  let ready = false;
  const engine: Engine = new Engine(() => home, home, join(home, 'engine.log'), () => settings, new Gateway(store, () => 'sk-test', () => library.models(), () => (id) => engine.bring(library.find(id)), new Files(join(home, 'files'))), () => { if (ready) states.push(engine.status.state); });
  ready = true;
  closers.push(() => engine.stop().then(() => engine.gateway.close()));
  await engine.start();
  const client = new OpenAI({ baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'sk-test', maxRetries: 0 });
  return { engine, client, library, states, settings, sound: () => new File([new Uint8Array(wavOf(tone()))], 'a.wav') };
};

describe('Whisper through the API', () => {
  it('is loaded by its own name or the one of OpenAI, and gives every form', { timeout: 20_000 }, async () => {
    const { client, sound, engine } = await start(18481);
    const write = (more: object = {}) => client.audio.transcriptions.create({ model: 'whisper-1', file: sound(), ...more } as never) as Promise<any>;
    expect((await write()).text).toBe('Hello from GPU. auto end');
    expect(engine.status).toMatchObject({ state: 'running', modelId: 'ggml-tiny-q5_1.bin' });
    expect((await write({ model: 'whisper-tiny', language: 'de', prompt: 'Lomodo' })).text).toBe('Hello from GPU. de Lomodo');
    expect(await write({ response_format: 'text' })).toBe('Hello from GPU. auto end');
    expect(await write({ response_format: 'srt' })).toBe('1\n00:00:00,000 --> 00:00:01,400\nHello from GPU.\n\n2\n00:00:01,500 --> 00:00:02,000\nauto end\n\n');
    expect(await write({ response_format: 'vtt' })).toContain('WEBVTT\n\n00:00:00.000 --> 00:00:01.400\nHello');
    const words = await write({ response_format: 'verbose_json', timestamp_granularities: ['word'] });
    expect(words).toMatchObject({ language: 'english', duration: 2, words: [{ word: 'Hello', start: 0, end: 0.4 }, { word: 'from' }, { word: 'GPU.', end: 0.9 }, { word: 'auto' }, { word: 'end' }] });
    expect(words.segments).toBeUndefined();
    expect((await write({ response_format: 'verbose_json' })).segments).toHaveLength(2);
    const events = [];
    for await (const event of await write({ stream: true })) events.push((event as { type: string }).type);
    expect(events).toEqual(['transcript.text.delta', 'transcript.text.done']);
    // The page of the app uses the same way.
    expect(await engine.transcribe(wavOf(tone()), AbortSignal.timeout(5000))).toBe('Hello from GPU. auto end');
    expect((await client.models.list()).data.map((m) => m.id)).toEqual(['whisper-tiny', 'model']);
  });

  it('says what is wrong with a request', async () => {
    const { client, sound, engine } = await start(18482);
    const write = (more: object) => code(client.audio.transcriptions.create({ model: 'whisper-1', file: sound(), ...more } as never));
    expect(await write({ language: 'xx' })).toBe('invalid_language');
    expect(await write({ temperature: 7 })).toBe('invalid_temperature');
    expect(await write({ response_format: 'diarized_json' })).toBe('unsupported_format');
    expect(await write({ file: new File(['no sound'], 'a.txt') })).toBe('invalid_audio');
    expect(await write({ model: 'gpt-4o-transcribe' })).toBe('model_not_found');
    const silent = new File([new Uint8Array(wavOf(Buffer.alloc(32_000)))], 'a.wav');
    expect((await client.audio.transcriptions.create({ model: 'whisper-1', file: silent })).text).toBe('');
    expect(await code(client.chat.completions.create({ model: 'whisper-tiny', messages: [{ role: 'user', content: 'Hi' }] }))).toBe('chat_not_supported');
    expect(await code(client.embeddings.create({ model: 'whisper-tiny', input: 'Hi' }))).toBe('embeddings_not_supported');
    // Another program on this PC finds nothing without the secret address.
    const { url } = engine.gateway.target!;
    expect((await fetch(new URL('/inference', url), { method: 'POST' })).status).toBe(404);
  });

  it('uses the processor when the graphics card refuses, is full or is not there', { timeout: 40_000 }, async () => {
    const first = await start(18483, 'ggml-crowded.bin');
    first.states.length = 0;
    const text = async ({ client, sound }: typeof first) => (await client.audio.transcriptions.create({ model: 'whisper-1', file: sound() })).text;
    expect(await text(first)).toContain('from CPU');
    // Nobody is told about the first try.
    expect(first.states).not.toContain('failed');
    await first.engine.stop();
    vi.stubEnv('GPU_INFO', 'NVIDIA GeForce RTX 3050 Ti Laptop GPU, 4096, 3900, 92');
    expect(await text(first)).toContain('from CPU');
    await first.engine.stop();
    vi.stubEnv('PATH', '');
    vi.stubEnv('Path', '');
    vi.stubEnv('GPU_INFO', '');
    rmSync(join(home, 'models', 'ggml-crowded.bin'));
    writeFileSync(join(home, 'models', 'ggml-base.bin'), testWhisper());
    first.engine.status = { ...first.engine.status, memoryTotal: 0, memoryUsed: 0 };
    expect(await text(first)).toContain('from CPU');
  });

  it('frees the memory when nobody used it for a while', async () => {
    const { engine, client, sound, settings } = await start(18484);
    await client.audio.transcriptions.create({ model: 'whisper-1', file: sound() });
    await engine.guard();
    expect(engine.status.state).toBe('running');
    const past = () => { engine.gateway.turns.last -= (settings.idleMinutes + 1) * 60_000; };
    past();
    const done = engine.gateway.turns.begin();
    past();
    await engine.guard();
    expect(engine.status.state).toBe('running');
    done();
    past();
    await engine.guard();
    expect(engine.status).toMatchObject({ state: 'stopped', modelId: null, error: undefined });
    expect(engine.status.resting).toMatch(/ggml-/);
  });
});

describe('sound in a conversation', () => {
  const user = (part: object) => [{ role: 'user', content: [part, { type: 'input_text', text: 'What is this?' }] }];
  const heard = async (part: object, shelf?: (id: string) => { data: Buffer; name: string } | null) => ((await withSound(user({ type: 'input_audio', ...part }), true, shelf))![0]!.content as { type: string; image_url: string }[])[0]!;
  const wav = wavOf(tone());
  beforeEach(() => vi.stubEnv('APP_DECODER', ''));

  it('is taken in every form of the guide', async () => {
    const right = { type: 'input_image', image_url: link('audio/wav', wav) };
    expect(await heard({ audio_url: link('audio/wav', wav) })).toEqual(right);
    // The type is often wrong, so the first bytes decide.
    expect(await heard({ audio_url: link('audio/mpeg', wav) })).toEqual(right);
    expect(await heard({ audio_url: link('audio/pcm', tone()), format: { type: 'audio/pcm', sample_rate: 16_000 } })).toEqual(right);
    expect(await heard({ file_id: 'file-1' }, (id) => ({ data: wav, name: `${id}.wav` }))).toEqual(right);
    expect(await heard({ input_audio: { data: wav.toString('base64'), format: 'wav' } })).toEqual(right);
    expect(await heard({ data: wav.toString('base64'), format: 'wav' })).toEqual(right);
    expect(await withSound([{ role: 'user', content: 'Hi' }], true)).toBeNull();
    // Also in the result of a tool.
    expect(await withSound([{ type: 'function_call_output', call_id: 'c', output: [{ type: 'input_audio', audio_url: link('audio/wav', wav) }] }], true)).toMatchObject([{ output: [right] }]);
  });
  it('is refused with a reason', async () => {
    const reason = (part: object) => code(heard(part));
    expect(await reason({ audio_url: 'https://example.com/a.mp3' })).toBe('invalid_audio');
    expect(await reason({ audio_url: link('audio/webm', Buffer.from('nothing')) })).toBe('invalid_audio');
    expect(await reason({ audio_url: link('audio/pcm', tone()) })).toBe('invalid_audio');
    for (const sample_rate of [7999, 48_001, 16_000.5, '']) expect(await reason({ audio_url: link('audio/pcm', tone()), format: { type: 'audio/pcm', sample_rate } })).toBe('invalid_audio');
    expect(await reason({ audio_url: link('audio/pcm', tone().subarray(1)), format: { type: 'audio/pcm', sample_rate: 8000 } })).toBe('invalid_audio');
    expect(await reason({ file_id: 'file-gone' })).toBe('file_not_found');
    expect(await reason({})).toBe('invalid_audio');
    expect(await reason({ audio_url: `data:audio/wav;base64,${'A'.repeat(50 * 1024 ** 2)}` })).toBe('audio_too_large');
    // Just below the limit it is read.
    expect(await code(heard({ audio_url: link('audio/wav', wavOf(Buffer.alloc(37 * 1024 ** 2, 1))) }))).toBe('fine');
    // Every sound of the conversation counts.
    const large = { type: 'input_audio', file_id: 'x' };
    const shelf = () => ({ data: wavOf(Buffer.alloc(24 * 1024 ** 2, 1)), name: 'a.wav' });
    expect(await code(withSound([...user(large), ...user(large)], true, shelf))).toBe('fine');
    await expect(withSound([...user(large), ...user(large), ...user(large)], true, shelf)).rejects.toMatchObject({ code: 'audio_too_large', message: expect.stringContaining('64 MB') });
    expect(await code(withSound(user(large), false, shelf))).toBe('audio_not_supported');
  });
  it('stays as it is in chat completions when the engine reads it', async () => {
    const part = (input_audio: object) => [{ role: 'user', content: [{ type: 'input_audio', input_audio }] }];
    expect(await withChatSound(part({ data: 'QUJD', format: 'mp3' }), true)).toBeNull();
    expect(await withChatSound(part({ audio_url: link('audio/wav', wav) }), true)).toEqual(part({ data: wav.toString('base64'), format: 'wav' }));
  });
  it('is doubled in rate when it comes from a telephone', async () => {
    const low = (rate: number) => Buffer.from(wavBytes(new Float32Array([0, 0.5, -0.5]), rate)).toString('base64');
    const sent = async (rate: number) => withChatSound([{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: low(rate), format: 'wav' } }] }], true);
    const [message] = (await sent(8000))!;
    const { data } = (message!.content as { input_audio: { data: string } }[])[0]!.input_audio;
    const sound = readWav(new Uint8Array(Buffer.from(data, 'base64')).buffer)!;
    expect(sound.rate).toBe(16_000);
    [0, 0.25, 0.5, 0, -0.5, -0.25].forEach((v, i) => expect(sound.samples[i]).toBeCloseTo(v, 3));
    expect(await sent(16_000)).toBeNull();
  });

  const program = ['debug', 'release'].map((kind) => join(import.meta.dirname, '../../../core/target', kind, 'cli.exe')).find(existsSync);
  it.skipIf(!program)('is unpacked by Windows', async () => {
    vi.stubEnv('APP_DECODER', program);
    // One second of silence in WebM, as a browser records it, is left to tests/real/openai_audio.py. Here a WAV file goes the same way.
    const odd = Buffer.from(wav);
    odd.write('JUNK', 0);
    expect(await code(readable(odd, 'audio/webm', 1e9))).toBe('invalid_audio');
  });
});

describe('uploaded files', () => {
  it('are kept, listed, read and deleted, also with no model loaded', async () => {
    const { client } = await start(18485);
    const data = wavOf(tone());
    const add = (name: string, purpose = 'user_data') => client.files.create({ file: new File([new Uint8Array(data)], name), purpose: purpose as 'user_data' });
    const [one, two] = [await add('../one.wav'), await add('two.wav', 'vision')];
    expect(one).toMatchObject({ object: 'file', bytes: data.length, purpose: 'user_data', status: 'processed' });
    expect(readdirSync(join(home, 'files')).sort()).toEqual([one.id, `${one.id}.json`, two.id, `${two.id}.json`].sort());
    expect((await client.files.list()).data).toHaveLength(2);
    expect((await client.files.list({ purpose: 'user_data' })).data.map((f) => f.id)).toEqual([one.id]);
    const page = await client.files.list({ limit: 1 });
    expect(page).toMatchObject({ has_more: true });
    const all = [];
    for await (const file of client.files.list({ limit: 1 })) all.push(file.id);
    expect(all.sort()).toEqual([one.id, two.id].sort());
    expect(Buffer.from(await (await client.files.content(one.id)).arrayBuffer()).equals(data)).toBe(true);
    expect(await client.files.delete(one.id)).toEqual({ id: one.id, object: 'file', deleted: true });
    expect(await code(client.files.retrieve(one.id))).toBe('file_not_found');
    expect(await code(add('a.jsonl', 'batch'))).toBe('invalid_purpose');
    expect((await fetch(`http://127.0.0.1:18485/v1/files/${two.id}`)).status).toBe(401);
    // They stay until they are deleted, unless the request gives them an end.
    expect(two.expires_at).toBeUndefined();
    const until = (more: object) => client.files.create({ file: new File(['x'], 'a.wav'), purpose: 'user_data', expires_after: { anchor: 'created_at', seconds: 3600, ...more } });
    const short = await until({});
    expect(short.expires_at).toBe(short.created_at + 3600);
    await client.files.delete(short.id);
    for (const more of [{ seconds: 3599 }, { seconds: 2_592_001 }, { seconds: 3600.5 }, { anchor: 'last_used' }]) expect(await code(until(more))).toBe('invalid_expiry');
    const note = join(home, 'files', `${two.id}.json`);
    writeFileSync(note, JSON.stringify({ ...JSON.parse(readFileSync(note, 'utf8')), expires_at: 1 }));
    // A damaged note does not hide the other files.
    const three = await add('three.wav');
    writeFileSync(join(home, 'files', 'file-bad.json'), '{"id":');
    expect((await client.files.list()).data.map((f) => f.id)).toEqual([three.id]);
    await client.files.delete(three.id);
    expect((await client.files.list()).data).toEqual([]);
    expect(readdirSync(join(home, 'files'))).toEqual([]);
  });
});

it('writes times of more than an hour, and leaves empty lines out', () => {
  const segment = { id: 0, start: 3661.5, end: 3725.007, temperature: 0, avg_logprob: 0, no_speech_prob: 0 };
  const written: Written = { language: 'japanese', duration: 1, text: '猫です', segments: [{ ...segment, text: '猫です', words: [{ word: '猫', start: 0, end: 1 }, { word: 'です', start: 1, end: 2 }] }, { ...segment, text: ' ' }] };
  expect(shape(written, 'srt').body).toBe('1\n01:01:01,500 --> 01:02:05,007\n猫です\n\n');
  expect(JSON.parse(shape(written, 'verbose_json', ['word']).body).words).toHaveLength(2);
});
