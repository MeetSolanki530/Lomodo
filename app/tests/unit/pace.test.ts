import { describe, expect, it } from 'vitest';
import { Pace, paces } from '../../src/lib/call/pace.ts';

const RATE = 24000;
/** A voice-like tone with overtones, cut into the pieces in which an engine sends it. */
const tone = (seconds: number, pitch = 150) => Float32Array.from({ length: seconds * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * pitch * i) / RATE) + 0.1 * Math.sin((4 * Math.PI * pitch * i) / RATE));
function through(pace: Pace, sound: Float32Array, piece = 1920) {
  const out: number[] = [];
  for (let at = 0; at < sound.length; at += piece) out.push(...pace.push(sound.slice(at, at + piece), RATE, at + piece >= sound.length));
  return Float32Array.from(out);
}
const pitchOf = (sound: Float32Array) => { let up = 0; for (let i = 1; i < sound.length; i++) if (sound[i - 1]! < 0 && sound[i]! >= 0) up++; return (up * RATE) / sound.length; };

describe('how fast a voice speaks', () => {
  it('changes the length and keeps the pitch', () => {
    for (const speed of paces) {
      const pace = new Pace();
      pace.speed = speed;
      const out = through(pace, tone(3));
      expect(out.length / RATE, `length at ${speed}`).toBeCloseTo(3 / speed, 1);
      expect(Math.abs(pitchOf(out) - 150), `pitch at ${speed}`).toBeLessThan(3);
      // No clicks where the pieces meet, and as loud as before.
      let jump = 0; for (let i = 1; i < out.length; i++) jump = Math.max(jump, Math.abs(out[i]! - out[i - 1]!));
      expect(jump).toBeLessThan(0.04);
      expect(Math.max(...out.slice(1000, 20000))).toBeGreaterThan(0.3);
    }
  });
  it('leaves the usual speed untouched, and changes in the middle without losing sound', () => {
    const pace = new Pace();
    const sound = tone(1);
    expect(through(pace, sound)).toEqual(sound);
    pace.speed = 1.5;
    const first = pace.push(sound, RATE);
    pace.speed = 1;
    const rest = pace.push(sound, RATE, true);
    expect((first.length + rest.length) / RATE).toBeCloseTo(1 / 1.5 + 1, 1);
  });
  it('gives out short sounds whole, and forgets an answer that was interrupted', () => {
    const pace = new Pace();
    pace.speed = 1.3;
    expect(pace.push(tone(0.01), RATE, true)).toHaveLength(240);
    pace.push(tone(0.1), RATE);
    pace.clear();
    expect(pace.push(new Float32Array(0), RATE, true)).toHaveLength(0);
  });
  it('is far quicker than the speech itself', () => {
    const pace = new Pace();
    pace.speed = 1.3;
    const sound = tone(10);
    const began = performance.now();
    pace.push(sound, RATE, true);
    expect(performance.now() - began).toBeLessThan(2000);
  });
});
