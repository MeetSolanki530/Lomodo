import { expect, it } from 'vitest';
import { isSilent, joinText, splitSpeech } from '../../src/lib/transcript.ts';
import { readWav, wavBytes } from '../../src/lib/wav.ts';

const rate = 1000;
/** Loud, with pauses of 200 ms that start at these seconds. */
const speech = (seconds: number, pauses: number[]) => Float32Array.from({ length: seconds * rate }, (_, i) => (pauses.some((p) => i >= p * rate && i < (p + 0.2) * rate) ? 0 : 0.5));

it('cuts in the pauses, keeps every sample, and never exceeds the longest piece', () => {
  const samples = speech(70, [5, 25, 52]);
  const pieces = splitSpeech(samples, rate);
  expect(pieces.map((p) => p.length / rate).map((s) => +s.toFixed(1))).toEqual([25.1, 27, 17.9]);
  expect(pieces.reduce((n, p) => n + p.length, 0)).toBe(samples.length);
  for (const all of [splitSpeech(speech(95, []), rate), splitSpeech(new Float32Array(95 * rate), rate)]) {
    expect(all.every((p) => p.length > 0 && p.length <= 30 * rate)).toBe(true);
    expect(all.reduce((n, p) => n + p.length, 0)).toBe(95 * rate);
  }
  expect(splitSpeech(speech(3, []), rate)).toHaveLength(1);
  expect(splitSpeech(new Float32Array(0), rate)).toEqual([]);
});

it('knows silence, and joins text with and without spaces', () => {
  expect([isSilent(new Float32Array(100)), isSilent(speech(1, []))]).toEqual([true, false]);
  expect(joinText(joinText('', ' One. '), 'Two.')).toBe('One. Two.');
  expect(joinText('One.', '  ')).toBe('One.');
  expect(joinText('你好。', '再见。')).toBe('你好。再见。');
});

it('reads WAV files with one or two channels, and nothing else', () => {
  const back = readWav(wavBytes(Float32Array.from([0, 0.5, -0.5]), 8000))!;
  expect(back.rate).toBe(8000);
  [0, 0.5, -0.5].forEach((n, i) => expect(back.samples[i]).toBeCloseTo(n, 3));
  const stereo = wavBytes(Float32Array.from([0.5, 0.1, -0.5, -0.1]), 8000);
  new DataView(stereo).setUint16(22, 2, true);
  expect([...readWav(stereo)!.samples].map((n) => +n.toFixed(2))).toEqual([0.3, -0.3]);
  // A size that was never filled in.
  const open = wavBytes(new Float32Array(10), 8000);
  new DataView(open).setUint32(40, 0xffffffff, true);
  expect(readWav(open)!.samples).toHaveLength(10);
  expect(readWav(new ArrayBuffer(100))).toBeNull();
  expect(readWav(new ArrayBuffer(3))).toBeNull();
});
