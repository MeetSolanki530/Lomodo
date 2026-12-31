import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Aloud } from '../../src/lib/aloud.svelte.ts';
import type { App } from '../../src/lib/app.svelte.ts';
import { wavBytes } from '../../src/lib/wav.ts';

/** Reads with voices of Windows. 'loud' is how strong the sound is. */
let loud = 0.5;
let read: string[] = [];
const app = {
  models: [], windowsVoices: [{ name: 'Heera', language: 'en-IN' }, { name: 'Kalpana', language: 'hi-IN' }], silence() {}, call: null,
  backend: { readAloud: async (text: string, voice: string) => { read.push(`${voice}: ${text}`); return wavBytes(new Float32Array(400).fill(loud), 16_000); } },
} as unknown as App;
const aloud = () => new Aloud(app, () => ({ add() {}, ended: async () => {}, close() {} }));
beforeEach(() => { loud = 0.5; read = []; localStorage.clear(); URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn(); });

describe('the page Text to speech, with voices of Windows', () => {
  it('reads each sentence with a voice that knows its letters', async () => {
    const one = aloud();
    one.text = 'आज मौसम बहुत अच्छा है।';
    expect(one.wrong).toBe('');
    await one.start();
    expect(read[0]).toMatch(/^Kalpana: /);
    expect(one.state).toBe('done');
  });
  it('says before it begins that no voice knows the language, or that there are no words', () => {
    const one = aloud();
    (app as { windowsVoices: unknown }).windowsVoices = [{ name: 'Heera', language: 'en-IN' }];
    one.text = 'आज मौसम बहुत अच्छा है।';
    expect(one.wrong).toContain('No voice of Windows');
    one.text = '??? ... !!';
    expect(one.wrong).toBe('There are no words to read.');
    one.text = 'Hello';
    expect(one.wrong).toBe('');
  });
  it('never shows a sound in which nothing is heard', async () => {
    loud = 0;
    const one = aloud();
    one.text = 'नमस्ते';
    await one.start();
    expect([one.sound, one.state]).toEqual([null, 'idle']);
    expect(one.problem).toContain('no sound');
  });
  it('knows that a sound belongs to the text before a change', async () => {
    const one = aloud();
    one.text = 'First text.';
    await one.start();
    expect(one.older).toBe(false);
    one.text = 'Second text.';
    expect(one.older).toBe(true);
    await one.start();
    expect(one.older).toBe(false);
  });
});
