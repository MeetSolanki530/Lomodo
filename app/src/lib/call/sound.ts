import { RATE, loudness } from './speech.ts';

/** The microphone and the speaker of a call. */
export interface CallSound {
  play(samples: Float32Array, rate?: number): void;
  /** Ends what is played or waits, at once. */
  silence(): void;
  playing(): boolean;
  /** Plays on, but softly, while it is not sure whether somebody speaks. */
  soften(on: boolean): void;
  /** How loud it plays now, from 0 to 1. */
  level(): number;
  /** Seconds that wait to be played. */
  left(): number;
  /** How strong each part of a voice is now, from deep to high, each from 0 to 1. The list is used again for the next answer. */
  spectrum(who: 'you' | 'model'): Float32Array;
  close(): void;
}
export interface CallSoundEvents {
  heard(block: Float32Array): void;
  /** Everything was played. */
  quiet(): void;
  /** The microphone was unplugged or switched off. */
  lost(): void;
}
/** The part of the sound where voices are, in Hz. */
const LOW = 90;
const HIGH = 6000;
const BANDS = 14;

export type OpenSound = (events: CallSoundEvents) => Promise<CallSound>;

export const openSound: OpenSound = async (events) => {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    // 'true' may only remove the voices of video calls. 'all' also removes what this page plays itself. Older browsers read it as true.
    echoCancellation: 'all' as unknown as boolean, noiseSuppression: true, autoGainControl: true } });
  const end = () => stream.getTracks().forEach((track) => track.stop());
  const context = new AudioContext({ sampleRate: RATE });
  try {
    await context.audioWorklet.addModule('/microphone.js');
  } catch (error) {
    end();
    void context.close();
    throw error;
  }
  const microphone = new AudioWorkletNode(context, 'microphone');
  microphone.port.onmessage = ({ data }) => events.heard(data);
  const source = context.createMediaStreamSource(stream);
  source.connect(microphone);
  stream.getTracks().forEach((track) => track.addEventListener('ended', events.lost));
  const speaker = context.createAnalyser();
  speaker.fftSize = 1024;
  speaker.connect(context.destination);
  // Before the meter, so that the level is what the room hears.
  const volume = context.createGain();
  volume.connect(speaker);
  const listener = context.createAnalyser();
  listener.fftSize = 1024;
  source.connect(listener);
  for (const one of [speaker, listener]) { one.smoothingTimeConstant = 0.6; one.minDecibels = -80; one.maxDecibels = -25; }
  const parts = new Uint8Array(speaker.frequencyBinCount);
  const bands = new Float32Array(BANDS);
  const wave = new Float32Array(speaker.fftSize);
  const waiting = new Set<AudioBufferSourceNode>();
  let until = 0;
  const silence = () => {
    for (const part of waiting) { part.onended = null; part.stop(); }
    waiting.clear();
    until = 0;
  };
  return {
    play(samples, rate = RATE) {
      if (!samples.length) return;
      const buffer = context.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const part = context.createBufferSource();
      part.buffer = buffer;
      part.connect(volume);
      // Each part follows the one before without a gap.
      until = Math.max(until, context.currentTime + 0.05);
      part.start(until);
      until += buffer.duration;
      waiting.add(part);
      part.onended = () => { waiting.delete(part); if (!waiting.size) events.quiet(); };
    },
    silence,
    playing: () => waiting.size > 0,
    soften: (on) => volume.gain.setTargetAtTime(on ? 0.2 : 1, context.currentTime, on ? 0.02 : 0.08),
    left: () => (waiting.size ? Math.max(0, until - context.currentTime) : 0),
    spectrum(who) {
      (who === 'model' ? speaker : listener).getByteFrequencyData(parts);
      const width = RATE / speaker.fftSize;
      // Each step up is the same step for the ear.
      const edge = (band: number) => LOW * (HIGH / LOW) ** (band / BANDS) / width;
      for (let band = 0; band < BANDS; band++) {
        const from = Math.floor(edge(band));
        const to = Math.max(from + 1, Math.floor(edge(band + 1)));
        let sum = 0;
        for (let i = from; i < to; i++) sum += parts[i]!;
        bands[band] = sum / (to - from) / 255;
      }
      return bands;
    },
    level() {
      if (!waiting.size) return 0;
      speaker.getFloatTimeDomainData(wave);
      return loudness(wave);
    },
    close() {
      microphone.port.onmessage = null;
      silence();
      end();
      void context.close();
    },
  };
};

/** Samples as text, 16 bits each, as live voice takes and gives them. */
export function toText(samples: Float32Array): string {
  const bytes = new Uint8Array(new Int16Array(Array.from(samples, (v) => Math.max(-1, Math.min(1, v)) * 0x7fff)).buffer);
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}
export function fromText(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer, 0, bytes.length >> 1), (v) => v / 0x8000);
}
