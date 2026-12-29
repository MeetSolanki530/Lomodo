import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Desk, Dictation, wordsOf, writerFor } from '../../bridge/dictation.ts';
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
it('leaves out what a model writes about silence', () => {
  expect(['[BLANK_AUDIO]', ' (wind blowing) ', '♪♪', '*coughs*', ' Hello\n there. [Music]'].map(wordsOf)).toEqual(['', '', '', '', 'Hello there.']);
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
      settings: () => settings, models: () => models, current: () => now, busy: () => false,
      load: async (id) => { did.push(`load ${id}`); now = id; }, leave: async (id, next) => { did.push(`leave ${id} for ${next}`); now = next; },
      transcribe: async (wav, language) => { did.push(`write ${wav.length} ${language}`); return ' Hello\nthere. '; },
    };
  });
  afterEach(async () => { dictation.close(); vi.useRealTimers(); await vi.waitFor(() => rmSync(folder, { recursive: true, force: true })); });

  it('loads the model while one speaks, and types the words', async () => {
    start('begin', 'sound');
    await vi.waitFor(() => expect(log()).toContain('type Hello there.'), { timeout: 5000 });
    expect(log().slice(0, 3)).toEqual(['keys f8', 'colour #164e35', 'note Let go to write it']);
    expect(log().at(-2)).toBe('show Writing it down');
    // 44 bytes in front of the 16000 of the sound.
    expect(did.filter((d) => d !== 'load whisper-base')).toEqual(['write 16044 en']);
    expect(did[0]).toBe('load whisper-base');
  });
  it('gives the place back to the model from before', async () => {
    const timer = vi.spyOn(globalThis, 'setTimeout');
    start('begin', 'sound');
    await vi.waitFor(() => expect(log()).toContain('type Hello there.'), { timeout: 5000 });
    const rest = timer.mock.calls.find(([, wait]) => wait === 60_000)![0] as () => void;
    rest();
    await vi.waitFor(() => expect(did.at(-1)).toBe('leave whisper-base for gemma'));
    timer.mockRestore();
  });
  it('says what went wrong', async () => {
    desk.transcribe = async () => '[BLANK_AUDIO]';
    start('silent', 'refused', 'sound');
    await vi.waitFor(() => expect(log().at(-1)).toMatch(/^show Nothing was heard\tSpeak/), { timeout: 5000 });
    expect(log()).toEqual(expect.arrayContaining(['show Nothing was heard\tCheck the microphone', 'show Windows did not allow typing there\tThe program runs as administrator']));
    dictation.close();
    desk.models = () => [];
    start('sound');
    await vi.waitFor(() => expect(log().at(-1)).toBe('show That did not work.\tDownload a Whisper model first.'), { timeout: 5000 });
  });
  it('runs nothing while it is switched off', async () => {
    settings.dictation = false;
    start('begin');
    await new Promise((done) => setTimeout(done, 400));
    expect([log(), did]).toEqual([[], []]);
  });
});
