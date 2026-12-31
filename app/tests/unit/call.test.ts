import { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reader } from '../../bridge/api/reader.ts';
import { sayBusy, stopAtGoodbye } from '../../bridge/api/live.ts';
import type { Backend, ChatRequest, LiveEvent, Message, Model } from '../../src/lib/backend/types.ts';
import { Call } from '../../src/lib/call/call.svelte.ts';
import { kindOf, linkIn, wordsOf } from '../../src/lib/call/page.ts';
import { captionOf } from '../../src/lib/call/view.ts';
import { isForeign, namedIn, spokenBy } from '../../src/lib/call/languages.ts';
import { type CallSoundEvents, fromText, toText } from '../../src/lib/call/sound.ts';
import { BLOCK, RATE, SpeechFinder, isVoiced } from '../../src/lib/call/speech.ts';
import { readWav, wavBytes } from '../../src/lib/wav.ts';

/** A deep tone, as a voice has. */
const block = (level: number) => Float32Array.from({ length: BLOCK }, (_, i) => level * Math.SQRT2 * Math.sin((2 * Math.PI * 150 * i) / RATE));
const knock = (level: number) => Float32Array.from({ length: BLOCK }, (_, i) => level * 2 * Math.sin(i * i * 12.9898) * Math.exp(-i / 400));
const feed = (finder: SpeechFinder, level: number, count: number, playing = 0) =>
  Array.from({ length: count }, () => finder.hear(block(level), playing).type).filter((type) => type !== 'nothing');

describe('finding speech', () => {
  it('begins with the first word and ends after a pause', () => {
    const finder = new SpeechFinder();
    expect(feed(finder, 0.002, 40)).toEqual([]);
    expect(feed(finder, 0.1, 20).length).toBe(19);
    expect(feed(finder, 0.002, 6)).toEqual(Array(6).fill('speech'));
    expect(feed(finder, 0.1, 4)).toEqual(Array(4).fill('speech'));
    expect(feed(finder, 0.002, 20).at(-1)).toBe('end');
    expect(finder.speaking).toBe(false);
  });
  it('does not take a click or steady noise for speech, and ends a question that is too long', () => {
    const finder = new SpeechFinder();
    feed(finder, 0.002, 20);
    expect([...feed(finder, 0.1, 2), ...feed(finder, 0.002, 20)].at(-1)).toBe('noise');
    for (let level = 0.002; level < 0.011; level += 0.0002) expect(feed(finder, level, 10)).toEqual([]);
    expect(feed(new SpeechFinder(), 0.2, 610)).toContain('end');
  });
  it('knows the tone of a voice from knocks and hiss', () => {
    expect([80, 150, 380].map((tone) => isVoiced(Float32Array.from({ length: BLOCK }, (_, i) => Math.sin((2 * Math.PI * tone * i) / RATE))))).toEqual([true, true, true]);
    expect([isVoiced(knock(0.3)), isVoiced(new Float32Array(BLOCK)), isVoiced(Float32Array.from({ length: BLOCK }, (_, i) => Math.sin(i * i * 78.233)))]).toEqual([false, false, false]);
    const finder = new SpeechFinder();
    expect(Array.from({ length: 40 }, () => finder.hear(knock(0.3)).type)).not.toContain('speech');
  });
  it('hears less or more, as chosen, and leaves out others in the room', () => {
    const begins = (level: number, hearing: 'low' | 'normal' | 'high') => { const finder = new SpeechFinder(hearing); feed(finder, 0.002, 20); return feed(finder, level, 10).length > 0; };
    expect((['low', 'normal', 'high'] as const).map((h) => [0.012, 0.02, 0.04].map((level) => begins(level, h)))).toEqual([[false, false, true], [false, true, true], [true, true, true]]);
    const finder = new SpeechFinder();
    feed(finder, 0.002, 20);
    expect(feed(finder, 0.2, 20)).toContain('speech');
    expect(feed(finder, 0.002, 19)).toContain('end');
    // A television, much quieter than the person at the microphone.
    expect(feed(finder, 0.04, 40)).toEqual([]);
    expect(feed(finder, 0.1, 10)).toContain('speech');
  });
  it('is not fooled by the voice of the model in the microphone', () => {
    const finder = new SpeechFinder();
    feed(finder, 0.002, 20);
    expect(feed(finder, 0.018, 100, 0.1)).toEqual([]);
    expect(feed(finder, 0.12, 6, 0.1).length).toBeGreaterThan(0);
  });
});

describe('languages', () => {
  it('knows what LFM3 Omni speaks, and sees an answer it cannot say', () => {
    expect(spokenBy({ id: 'x', name: 'Other' })).toBeNull();
    // A model that is not known yet: only what its file says, and only if it has a voice.
    expect(namedIn({ audioOut: true, languages: ['fr', 'en'] })).toEqual(['English', 'French']);
    expect([namedIn({ audioOut: true }), namedIn({ audioOut: false, languages: ['en'] })]).toEqual([[], []]);
    const own = spokenBy({ id: 'x', name: 'LFM3 Omni 2B' })!;
    expect(own).toContain('Turkish');
    expect(isForeign('સમજો માં સામાન્ય રીતે', own)).toBe(true);
    expect(isForeign('Привет, как дела?', own)).toBe(true);
    for (const text of ['Hello there!', 'Καλημέρα σας', 'こんにちは、元気ですか', '안녕하세요', '你好，很高兴见到你', 'مرحبا كيف حالك', '12 + 3 = 15', 'Goodbye in Hindi is अलविदा, by the way.']) expect(isForeign(text, own), text).toBe(false);
  });
});

it('tells a second caller at once that the line is taken', async () => {
  const server = createServer().on('upgrade', sayBusy);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const line = connect((server.address() as AddressInfo).port, '127.0.0.1');
  line.write('GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
  let said = '';
  for await (const part of line) said += part;
  // The example of the standard, RFC 6455.
  expect(said).toContain('Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  expect(said).toContain('"code":"line_busy"');
  server.close();
});

it('writes sound as text and back', () => {
  const back = fromText(toText(new Float32Array([0, 0.5, -1, 2])));
  [0, 0.5, -1, 1].forEach((v, i) => expect(back[i]).toBeCloseTo(v, 3));
});

describe('a call', () => {
  const model = { id: 'm', name: 'LFM3 Omni', audioOut: true } as Model;
  const wav = wavBytes(new Float32Array(1600).fill(0.1), 16_000);
  let read: string[];
  let sent: Record<string, unknown>[];
  let emit: (event: LiveEvent) => void;
  let lose: () => void;
  let sound: CallSoundEvents;
  let playing: boolean;
  let soft: boolean;
  let closed: string[];
  const open = async (events: CallSoundEvents) => {
    sound = events;
    return { play: () => { playing = true; }, silence: () => { playing = false; }, playing: () => playing, soften: (on: boolean) => { soft = on; }, hum: (tune: string) => void hums.push(tune), calm: () => void hums.push('calm'), chime: (chime: string) => void hums.push(`chime ${chime}`), use: async (id: string) => void hums.push(`microphone ${id}`), level: () => (playing ? 0.05 : 0), left: () => (playing ? 0.02 : 0), spectrum: () => new Float32Array(14), close: () => closed.push('sound') };
  };
  const hums: string[] = [];
  const streamChat = async function* () {} as unknown as Backend['streamChat'];
  const backend = { streamChat, windowsVoices: async () => [{ name: 'Heera', language: 'en-IN' }, { name: 'Kalpana', language: 'hi-IN' }], readAloud: async (text: string, voice: string) => { read.push(`${voice}: ${text}`); return wav; }, async *speakLive(text: string, voice: string) { read.push(`own ${voice}: ${text}`); yield { samples: new Float32Array(1200), rate: 24_000 }; yield { samples: new Float32Array(1200), rate: 24_000 }; }, openLine: (onEvent: typeof emit, onLost: () => void) => { emit = onEvent; lose = onLost; return { send: (event: Record<string, unknown>) => void sent.push(event), close: () => closed.push('line') }; } };
  const types = () => sent.map((e) => e.type).filter((t) => t !== 'input_audio_buffer.append');
  const say = (level: number, blocks: number) => { for (let i = 0; i < blocks; i++) sound.heard(block(level)); };
  const ask = () => { say(0.1, 20); say(0.001, 19); };
  const audio = { type: 'response.output_audio.delta', delta: toText(block(0.05)) };
  const done = (output_tokens: number) => emit({ type: 'response.done', response: { usage: { output_tokens } } });
  async function start(context = 8192) {
    const call = new Call(backend, model, context, open);
    await call.start();
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    return call;
  }
  beforeEach(() => { vi.useFakeTimers(); sent = []; read = []; closed = []; playing = soft = false; });
  afterEach(() => { vi.useRealTimers(); });

  it('asks, plays the answer and listens again when it was heard', async () => {
    const call = await start();
    expect(sent[0]).toMatchObject({ type: 'session.update', session: { max_output_tokens: 750, audio: { input: { turn_detection: null } } } });
    ask();
    expect(types().slice(1)).toEqual(['input_audio_buffer.commit', 'response.create']);
    expect(call.state).toBe('thinking');
    emit({ type: 'response.output_text.delta', delta: 'Hi' });
    emit(audio);
    expect(call.state).toBe('speaking');
    done(20);
    expect(call.state).toBe('speaking');
    // The caption follows the voice.
    sound.heard(block(0.001));
    expect(call.turns[1]!.heard).toBeCloseTo(1.2);
    playing = false;
    sound.quiet();
    expect(call.state).toBe('listening');
    expect(call.turns).toMatchObject([{ who: 'you', seconds: expect.closeTo(1, 1) }, { who: 'model', text: 'Hi', seconds: expect.closeTo(0.05, 3), heard: 2 }]);
    expect(call.messages()).toMatchObject([{ role: 'user', audio: [expect.stringMatching(/^data:audio\/wav;base64,UklGR/)] }, { role: 'assistant', text: 'Hi' }]);
  });

  it('stops at once when interrupted, and drops the rest of that answer', async () => {
    const call = await start();
    ask();
    emit({ type: 'response.output_text.delta', delta: 'One' });
    // More than a word of it was heard.
    for (let i = 0; i < 20; i++) emit(audio);
    say(0.1, 8);
    expect([playing, call.state, call.turns[1]!.end]).toEqual([false, 'hearing', 'interrupted']);
    expect(types()).toContain('response.cancel');
    emit({ type: 'response.output_text.delta', delta: ' two' });
    emit(audio);
    done(30);
    expect([playing, call.turns[1]!.text]).toEqual([false, 'One']);
    say(0.1, 10);
    say(0.001, 19);
    emit({ type: 'response.output_text.delta', delta: 'Next' });
    expect(call.turns.at(-1)!.text).toBe('Next');
    call.interrupt();
    expect(call.state).toBe('listening');
  });

  it('waits longer after a few words, and takes a question with a pause in it as one', async () => {
    const call = await start();
    say(0.1, 20);
    say(0.001, 14);
    expect(call.state).toBe('hearing');
    say(0.001, 5);
    expect(call.state).toBe('thinking');
    // They go on: both parts are one question, before a word of the answer was heard.
    say(0.1, 20);
    expect([call.state, call.turns.length, call.turns[0]!.who]).toEqual(['hearing', 1, 'you']);
    expect(types().filter((t) => t === 'response.cancel')).toHaveLength(1);
    say(0.1, 20);
    say(0.001, 13);
    // More has been said now, so the usual pause is enough.
    expect(call.state).toBe('thinking');
    done(0);
    emit({ type: 'response.output_text.delta', delta: 'All of it' });
    done(9);
    expect(call.turns).toMatchObject([{ who: 'you', seconds: expect.closeTo(3.95, 0) }, { who: 'model', text: 'All of it' }]);
    expect(call.messages().map((m) => [m.role, m.audio?.length ?? 0])).toEqual([['user', 1], ['assistant', 0]]);
    // Much later it is a question of its own.
    playing = false;
    sound.quiet();
    ask();
    expect(call.turns.filter((t) => t.who === 'you')).toHaveLength(2);
  });

  it('lets a short noise pass: the answer only becomes softer for a moment', async () => {
    const call = await start();
    ask();
    emit({ type: 'response.output_text.delta', delta: 'One' });
    for (let i = 0; i < 20; i++) emit(audio);
    say(0.1, 5);
    expect([playing, soft, call.state]).toEqual([true, true, 'speaking']);
    say(0.001, 19);
    expect([playing, soft, call.state, call.turns.length]).toEqual([true, false, 'speaking', 2]);
    expect(types()).not.toContain('response.cancel');
    // Knocks do not even do that.
    for (let i = 0; i < 20; i++) sound.heard(knock(0.3));
    expect([playing, soft]).toEqual([true, false]);
    // The answer ends while somebody begins to speak: that is the next question.
    say(0.1, 5);
    done(20);
    playing = false;
    sound.quiet();
    say(0.1, 6);
    expect([soft, call.state]).toEqual([false, 'hearing']);
    say(0.001, 19);
    expect(call.turns.at(-2)).toMatchObject({ who: 'you', seconds: expect.closeTo(0.6, 0) });
  });

  it('does not listen while muted, or to an answer when that is switched off', async () => {
    const call = await start();
    call.mute();
    ask();
    expect(types()).toEqual(['session.update']);
    call.mute();
    call.voiceStops = false;
    ask();
    emit(audio);
    say(0.2, 20);
    expect(call.state).toBe('speaking');
  });

  it('ends before the conversation is longer than the model can remember', async () => {
    const call = await start(2048);
    ask();
    emit({ type: 'response.output_text.delta', delta: 'Long' });
    done(740);
    expect([call.state, call.note]).toEqual(['ended', 'full']);
    expect(closed).toEqual(['sound', 'line']);
  });

  it('gives up on an engine that does not answer, and hangs up when nobody speaks', async () => {
    const call = await start();
    ask();
    vi.advanceTimersByTime(31_000);
    expect([call.state, call.note]).toEqual(['listening', 'slow']);
    vi.advanceTimersByTime(6000);
    expect([call.state, call.note]).toEqual(['ended', 'lost']);
    const quiet = await start();
    vi.advanceTimersByTime(9000);
    expect(quiet.note).toBe('silent');
    vi.advanceTimersByTime(240_000);
    expect([quiet.state, quiet.note]).toEqual(['ended', 'idle']);
  });

  it('speaks with another voice of the model, also when it is changed during the call', async () => {
    // The live line only knows the first voice, so the model writes and speaks each sentence.
    const asked: { messages: Message[]; instructions?: string }[] = [];
    const chat = { ...backend, async *streamChat(request: { messages: Message[]; instructions?: string }) { asked.push(request); yield { type: 'text' as const, text: 'It is blue. ' }; yield { type: 'text' as const, text: 'Because of the air.' }; } } as typeof backend;
    const call = new Call(chat, model, 8192, open, { voice: 'female', voices: ['female', 'male'] });
    await call.start();
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    ask();
    emit({ type: 'response.output_text.delta', delta: 'Hello Tom.' });
    emit(audio);
    done(9);
    playing = false;
    sound.quiet();
    expect(call.state).toBe('listening');
    closed.length = 0;
    call.setVoice('male');
    expect(closed).toEqual(['line']);
    await Promise.resolve();
    ask();
    await vi.waitFor(() => expect(read.slice(-2)).toEqual(['own male: It is blue.', 'own male: Because of the air.']));
    // What was said before came along: a question with its sound, the answer, and the new question.
    expect(asked[0]!.messages.map((m) => [m.role, m.text, m.audio?.length ?? 0])).toEqual([['user', '', 1], ['assistant', 'Hello Tom.', 0], ['user', '', 1]]);
    expect(asked[0]!.instructions).toContain('phone call');
    await vi.waitFor(() => expect(call.turns.at(-1)!.seconds).toBeCloseTo(0.2));
    expect(call.note).toBe('');
  });

  it('lets Windows read the answers of a model without a voice, sentence by sentence', async () => {
    const writes = { id: 'g', name: 'Gemma', audioOut: false } as Model;
    const call = new Call(backend, writes, 8192, open);
    await call.start();
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    expect(sent[0]).toMatchObject({ session: { output_modalities: ['text'] } });
    ask();
    const write = (delta: string) => emit({ type: 'response.output_text.delta', delta });
    write('It is 3.5 km. ');
    write('Then turn left. नमस्ते मेरे');
    write(' दोस्त');
    done(12);
    await vi.waitFor(() => expect(call.turns[1]!.seconds).toBeCloseTo(0.3));
    expect(read.slice(1)).toEqual(['Heera: It is 3.5 km.', 'Heera: Then turn left.', 'Kalpana: नमस्ते मेरे दोस्त']);
    expect(call.state).toBe('speaking');
    playing = false;
    sound.quiet();
    expect([call.state, call.note]).toEqual(['listening', '']);
    ask();
    write('One sentence here. Another one');
    call.interrupt();
    await vi.advanceTimersByTimeAsync(10);
    expect([playing, call.state]).toEqual([false, 'listening']);
    const mute = new Call({ ...backend, windowsVoices: async () => [] }, writes, 8192, open);
    await mute.start();
    expect(mute.note).toBe('voiceless');
  });

  it('speaks faster, and with the voice that was chosen', async () => {
    const writes = { id: 'g', name: 'Gemma', audioOut: false } as Model;
    const three = { ...backend, windowsVoices: async () => [...await backend.windowsVoices(), { name: 'Zira', language: 'en-US' }] };
    const call = new Call(three, writes, 8192, open, { pace: 1.5, voice: 'Zira' });
    await call.start();
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    ask();
    emit({ type: 'response.output_text.delta', delta: 'Turn left there. नमस्ते मेरे दोस्त। ' });
    done(12);
    // Two sentences of 0.1 seconds.
    await vi.waitFor(() => expect(call.turns[1]!.seconds).toBeGreaterThan(0.12));
    expect(call.turns[1]!.seconds).toBeLessThan(0.18);
    expect(read).toEqual(['Zira:  ', 'Zira: Turn left there.', 'Kalpana: नमस्ते मेरे दोस्त।']);
    // Both can be changed during the call.
    playing = false;
    sound.quiet();
    [call.pace, call.voice] = [1, 'Heera'];
    ask();
    emit({ type: 'response.output_text.delta', delta: 'And then right.' });
    done(5);
    await vi.waitFor(() => expect(call.turns.at(-1)!.seconds).toBeCloseTo(0.1));
    expect(read.at(-1)).toBe('Heera: And then right.');
    // A model with a voice of its own plays the end of its answer too.
    const own = new Call(backend, model, 8192, open, { pace: 1.5, voice: 'female', voices: ['female', 'male'] });
    await own.start();
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    expect(sent.at(-1)).toMatchObject({ session: { output_modalities: ['text', 'audio'] } });
    ask();
    for (let i = 0; i < 10; i++) emit(audio);
    done(9);
    expect(own.turns[1]!.seconds).toBeCloseTo(0.5 / 1.5, 1);
  });

  it('keeps what is said before the model is ready, from the bell on', async () => {
    hums.length = 0;
    let made: (phrases: []) => void = () => {};
    const call = new Call(backend, model, 8192, open);
    const starting = call.start(new Promise((done) => { made = done; }));
    await vi.advanceTimersByTimeAsync(0);
    // The microphone and the bell do not wait for the engine.
    expect([call.state, hums]).toEqual(['connecting', ['chime join']]);
    ask();
    call.mute();
    say(0.1, 20);
    call.mute();
    expect(sent).toEqual([]);
    made([]);
    await starting;
    emit({ type: 'open' });
    emit({ type: 'session.updated' });
    expect(call.state).toBe('thinking');
    expect(types()).toEqual(['session.update', 'input_audio_buffer.commit', 'response.create']);
    expect(call.turns.map((t) => t.who)).toEqual(['you', 'model']);
    // Only what was said while the microphone was on.
    expect(call.turns[0]!.seconds).toBeCloseTo(1, 0);
    // One bell, not a second one.
    expect(hums.filter((h) => h === 'chime join')).toHaveLength(1);
    // Hung up while it still waits: no line is opened.
    let opened = 0;
    const gone = new Call({ ...backend, openLine: (...args) => { opened++; return backend.openLine(...args); } }, model, 8192, open);
    const waiting = gone.start(new Promise((done) => { made = done; }));
    await vi.advanceTimersByTimeAsync(0);
    gone.hangUp();
    made([]);
    await waiting;
    expect([opened, gone.state]).toEqual([0, 'ended']);
  });

  it('says when the line is refused or lost, and cancels an answer before it hangs up', async () => {
    const refused = new Call(backend, model, 8192, open);
    await refused.start();
    lose();
    expect(refused.note).toBe('refused');
    const second = new Call(backend, model, 8192, open);
    await second.start();
    emit({ type: 'error', error: { code: 'line_busy' } });
    expect(second.note).toBe('occupied');
    const call = await start();
    ask();
    call.hangUp();
    expect(types().at(-1)).toBe('response.cancel');
    expect((await start(1000)).note).toBe('full');
  });

  it('takes typed questions, also while it speaks or hears', async () => {
    const call = await start();
    call.say('  ');
    expect(call.turns).toHaveLength(0);
    call.say('Order 7Q-22');
    expect(sent.slice(-2)).toMatchObject([{ type: 'conversation.item.create', item: { role: 'user', content: [{ type: 'input_text', text: 'Order 7Q-22' }] } }, { type: 'response.create' }]);
    expect(call.state).toBe('thinking');
    emit({ type: 'response.output_text.delta', delta: 'Found' });
    emit(audio);
    call.say('And 8?');
    expect(types().slice(-3)).toEqual(['response.cancel', 'conversation.item.create', 'response.create']);
    // The end of the first answer still comes, and then the second.
    done(5);
    emit({ type: 'response.output_text.delta', delta: 'Also' });
    emit(audio);
    expect(call.turns.map((t) => [t.who, t.text, t.end])).toEqual([['you', 'Order 7Q-22', undefined], ['model', 'Found', 'interrupted'], ['you', 'And 8?', undefined], ['model', 'Also', undefined]]);
    done(5);
    playing = false;
    sound.quiet();
    say(0.1, 10);
    expect(call.state).toBe('hearing');
    call.say('Typed instead');
    expect(call.turns.filter((t) => t.who === 'you')).toHaveLength(3);
    expect(call.messages()[0]).toMatchObject({ role: 'user', text: 'Order 7Q-22', spoken: { at: 0 } });
    expect(call.messages()[0]).not.toHaveProperty('audio');
  });

  it('hums only when thinking takes a while, and is quiet when the answer begins', async () => {
    const call = await start();
    hums.length = 0;
    ask();
    vi.advanceTimersByTime(500);
    emit(audio);
    vi.advanceTimersByTime(1000);
    expect(hums).not.toContain('bells');
    expect(hums.at(-1)).toBe('calm');
    done(9);
    playing = false;
    sound.quiet();
    hums.length = 0;
    ask();
    vi.advanceTimersByTime(800);
    expect(hums.at(-1)).toBe('bells');
    call.setTune('typing');
    expect(hums.at(-1)).toBe('typing');
    call.interrupt();
    expect(hums.at(-1)).toBe('calm');
  });

  it('signals joining, muting and leaving, and plays music while one is muted', async () => {
    hums.length = 0;
    const call = await start();
    expect(hums).toContain('chime join');
    call.mute();
    expect(hums.slice(-2)).toEqual(['chime mute', 'music']);
    // Not over an answer, and again after it.
    call.say('Hello');
    emit({ type: 'response.output_text.delta', delta: 'Hi' });
    emit(audio);
    expect(hums.at(-1)).toBe('calm');
    done(5);
    playing = false;
    sound.quiet();
    expect(hums.at(-1)).toBe('music');
    call.mute();
    expect(hums.slice(-2)).toEqual(['chime unmute', 'calm']);
    // The space bar makes no noise.
    hums.length = 0;
    call.setHold(true);
    call.press(true);
    call.press(false);
    expect(hums.filter((h) => h !== 'calm')).toEqual([]);
    call.setHold(false);
    call.setMusic(false);
    call.mute();
    expect(hums.filter((h) => h === 'music' || h === 'chime mute')).toEqual([]);
    call.setMusic(true);
    call.hangUp();
    expect(hums).toContain('chime leave');
    expect(hums.at(-1)).not.toBe('music');
  });

  it('hears only while the space bar is held, and counts its answers and memory', async () => {
    const call = await start(4000);
    call.setHold(true);
    say(0.1, 30);
    expect([call.state, call.muted, call.turns.length]).toEqual(['listening', true, 0]);
    call.press(true);
    say(0.1, 20);
    expect(call.state).toBe('hearing');
    // Letting go ends the question at once.
    call.press(false);
    expect(call.state).toBe('thinking');
    expect(call.memory).toBeGreaterThan(0);
    emit(audio);
    done(20);
    expect(call.answers).toBe(1);
    expect(call.usual).toBeGreaterThanOrEqual(0);
    let ended = 0;
    call.onended = () => ended++;
    call.hangUp();
    call.hangUp();
    expect(ended).toBe(1);
  });

  it('thinks before it answers, if it can and should', async () => {
    const asked: ChatRequest[] = [];
    const chat = async function* (request: ChatRequest) {
      asked.push(structuredClone(request));
      yield { type: 'thinking', text: 'A sum. ' } as const;
      yield { type: 'text', text: 'Five cents, that is the ball.' } as const;
      yield { type: 'stats', stats: { tokens: 900, perSecond: 40 } } as const;
    };
    const call = new Call({ ...backend, streamChat: chat, openLine: () => { throw new Error('not used'); } }, { id: 'g', name: 'Gemma', thinking: true, audioOut: false } as Model, 8192, open, { effort: 'on' });
    expect(call.canThink).toBe(true);
    await call.start();
    await vi.waitFor(() => expect(call.state).toBe('listening'));
    ask();
    await vi.waitFor(() => expect(call.turns[1]?.seconds).toBeGreaterThan(0));
    expect(asked[0]).toMatchObject({ modelId: 'g', effort: 'on', instructions: expect.stringContaining('phone call'), messages: [{ role: 'user', audio: [expect.stringMatching(/^data:audio\/wav/)] }] });
    // Many thoughts are no answer that is too long.
    expect(call.turns[1]).toMatchObject({ thought: 'A sum. ', text: 'Five cents, that is the ball.' });
    expect(call.turns[1]!.end).toBeUndefined();
    playing = false;
    sound.quiet();
    call.effort = 'off';
    call.say('Sure?');
    await vi.waitFor(() => expect(asked).toHaveLength(2));
    expect(asked[1]).toMatchObject({ effort: 'off', messages: [{ role: 'user' }, { role: 'assistant', text: 'Five cents, that is the ball.' }, { role: 'user', text: 'Sure?' }] });
    expect(call.messages()[1]).toMatchObject({ thinking: 'A sum.' });
  });
});

it('tells the engine to stop before the goodbye, wherever the pieces are cut', async () => {
  const sound = Buffer.concat([Buffer.from([0x81, 0xfe, 0x01, 0x00, 1, 2, 3, 4]), Buffer.alloc(256, 0x88)]);
  const all = Buffer.concat([sound, sound, Buffer.from([0x88, 0x80, 0, 0, 0, 0])]);
  for (const size of [1, 7, 255, 1000]) {
    const through = stopAtGoodbye();
    const seen: Buffer[] = [];
    through.on('data', (d) => seen.push(d));
    for (let at = 0; at < all.length; at += size) through.write(all.subarray(at, at + size));
    await new Promise((resolve) => through.end(resolve));
    const out = Buffer.concat(seen);
    expect(out.subarray(0, 528).equals(all.subarray(0, 528))).toBe(true);
    expect(out.subarray(528 + 6, -6).toString()).toBe('{"type":"response.cancel"}');
  }
});

it('reads texts one after another with a voice of Windows', async ({ skip }) => {
  const reader = new Reader();
  const [voice] = await reader.voices();
  // Windows for servers has none, and the helper must have been built.
  if (!voice) return skip();
  const sounds = await Promise.all(['Hello there.', 'This is a much longer sentence than the first one.', ' '].map((text) => reader.say(text, voice.name)));
  const lengths = sounds.map((sound) => { const wav = readWav(new Uint8Array(sound).buffer)!; return wav.samples.length / wav.rate; });
  expect(lengths[0]).toBeGreaterThan(0.4);
  expect(lengths[1]).toBeGreaterThan(lengths[0]!);
  reader.close();
});

it('finds a link in what was typed, and keeps only the words of its page', () => {
  expect(linkIn('Look at https://example.com/a?b=1. What is it?')).toBe('https://example.com/a?b=1');
  expect(linkIn('No link here')).toBeNull();
  expect(['https://youtu.be/x', 'https://www.youtube.com/watch?v=x', 'https://m.youtube.com/@who', 'https://en.wikipedia.org/wiki/Tide', 'https://a.test/b.pdf', 'https://notyoutube.com/watch'].map(kindOf))
    .toEqual(['a video on YouTube', 'a video on YouTube', 'a channel or list on YouTube', 'an article of Wikipedia', 'a PDF file', 'a page of the website notyoutube.com']);
  const page = 'A title\n\n[Home](https://x.y/) | [About](https://x.y/a)\n\n## Boats\nSee [the list](https://x.y/l) of boats.';
  expect(wordsOf(page)).toBe('A title\nBoats\nSee the list of boats.');
  expect(wordsOf('word '.repeat(2000)).length).toBeLessThan(2410);
});

it('shows as caption what is spoken now, and the thoughts before it', () => {
  const long = `${'One two three four five. '.repeat(12)}The end of it all.`;
  const turn = (heard: number) => ({ state: 'speaking' as const, turns: [{ id: '', who: 'model' as const, text: long, seconds: 1, at: 0, heard }] });
  for (const heard of [0, 10, 120, 260, long.length]) { const { said, coming } = captionOf(turn(heard)); expect(said.length + coming.length).toBeLessThanOrEqual(190); expect(long.replace(/\s+/g, ' ')).toContain(`${said}${coming}`.trim()); }
  expect(captionOf(turn(long.length)).said).toMatch(/The end of it all\.$/);
  expect(captionOf({ state: 'thinking', turns: [{ id: '', who: 'model', text: '', seconds: 0, at: 0, thought: '**Let** me\n* add' }] })).toEqual({ said: '', coming: 'Let me add', thought: true });
  expect(captionOf({ state: 'listening', turns: [] }).coming).toBe('');
});
