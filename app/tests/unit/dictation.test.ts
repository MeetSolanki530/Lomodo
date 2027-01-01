import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Desk, Dictation, writerFor } from '../../bridge/dictation.ts';
import { Follow, alreadyIn, joined, voiceIn, wordsOf } from '../../bridge/follow.ts';
import type { LocalModel } from '../../bridge/models/library.ts';
import type { Settings } from '../../src/lib/backend/types.ts';

const model = (id: string, more: Partial<LocalModel> = {}) => ({ id, short: id, name: id, transcribes: true, whisper: id.startsWith('whisper'), ...more }) as LocalModel;
const models = [model('gemma', { transcribes: false }), model('ears'), model('whisper-tiny'), model('whisper-base')];

it('takes the chosen model, or a small Whisper', () => {
  expect(writerFor(models, '')?.id).toBe('whisper-base');
  expect(writerFor(models, 'ears')?.id).toBe('ears');
  expect(writerFor(models, 'gone')?.id).toBe('whisper-base');
  expect(writerFor(models.slice(0, 2), '')?.id).toBe('ears');
  expect(writerFor(models.slice(0, 1), '')).toBeUndefined();
});
it('takes TinyASR for a language it knows, and the smallest Whisper for another', () => {
  const fresh = [model('whisper-tiny'), model('tinyasr-en-es', { tiny: true, whisper: true, languages: ['en', 'es'] })];
  expect(['', 'es', 'gu'].map((language) => writerFor(fresh, '', language)?.id)).toEqual(['tinyasr-en-es', 'tinyasr-en-es', 'whisper-tiny']);
  expect(writerFor([...fresh, model('whisper-base')], '', 'en')?.id).toBe('whisper-base');
});
it('leaves out what a model writes about silence', () => {
  expect(['[BLANK_AUDIO]', ' (wind blowing) ', '♪♪', '*coughs*', ' Hello\n there. [Music]'].map(wordsOf)).toEqual(['', '', '', '', 'Hello there.']);
});

describe('following speech', () => {
  const tone = (seconds: number, loud = 0.2) => Float32Array.from({ length: seconds * 16_000 }, (_, i) => loud * Math.sin(i / 6));
  it('knows speech from silence, and how long it has been quiet', () => {
    expect(voiceIn(tone(1, 0.001)).spoken).toBe(false);
    const one = voiceIn(new Float32Array([...tone(1), ...tone(0.7, 0.001)]));
    expect([one.spoken, one.quiet]).toEqual([true, expect.closeTo(0.7, 1)]);
  });
  it('settles what two looks agree on, and everything before a pause', async () => {
    const looks = ['I think we', 'I think we should', 'I think we should go.', 'Then', 'Then we eat.'];
    const heard: [number, string][] = [];
    const told: string[] = [];
    const follow = new Follow(async (sound, before) => { heard.push([sound.length / 16_000, before]); return looks.shift()!; }, (settled) => { if (settled) told.push(settled); });
    follow.live = true;
    const next = async (sound: Float32Array) => { const count = heard.length; follow.add(sound); await vi.waitFor(() => expect(heard.length).toBe(count + 1)); await new Promise((done) => setTimeout(done)); };
    await next(tone(0.5));
    await next(tone(0.5));
    expect(told).toEqual(['I think we']);
    await next(tone(0.7, 0.0005));
    expect(told).toEqual(['I think we', 'should go.']);
    // The next sentence begins anew, and the model knows what was said before.
    await next(tone(0.5));
    expect(heard.at(-1)).toEqual([0.5, 'I think we should go.']);
    follow.add(tone(0.2));
    expect(await follow.finish()).toBe('I think we should go. Then we eat.');
    expect(told.join(' ')).toBe('I think we should go. Then we eat.');
  });
  it('finds its place again when the model writes the beginning differently', () => {
    const place = (heard: string, settled: string) => alreadyIn(heard.split(' '), settled.split(' ').filter(Boolean));
    expect(place('Hi, Priya. Thanks for your message', 'Hi Priya thanks')).toBe(3);
    expect(place('three in the afternoon because', '3 in the')).toBe(3);
    // One word fewer, and one more.
    expect(place('I should go home', 'I think should')).toBe(2);
    expect(place('Well I think we should', 'I think')).toBe(3);
    expect(place('Anything', '')).toBe(0);
  });
  it('gives the last version of the whole text, although a word was settled differently', async () => {
    const looks = ['There car', 'There car is', 'Their car is red.'];
    const told: string[] = [];
    const follow = new Follow(async () => looks.shift()!, (settled) => { if (settled) told.push(settled); });
    follow.live = true;
    for (let i = 0; i < 2; i++) { const left = looks.length; follow.add(tone(0.5)); await vi.waitFor(() => expect(looks.length).toBe(left - 1)); await new Promise((done) => setTimeout(done)); }
    follow.add(tone(0.3), true);
    expect(await follow.finish()).toBe('Their car is red.');
    expect(told.join(' ')).toBe('There car is red.');
  });
  it('never asks about silence, and cuts speech without a pause into short pieces', async () => {
    const long: number[] = [];
    const follow = new Follow(async (sound) => { long.push(sound.length / 16_000); return 'word'; }, () => {});
    follow.add(tone(3, 0.0005));
    await new Promise((done) => setTimeout(done, 10));
    expect(long).toEqual([]);
    // Also when much came at once, because the model was not ready.
    follow.add(tone(25));
    await vi.waitFor(() => expect(long.length).toBeGreaterThan(2));
    await follow.finish();
    expect(Math.max(...long)).toBeLessThanOrEqual(9);
    expect(long.reduce((a, b) => a + b)).toBeGreaterThan(24.9);
    expect(await new Follow(async () => { throw new Error('never'); }, () => {}).finish()).toBe('');
  });
  it('looks at each piece only once while nobody sees the words, and gives them after each pause', async () => {
    const told: string[] = [];
    let looks = 0;
    const follow = new Follow(async () => `piece ${++looks}.`, (settled) => told.push(settled));
    for (let i = 0; i < 4; i++) { follow.add(tone(0.5)); await new Promise((done) => setTimeout(done)); }
    expect(looks).toBe(0);
    follow.add(tone(0.5, 0.0005));
    await vi.waitFor(() => expect(told).toEqual(['piece 1.']));
    follow.add(tone(0.6), true);
    expect(await follow.finish()).toBe('piece 1. piece 2.');
  });
  it('does not repeat words when one look is quite different', async () => {
    const looks = ['we need the number', 'we need the number of the plumber', 'thank you for watching this one', 'we need the number of the plumber who came.'];
    const told: string[] = [];
    const follow = new Follow(async () => looks.shift()!, (settled) => told.push(settled));
    follow.live = true;
    for (let i = 0; i < 3; i++) { const left = looks.length; follow.add(tone(0.5)); await vi.waitFor(() => expect(looks.length).toBe(left - 1)); await new Promise((done) => setTimeout(done)); }
    follow.add(tone(0.3), true);
    expect(await follow.finish()).toBe('we need the number of the plumber who came.');
    expect(told.join(' ')).toBe('we need the number of the plumber who came.');
  });
  it('gives every word once, also where a long sentence is cut', async () => {
    // Two words a second, and the model hears exactly those in the piece. The pieces follow each other in time.
    const words = Array.from({ length: 44 }, (_, i) => `w${i}`);
    const told: string[] = [];
    const all = tone(22);
    for (let i = 0; i < all.length; i++) all[i] = 0.2 * Math.sin(i / 6) + i * 1e-9;
    // Where the piece begins is hidden in the sound itself.
    const follow = new Follow(async (sound) => {
      const begins = Math.round(starts.findLast(([s]) => s === sound[0])?.[1] ?? 0) / 16_000;
      return words.filter((_, i) => i / 2 + 0.25 >= begins && i / 2 + 0.25 < begins + sound.length / 16_000).join(' ');
    }, (settled) => told.push(settled));
    const starts: [number, number][] = Array.from(all, (v, i) => [v, i]);
    follow.live = true;
    for (let at = 0; at < all.length; at += 8000) { follow.add(all.slice(at, at + 8000)); await new Promise((done) => setTimeout(done, 5)); }
    await follow.finish();
    expect(told.join(' ').split(' ')).toEqual(words);
  });
  it('tries again when a pass fails, and loses nothing', async () => {
    let calls = 0;
    const follow = new Follow(async (sound) => { if (++calls < 3) throw new Error('late'); return `${Math.round(sound.length / 1600)} tenths`; }, () => {});
    follow.add(new Float32Array([...tone(1.2), ...tone(0.5, 0.0005)]));
    await vi.waitFor(() => expect(calls).toBe(1));
    expect(await follow.finish()).toBe('17 tenths');
    const dead = new Follow(async () => { throw new Error('gone'); }, () => {});
    dead.add(tone(1), true);
    await expect(dead.finish()).rejects.toThrow('gone');
  });
  it('joins pieces of one sentence', () => {
    expect(joined(['to', 'the', 'client.'], true, false)).toEqual(['to', 'the', 'client']);
    expect(joined(['And', 'Priya', 'knows.'], false, true)).toEqual(['and', 'Priya', 'knows.']);
    expect(joined(['Priya', 'waits...'], true, true)).toEqual(['Priya', 'waits...']);
    expect(joined(['I', 'go?'], true, true)).toEqual(['I', 'go?']);
  });
});

describe('dictation', () => {
  let folder: string;
  let dictation: Dictation;
  let settings: Settings;
  let did: string[];
  let now: string | null;
  let desk: Desk;
  const log = () => (existsSync(join(folder, 'log')) ? readFileSync(join(folder, 'log'), 'utf8').trim().split('\n') : []);
  const start = (...does: string[]) => { dictation = new Dictation(desk, () => [process.execPath, resolve('tests/fixtures/keys.mjs'), join(folder, 'log'), ...does]); dictation.follow(); };
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'dictation-'));
    settings = { dictation: true, dictationKeys: 'f8', dictationModel: '', dictationLanguage: 'en', accent: 'green', iconAccent: '' } as Settings;
    did = [];
    now = 'gemma';
    desk = {
      settings: () => settings, models: () => models, current: () => now, loaded: () => now, busy: () => false,
      load: async (id) => { did.push(`load ${id}`); now = id; }, leave: async (id, next) => { did.push(`leave ${id} for ${next}`); now = next; },
      transcribe: async (wav, language) => { did.push(`write ${wav.length} ${language}`); return ' Hello\nthere. '; },
    };
  });
  afterEach(async () => { dictation.close(); vi.useRealTimers(); await vi.waitFor(() => rmSync(folder, { recursive: true, force: true })); });

  it('loads the model while one speaks, and types the words', async () => {
    start('begin', 'sound');
    await vi.waitFor(() => expect(log()).toContain('type Hello there.'), { timeout: 5000 });
    expect(log().slice(0, 5)).toEqual(['keys f8', 'colour #164e35 #164e35', 'buttons Pause\tGo on\tEnd\tCancel\tClose', 'note Let go to write', 'place Click into a text field first\tOr press the keys again']);
    expect(log()).toContain('show Writing it down');
    // 44 bytes in front of the 16000 of the sound.
    expect(did.filter((d) => d !== 'load whisper-base')).toEqual(['write 16044 en']);
    expect(did[0]).toBe('load whisper-base');
  });
  it('writes while one speaks after a short press, and only the rest at the end', async () => {
    const said = ['The', 'The invoice is', 'The invoice is ready for', 'The invoice is ready for you.'];
    desk.transcribe = async () => said.shift() ?? 'The invoice is ready for you.';
    start('begin', 'free', 'part', 'part', 'part', 'end');
    await vi.waitFor(() => expect(log().at(-1)).toBe('hide'), { timeout: 5000 });
    const typed = log().filter((l) => l.startsWith('type ')).map((l) => l.slice(5));
    expect(typed.length).toBeGreaterThan(1);
    expect(typed.join(' ')).toBe('The invoice is ready for you.');
  });
  it('waits while the keys are held, and types everything once', async () => {
    desk.transcribe = async () => 'All of it at once.';
    start('begin', 'part', 'part', 'part', 'end');
    await vi.waitFor(() => expect(log().at(-1)).toBe('type All of it at once.'), { timeout: 5000 });
    expect(log().filter((l) => l.startsWith('type '))).toHaveLength(1);
  });
  it('loads the model when it is switched on, and lets it go only when it is switched off', async () => {
    start();
    await vi.waitFor(() => expect(log().at(-1)).toBe('ready'), { timeout: 5000 });
    expect(did).toEqual(['load whisper-base']);
    expect(log()).toContain('loading Loading\twhisper-base');
    expect([dictation.keeps('whisper-base'), dictation.keeps('gemma'), dictation.speaking]).toEqual([true, false, false]);
    // Another model was loaded meanwhile. The keys bring this one back.
    now = 'gemma';
    dictation.tell();
    await vi.waitFor(() => expect(log().at(-1)).toBe('loading Loading\twhisper-base'));
    settings.dictation = false;
    now = 'whisper-base';
    dictation.follow();
    await vi.waitFor(() => expect(did.at(-1)).toBe('leave whisper-base for gemma'));
    expect(dictation.keeps('whisper-base')).toBe(false);
  });
  it('brings the model back when the keys are pressed, and holds it while somebody speaks', async () => {
    start('wanted', 'begin');
    await vi.waitFor(() => expect(dictation.speaking).toBe(true), { timeout: 5000 });
    expect(did.every((d) => d === 'load whisper-base')).toBe(true);
    dictation.close();
    expect(dictation.speaking).toBe(false);
  });
  it('says what went wrong', async () => {
    desk.transcribe = async () => '[BLANK_AUDIO]';
    start('silent', 'refused', 'begin', 'sound');
    await vi.waitFor(() => expect(log().at(-1)).toMatch(/^show Nothing was heard\tSpeak/), { timeout: 5000 });
    expect(log()).toEqual(expect.arrayContaining(['show Nothing was heard\tCheck the microphone', 'show Typing is blocked here\tThe program runs as administrator']));
    dictation.close();
    desk.models = () => [];
    start('begin', 'sound');
    await vi.waitFor(() => expect(log().at(-1)).toBe('show No speech model\tDownload Whisper in Lomodo'), { timeout: 5000 });
  });
  it('lets other models in again after a microphone that did not work', async () => {
    for (const trouble of ['microphone There is none.', 'silent']) {
      start('begin', trouble);
      await vi.waitFor(() => expect(log().at(-1)).toMatch(/^show /), { timeout: 5000 });
      expect(dictation.speaking).toBe(false);
      dictation.close();
      rmSync(join(folder, 'log'), { force: true });
    }
  });
  it('does not push out a chat model because of another setting', async () => {
    start();
    await vi.waitFor(() => expect(did).toEqual(['load whisper-base']));
    now = 'gemma';
    settings.accent = 'blue';
    dictation.follow();
    await new Promise((done) => setTimeout(done, 50));
    expect(did).toHaveLength(1);
    // Another speech model is loaded at once.
    settings.dictationModel = 'whisper-tiny';
    dictation.follow();
    await vi.waitFor(() => expect(did.at(-1)).toBe('load whisper-tiny'));
    settings.dictationModel = 'whisper-base';
    dictation.follow();
    await vi.waitFor(() => expect(did.at(-1)).toBe('load whisper-base'));
    // The chat model comes back, not the other speech model.
    settings.dictation = false;
    dictation.follow();
    await vi.waitFor(() => expect(did.at(-1)).toBe('leave whisper-base for gemma'));
  });
  it('stops a model that is still loading at once, and begins anew when it is switched on again', async () => {
    const coming: (() => void)[] = [];
    desk.load = async (id) => { did.push(`load ${id}`); await new Promise<void>((ok) => coming.push(ok)); };
    start();
    await vi.waitFor(() => expect(did).toEqual(['load whisper-base']));
    settings.dictation = false;
    dictation.follow();
    // Not first loaded to the end.
    expect(did).toEqual(['load whisper-base', 'leave whisper-base for gemma']);
    settings.dictation = true;
    dictation.follow();
    await vi.waitFor(() => expect(did.at(-1)).toBe('load whisper-base'));
    // The stopped one ends, which says nothing about the new one.
    coming[0]!();
    await new Promise((done) => setTimeout(done, 20));
    expect(dictation.keeps('whisper-base')).toBe(true);
    now = 'whisper-base';
    coming[1]!();
    await vi.waitFor(() => expect(log().at(-1)).toBe('ready'), { timeout: 5000 });
    expect(did.filter((d) => d.startsWith('load'))).toHaveLength(2);
  });
  it('loads it again when it is switched off and on at once', async () => {
    start();
    await vi.waitFor(() => expect(log().at(-1)).toBe('ready'), { timeout: 5000 });
    // As in the engine, where it takes a moment until the model is out.
    desk.leave = async (id, next) => { did.push(`leave ${id}`); await new Promise((done) => setTimeout(done, 60)); now = next; };
    for (const dictates of [false, true]) { settings.dictation = dictates; dictation.follow(); }
    await vi.waitFor(() => expect(did).toEqual(['load whisper-base', 'leave whisper-base', 'load whisper-base']));
    expect(now).toBe('whisper-base');
  });
  it('does not load after all when it was switched off while an answer was being written', async () => {
    let busy = true;
    desk.busy = () => busy;
    start();
    settings.dictation = false;
    dictation.follow();
    busy = false;
    await new Promise((done) => setTimeout(done, 350));
    expect(did.filter((d) => d.startsWith('load'))).toEqual([]);
  });
  it('asks nothing any more after the app was closed', () => {
    dictation = new Dictation({ ...desk, settings: () => { throw new Error('database is not open'); } }, () => [process.execPath, '--version']);
    dictation.close();
    expect(() => dictation.follow()).not.toThrow();
  });
  it('runs nothing while it is switched off', async () => {
    settings.dictation = false;
    start('begin');
    await new Promise((done) => setTimeout(done, 400));
    expect([log(), did]).toEqual([[], []]);
  });
});
