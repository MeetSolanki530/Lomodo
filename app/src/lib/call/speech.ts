/** Sound of a call: one channel, in the only rate that live voice takes. */
export const RATE = 24_000;
/** Samples that are looked at together: a twentieth of a second. */
export const BLOCK = RATE / 20;
const blocks = (seconds: number) => Math.round((seconds * RATE) / BLOCK);

const PAUSE = blocks(0.6);
/** The engine takes no longer question. */
export const LONGEST_QUESTION = 30;
const LONGEST = blocks(LONGEST_QUESTION);
/** Shorter noise is a click or a cough. */
const SHORTEST = blocks(0.2);
/** What was said just before it was recognised as speech. */
const BEFORE = blocks(0.4);
const QUIETEST = 0.012;

export const loudness = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / (samples.length || 1));

export type Heard =
  | { type: 'nothing' }
  | { type: 'speech'; sound: Float32Array[]; begins: boolean }
  /** The speaker made a pause, of so many seconds. 'noise' was too short to be a word. */
  | { type: 'end' | 'noise'; pause: number };

/** Finds in the sound of the microphone where somebody speaks. The engine leaves this to its clients. */
export class SpeechFinder {
  speaking = false;
  #room = 0.004;
  #echo = 0;
  #loud = 0;
  #hits = 0;
  #quiet = 0;
  #length = 0;
  #before: Float32Array[] = [];

  /** 'playing' is how loud the model is at this moment. Its voice may come back through the microphone. */
  hear(block: Float32Array, playing = 0): Heard {
    const level = loudness(block);
    if (this.speaking) {
      this.#length++;
      if (level > this.#least(0)) { this.#quiet = 0; this.#hits++; } else this.#quiet++;
      if (this.#quiet >= PAUSE || this.#length >= LONGEST) {
        const pause = (this.#quiet * BLOCK) / RATE;
        return { type: this.stop() ? 'end' : 'noise', pause };
      }
      return { type: 'speech', sound: [block], begins: false };
    }
    const hit = level > this.#least(playing);
    if (playing) { if (!hit) this.#echo = this.#echo * 0.9 + level * 0.1; } else {
      this.#echo *= 0.98;
      this.#room = Math.min(0.03, this.#room * 0.98 + level * 0.02);
    }
    this.#before.push(block);
    if (this.#before.length > BEFORE) this.#before.shift();
    this.#loud = hit ? this.#loud + 1 : Math.max(0, this.#loud - 1);
    if (this.#loud < (playing ? 4 : 2)) return { type: 'nothing' };
    const sound = this.#before;
    this.speaking = true;
    this.#hits = this.#loud;
    this.#length = sound.length;
    this.#before = [];
    this.#quiet = this.#loud = 0;
    return { type: 'speech', sound, begins: true };
  }

  /** Forgets the speaker. Says whether there was enough for a question. */
  stop(): boolean {
    const enough = this.speaking && this.#hits >= SHORTEST;
    this.speaking = false;
    this.#before = [];
    this.#loud = this.#quiet = this.#hits = 0;
    return enough;
  }

  #least(playing: number) {
    return Math.max(QUIETEST, this.#room * 3, ...(playing ? [0.02, this.#echo * 3, playing * 0.3] : []));
  }
}
