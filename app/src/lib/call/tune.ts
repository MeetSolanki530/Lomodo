/** What is heard while the model thinks. 'voice' says a few words in its own voice, then plays soft bells. */
export type Tune = 'voice' | 'bells' | 'music' | 'typing' | 'off';
export const tunes: Tune[] = ['voice', 'bells', 'music', 'typing', 'off'];
export interface Phrase { samples: Float32Array; rate: number }

const FIVE = [392, 440, 523.25, 587.33, 659.25, 783.99];
const MELODY = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 659.25, 523.25];
/** Seconds between two notes, or two bursts of keys. */
const pace = { bells: 0.48, music: 0.4, typing: 0.9 };

/** Short signals of a call, as pitches that follow each other. */
export type Chime = 'join' | 'mute' | 'unmute' | 'leave';
const chimes: Record<Chime, number[]> = { join: [523.25, 659.25, 783.99, 1046.5], mute: [659.25, 493.88], unmute: [493.88, 659.25], leave: [783.99, 659.25, 523.25] };
const APART = 0.13;
/** Gives back how many seconds it takes. */
export function ring(context: AudioContext, out: AudioNode, chime: Chime): number {
  const pitches = chimes[chime];
  pitches.forEach((pitch, i) => {
    const at = context.currentTime + 0.02 + i * APART;
    for (const [part, loud] of [[1, 0.11], [2.01, 0.035]] as const) {
      const [tone, fade] = [context.createOscillator(), context.createGain()];
      tone.frequency.value = pitch * part;
      fade.gain.setValueAtTime(0, at);
      fade.gain.linearRampToValueAtTime(loud, at + 0.012);
      fade.gain.exponentialRampToValueAtTime(0.0005, at + 0.55);
      tone.connect(fade).connect(out);
      tone.start(at);
      tone.stop(at + 0.6);
    }
  });
  return pitches.length * APART + 0.6;
}

/** Plays into 'out' until the function it gives back is called. Everything is made here, so there is no sound file. */
export function startTune(context: AudioContext, out: AudioNode, tune: Exclude<Tune, 'off'>, phrase?: Phrase): () => void {
  const volume = context.createGain();
  volume.connect(out);
  const note = (pitch: number, at: number, length: number, loud: number) => {
    const [tone, fade] = [context.createOscillator(), context.createGain()];
    tone.frequency.value = pitch;
    fade.gain.setValueAtTime(0, at);
    fade.gain.linearRampToValueAtTime(loud, at + 0.02);
    fade.gain.exponentialRampToValueAtTime(0.0005, at + length);
    tone.connect(fade).connect(volume);
    tone.start(at);
    tone.stop(at + length + 0.05);
  };
  const bell = (pitch: number, at: number, loud = 0.07) => { note(pitch, at, 1.3, loud); note(pitch * 2.01, at, 0.7, loud * 0.3); };
  const key = (at: number) => {
    const length = Math.floor(context.sampleRate * 0.035);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.16));
    const [hit, shape, fade] = [context.createBufferSource(), context.createBiquadFilter(), context.createGain()];
    hit.buffer = buffer;
    shape.type = 'bandpass';
    shape.frequency.value = 1500 + Math.random() * 1400;
    fade.gain.value = 0.1 + Math.random() * 0.08;
    hit.connect(shape).connect(fade).connect(volume);
    hit.start(at);
  };

  let begins = context.currentTime + 0.05;
  if (tune === 'voice' && phrase) {
    const buffer = context.createBuffer(1, phrase.samples.length, phrase.rate);
    buffer.copyToChannel(phrase.samples as Float32Array<ArrayBuffer>, 0);
    const words = context.createBufferSource();
    words.buffer = buffer;
    words.connect(volume);
    words.start(begins);
    begins += buffer.duration + 1;
  }
  const kind = tune === 'voice' ? 'bells' : tune;
  let count = 0;
  const step = () => {
    // A little ahead, so that a busy page does not make it stumble.
    while (begins < context.currentTime + 0.6) {
      if (kind === 'bells') bell(FIVE[Math.floor(Math.random() * FIVE.length)]!, begins, count % 4 ? 0.05 : 0.075);
      else if (kind === 'music') bell(MELODY[count % MELODY.length]!, begins, 0.055);
      else { let at = begins; for (let n = 3 + Math.floor(Math.random() * 4); n; n--) { key(at); at += 0.09 + Math.random() * 0.1; } }
      begins += pace[kind];
      count++;
    }
  };
  step();
  const timer = setInterval(step, 200);
  return () => {
    clearInterval(timer);
    // The answer begins, so the tune fades instead of breaking off.
    volume.gain.setTargetAtTime(0, context.currentTime, 0.06);
    setTimeout(() => volume.disconnect(), 400);
  };
}
