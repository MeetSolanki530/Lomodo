/** Sound of a call: one channel, in the only rate that live voice takes. */
export const RATE = 24_000;
/** Samples that are looked at together: a twentieth of a second. */
export const BLOCK = RATE / 20;
const blocks = (seconds: number) => Math.round((seconds * RATE) / BLOCK);

const PAUSE = blocks(0.6);
/** After a few words people often stop to think, and go on. */
const LONG_PAUSE = blocks(0.95);
const FEW_WORDS = blocks(1.6);
/** The engine takes no longer question. */
export const LONGEST_QUESTION = 30;
const LONGEST = blocks(LONGEST_QUESTION);
/** Shorter noise is a click or a cough. */
const SHORTEST = blocks(0.2);
/** What was said just before it was recognised as speech. */
const BEFORE = blocks(0.5);

export type Hearing = 'low' | 'normal' | 'high';
interface Level {
  /** Nothing below this counts, and nothing that is not so many times louder than the room. */
  quietest: number; room: number;
  /** Nor what is much quieter than the person who was heard before: others in the room, or a television. */
  person: number;
  /** Blocks with the tone of a voice that are needed. Knocks, keys and fans have none. */
  voiced: number;
  /** Blocks of speech that stop an answer. Until then it only becomes quieter. */
  stops: number;
}
export const levels: Record<Hearing, Level> = {
  low: { quietest: 0.03, room: 5, person: 0.4, voiced: 4, stops: blocks(0.6) },
  normal: { quietest: 0.016, room: 3.5, person: 0.25, voiced: 2, stops: blocks(0.35) },
  // Also whispering, which has no tone.
  high: { quietest: 0.01, room: 2.5, person: 0.08, voiced: 0, stops: blocks(0.3) },
};

export const loudness = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / (samples.length || 1));

/** Whether a block has the tone of a voice, from 80 to 400 Hz: then it repeats itself at that distance. */
export function isVoiced(block: Float32Array): boolean {
  // Every fourth sample is enough for so deep a tone.
  const small = Float32Array.from({ length: block.length >> 2 }, (_, i) => (block[i * 4]! + block[i * 4 + 1]! + block[i * 4 + 2]! + block[i * 4 + 3]!) / 4);
  const middle = small.reduce((sum, v) => sum + v, 0) / small.length;
  for (let i = 0; i < small.length; i++) small[i]! -= middle;
  const rate = RATE / 4;
  for (let lag = Math.floor(rate / 400); lag <= rate / 80; lag++) {
    let same = 0;
    let first = 0;
    let second = 0;
    for (let i = 0; i + lag < small.length; i++) { same += small[i]! * small[i + lag]!; first += small[i]! ** 2; second += small[i + lag]! ** 2; }
    if (same > 0.6 * Math.sqrt(first * second) && same > 0) return true;
  }
  return false;
}

export type Heard =
  | { type: 'nothing' }
  | { type: 'speech'; sound: Float32Array[]; begins: boolean }
  /** The speaker made a pause, of so many seconds. 'noise' was too short to be a word. */
  | { type: 'end' | 'noise'; pause: number };

/** Finds in the sound of the microphone where somebody speaks. The engine leaves this to its clients. */
export class SpeechFinder {
  speaking = false;
  hearing: Hearing;
  #room = 0.004;
  #echo = 0;
  /** How much of the loudspeaker comes back, learned from false alarms. */
  #leak = 0.3;
  #suspect = 0;
  /** How loud the person usually is. */
  #person = 0;
  #loud = 0;
  #voiced = 0;
  #hits = 0;
  #total = 0;
  #quiet = 0;
  #length = 0;
  #before: Float32Array[] = [];

  constructor(hearing: Hearing = 'normal') { this.hearing = hearing; }

  /** Long and clear enough to stop an answer. */
  get sure() { const { stops, voiced } = levels[this.hearing]; return this.speaking && this.#hits >= stops && this.#voiced >= voiced; }

  /** 'playing' is how loud the model is at this moment. Its voice may come back through the microphone. */
  hear(block: Float32Array, playing = 0): Heard {
    const level = loudness(block);
    if (this.speaking) {
      this.#length++;
      // What is much quieter than this question itself is the room again.
      if (level > Math.max(this.#least(playing), (0.15 * this.#total) / this.#hits)) {
        this.#quiet = 0;
        this.#hits++;
        this.#total += level;
        if (isVoiced(block)) this.#voiced++;
      } else this.#quiet++;
      if (this.#quiet >= (this.#hits < FEW_WORDS ? LONG_PAUSE : PAUSE) || this.#length >= LONGEST) {
        const pause = (this.#quiet * BLOCK) / RATE;
        const usual = this.#total / this.#hits;
        const enough = this.stop();
        // It ended when the answer became quieter, so it was the answer.
        if (!enough && this.#suspect) this.#leak = Math.max(this.#leak, Math.min(1, this.#suspect * 1.25));
        this.#suspect = 0;
        if (enough) this.#person = this.#person ? this.#person * 0.7 + usual * 0.3 : usual;
        return { type: enough ? 'end' : 'noise', pause };
      }
      return { type: 'speech', sound: [block], begins: false };
    }
    const hit = level > this.#least(playing);
    this.#leak = Math.max(0.3, this.#leak * 0.9995);
    if (playing) { if (!hit) this.#echo = this.#echo * 0.9 + level * 0.1; } else {
      this.#echo *= 0.98;
      this.#room = Math.min(0.03, this.#room * 0.98 + level * 0.02);
    }
    this.#before.push(block);
    if (this.#before.length > BEFORE) this.#before.shift();
    if (hit) { this.#loud++; this.#total += level; if (isVoiced(block)) this.#voiced++; } else this.#loud = Math.max(0, this.#loud - 1);
    if (!this.#loud) this.#voiced = this.#total = 0;
    if (this.#loud < (playing ? 4 : 2) || this.#voiced < Math.min(2, levels[this.hearing].voiced)) return { type: 'nothing' };
    const sound = this.#before;
    this.#suspect = playing ? this.#total / this.#loud / playing : 0;
    this.speaking = true;
    this.#hits = this.#loud;
    this.#length = sound.length;
    this.#before = [];
    this.#quiet = this.#loud = 0;
    return { type: 'speech', sound, begins: true };
  }

  /** This question began earlier: what was said before a pause belongs to it. */
  longer(seconds: number) { this.#length += blocks(seconds); }

  /** Forgets the speaker. Says whether there was enough for a question. */
  stop(): boolean {
    // During an answer only what would also have stopped it counts.
    const enough = this.#suspect ? this.sure : this.speaking && this.#hits >= SHORTEST && this.#voiced >= levels[this.hearing].voiced;
    this.speaking = false;
    this.#before = [];
    this.#loud = this.#quiet = this.#hits = this.#voiced = this.#total = 0;
    return enough;
  }

  #least(playing: number) {
    const { quietest, room, person } = levels[this.hearing];
    // A loud room must not shut out the person: they are heard from a third of their usual loudness on.
    return Math.max(quietest, Math.min(this.#room * room, this.#person ? this.#person * 0.35 : 0.06), this.#person * person, ...(playing ? [quietest * 1.6, this.#echo * 3, playing * this.#leak] : []));
  }
}
