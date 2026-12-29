export const RATE = 16_000;
const FRAME = RATE / 20;
/** So much silence ends a sentence, and what was said before it is settled. */
const PAUSE = 0.6;
/** Whisper hears half a minute at a time. */
const LONGEST = 18;
/** Seconds of new sound before it is worth to look again. */
const STEP = 0.45;

/** What Whisper makes of silence and noise: only a remark in brackets, or a note. */
export const wordsOf = (heard: string) => heard.replace(/[[(（♪*][^\])）♪*]*[\])）♪*]|♪/g, ' ').replace(/\s+/g, ' ').trim();
const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

/** How loud each twentieth of a second is. */
function levels(sound: Float32Array): number[] {
  return Array.from({ length: Math.floor(sound.length / FRAME) }, (_, i) => { let sum = 0; for (let n = i * FRAME; n < (i + 1) * FRAME; n++) sum += sound[n]! ** 2; return Math.sqrt(sum / FRAME); });
}
/** Where voices are, and how long it is quiet at the end. */
export function voiceIn(sound: Float32Array): { spoken: boolean; quiet: number; all: number[] } {
  const all = levels(sound);
  // Compared with the loudest part, because each microphone is set differently.
  const loud = [...all].sort((a, b) => b - a)[Math.floor(all.length * 0.05)] ?? 0;
  const least = Math.max(0.004, loud * 0.12);
  const last = all.findLastIndex((v) => v > least);
  return { spoken: all.filter((v) => v > Math.max(0.006, least)).length >= 4, quiet: (all.length - 1 - last) / 20, all };
}

/** How many words at the beginning are the ones that were settled before. The model may write them a little differently each time. */
export function alreadyIn(heard: string[], settled: string[]): number {
  const want = settled.map(plain);
  // Changes needed to turn the settled words into the first n heard ones.
  let row = Array.from({ length: heard.length + 1 }, (_, n) => n);
  for (const [i, word] of want.entries()) {
    const next = [i + 1];
    for (let n = 1; n <= heard.length; n++) next.push(Math.min(row[n]! + 1, next[n - 1]! + 1, row[n - 1]! + Number(plain(heard[n - 1]!) !== word)));
    row = next;
  }
  // The nearest in length, when several are as good: a word more is better than a word lost.
  let best = 0;
  row.forEach((cost, n) => { if (cost < row[best]! || (cost === row[best] && Math.abs(n - want.length) < Math.abs(best - want.length))) best = n; });
  return best;
}

type Write = (sound: Float32Array, before: string) => Promise<string>;
/**
 * Writes down speech while it goes on. The same piece is heard again and again as it grows, and a word is settled
 * once two looks agree on it. A pause settles everything before it.
 */
export class Follow {
  #sound = new Float32Array(0);
  /** Length of the sound at the last look. */
  #seen = 0;
  /** Finished pieces, as the model wrote them in the end. */
  #done: string[] = [];
  /** Words of the piece that still grows, which nobody can take back. */
  #given: string[] = [];
  /** What came after them at the last look. */
  #last: string[] = [];
  #busy: Promise<void> | null = null;
  #over = false;

  /** 'told' gets the words that are settled now. */
  constructor(readonly write: Write, readonly told: (settled: string) => void) {}

  /** 'last' comes right before finish(), which looks at everything anyway. */
  add(sound: Float32Array, last = false) {
    const all = new Float32Array(this.#sound.length + sound.length);
    all.set(this.#sound);
    all.set(sound, this.#sound.length);
    this.#sound = all;
    if (!last) this.#look();
  }

  /** The person is done: the rest is settled, and this is the whole text. */
  async finish(): Promise<string> {
    this.#over = true;
    await this.#busy;
    await this.#hear(this.#sound.length, true);
    return this.#done.join(' ');
  }

  #look() {
    if (this.#busy || this.#over || this.#sound.length - this.#seen < STEP * RATE) return;
    this.#busy = this.#next().catch(() => {}).finally(() => { this.#busy = null; this.#look(); });
  }

  async #next() {
    const { spoken, quiet, all } = voiceIn(this.#sound);
    const { length } = this.#sound;
    this.#seen = length;
    if (!spoken) {
      // Only the last moment, where a first word may begin.
      if (length > 2 * RATE) this.#cut(length - RATE / 2);
      return;
    }
    if (quiet >= PAUSE) return this.#hear(length, true);
    if (length < LONGEST * RATE) return this.#hear(length, false);
    // Too long without a pause: at the quietest moment of the last seconds.
    const from = all.length - 100;
    const best = all.slice(from, -10).reduce((min, v, i, list) => (v < list[min]! ? i : min), 0);
    await this.#hear((from + best) * FRAME, true);
  }

  #cut(until: number) { this.#sound = this.#sound.slice(until); this.#seen = Math.max(0, this.#seen - until); }

  async #hear(until: number, whole: boolean) {
    const piece = this.#sound.slice(0, until);
    // Only what was said before this piece. Told the piece itself, the model would skip it.
    const heard = voiceIn(piece).spoken ? wordsOf(await this.write(piece, this.#done.join(' ').slice(-200))).split(' ').filter(Boolean) : [];
    const rest = heard.slice(alreadyIn(heard, this.#given));
    let agreed = 0;
    while (agreed < rest.length && agreed < this.#last.length && plain(rest[agreed]!) === plain(this.#last[agreed]!)) agreed++;
    // The last word may only be a part of a longer one.
    const now = rest.slice(0, whole ? rest.length : Math.max(0, Math.min(agreed, rest.length - 1)));
    const open = rest.slice(now.length);
    if (whole) {
      if (heard.length) this.#done.push(heard.join(' '));
      [this.#given, this.#last] = [[], []];
      this.#cut(until);
    } else {
      this.#given.push(...now);
      this.#last = open;
    }
    if (now.length) this.told(now.join(' '));
  }
}
