import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Reader } from '../../bridge/api/reader.ts';
import { stopAtGoodbye } from '../../bridge/api/live.ts';
import type { LiveEvent, Model } from '../../src/lib/backend/types.ts';
import { Call } from '../../src/lib/call/call.svelte.ts';
import { isForeign, spokenBy } from '../../src/lib/call/languages.ts';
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
    expect(feed(finder, 0.002, 12)).toContain('end');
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
    const own = spokenBy({ id: 'x', name: 'LFM3 Omni 2B' })!;
    expect(own).toContain('Turkish');
    expect(isForeign('સમજો માં સામાન્ય રીતે', own)).toBe(true);
    expect(isForeign('Привет, как дела?', own)).toBe(true);
    for (const text of ['Hello there!', 'Καλημέρα σας', 'こんにちは、元気ですか', '안녕하세요', '你好，很高兴见到你', 'مرحبا كيف حالك', '12 + 3 = 15', 'Goodbye in Hindi is अलविदा, by the way.']) expect(isForeign(text, own), text).toBe(false);
  });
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
    return { play: () => { playing = true; }, silence: () => { playing = false; }, playing: () => playing, soften: (on: boolean) => { soft = on; }, level: () => (playing ? 0.05 : 0), left: () => (playing ? 0.02 : 0), spectrum: () => new Float32Array(14), close: () => closed.push('sound') };
  };
  const backend = { windowsVoices: async () => [{ name: 'Heera', language: 'en-IN' }, { name: 'Kalpana', language: 'hi-IN' }], readAloud: async (text: string, voice: string) => { read.push(`${voice}: ${text}`); return wav; }, openLine: (onEvent: typeof emit, onLost: () => void) => { emit = onEvent; lose = onLost; return { send: (event: Record<string, unknown>) => void sent.push(event), close: () => closed.push('line') }; } };
  const types = () => sent.map((e) => e.type).filter((t) => t !== 'input_audio_buffer.append');
  const say = (level: number, blocks: number) => { for (let i = 0; i < blocks; i++) sound.heard(block(level)); };
  const ask = () => { say(0.1, 20); say(0.001, 12); };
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
    emit(audio);
    say(0.1, 8);
    expect([playing, call.state, call.turns[1]!.end]).toEqual([false, 'hearing', 'interrupted']);
    expect(types()).toContain('response.cancel');
    emit({ type: 'response.output_text.delta', delta: ' two' });
    emit(audio);
    done(30);
    expect([playing, call.turns[1]!.text]).toEqual([false, 'One']);
    say(0.1, 10);
    say(0.001, 12);
    emit({ type: 'response.output_text.delta', delta: 'Next' });
    expect(call.turns.at(-1)!.text).toBe('Next');
    call.interrupt();
    expect(call.state).toBe('listening');
  });

  it('lets a short noise pass: the answer only becomes softer for a moment', async () => {
    const call = await start();
    ask();
    emit({ type: 'response.output_text.delta', delta: 'One' });
    emit(audio);
    say(0.1, 5);
    expect([playing, soft, call.state]).toEqual([true, true, 'speaking']);
    say(0.001, 12);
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
    say(0.001, 12);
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

  it('says when the line is refused or lost, and cancels an answer before it hangs up', async () => {
    const refused = new Call(backend, model, 8192, open);
    await refused.start();
    lose();
    expect(refused.note).toBe('refused');
    const call = await start();
    ask();
    call.hangUp();
    expect(types().at(-1)).toBe('response.cancel');
    expect((await start(1000)).note).toBe('full');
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
