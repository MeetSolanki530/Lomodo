import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { switchInk } from '../../bridge/ink.ts';
import { drawn, resampled, terminalSound } from '../../bridge/talk.ts';
import type { Turn } from '../../src/lib/call/call.svelte.ts';

const helper = (...more: string[]) => () => [process.execPath, resolve('tests/fixtures/call.mjs'), ...more];

it('changes the rate of a sound, and keeps its length', () => {
  const tone = Float32Array.from({ length: 1600 }, (_, i) => Math.sin(i / 20));
  const out = resampled(tone, 16_000);
  expect(out).toHaveLength(2400);
  expect(out[1200]).toBeCloseTo(Math.sin(40), 2);
  expect(resampled(tone, 24_000)).toBe(tone);
});

describe('the sound of a call in the terminal', () => {
  it('hears, plays until the end, and can be silenced', async () => {
    const heard: Float32Array[] = [];
    let quiet = 0;
    let lost = 0;
    const sound = await terminalSound(helper())({ heard: (block) => heard.push(block), quiet: () => quiet++, lost: () => lost++ });
    await vi.waitFor(() => expect(heard.length).toBeGreaterThan(2));
    expect(heard[0]).toHaveLength(1200);
    expect(heard[0]![0]).toBeCloseTo(0.5);
    expect([sound.playing(), quiet]).toEqual([false, 0]);
    sound.play(new Float32Array(6000), 24_000);
    expect([sound.playing(), sound.left()]).toEqual([true, 0.25]);
    await vi.waitFor(() => expect(quiet).toBe(1), { timeout: 3000 });
    expect(sound.playing()).toBe(false);
    sound.play(new Float32Array(240_000));
    sound.silence();
    expect(sound.playing()).toBe(false);
    sound.close();
    await new Promise((done) => setTimeout(done, 700));
    expect(lost).toBe(0);
  });
  it('says so when there is no microphone', async () => {
    await expect(terminalSound(helper('broken'))({ heard() {}, quiet() {}, lost() {} })).rejects.toThrow('no microphone');
  });
});

describe('the lines of a call', () => {
  afterEach(() => switchInk(0));
  const turn = (more: Partial<Turn>): Turn => ({ id: 'a', who: 'model', text: '', seconds: 0, at: 0, ...more });
  const call = { state: 'listening' as const, turns: [], muted: false, seconds: 65, pace: 1, note: '' as const };
  it('show the state, the clock and the keys', () => {
    expect(drawn(call, 0, null, 80)).toEqual(['', '■ Listening ▁▁▁  1:05', 'm mute   Esc interrupt   t type   + - speed   q hang up']);
    expect(drawn({ ...call, muted: true, pace: 1.3 }, 0.5, 'Hel', 80)).toEqual(['', '■ You are muted  1:05  1.3×', '> Hel█']);
  });
  it('show the answer up to the word that is spoken, and never more than fits', () => {
    const speaking = { ...call, state: 'speaking' as const, turns: [turn({ text: 'One two three four', heard: 5 })] };
    expect(drawn(speaking, 0, null, 80)[0]).toBe('  One two');
    switchInk(3);
    const long = drawn({ ...speaking, turns: [turn({ text: 'word '.repeat(300), heard: 1500 })] }, 0, null, 40, 5);
    expect(long).toHaveLength(8);
    for (const line of long) expect(line.replace(/\x1b\[[\d;]*m/g, '').length).toBeLessThanOrEqual(40);
  });
});
