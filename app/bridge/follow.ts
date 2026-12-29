export const RATE = 16_000;
const FRAME = RATE / 20;
/** So much silence closes a piece, and its words are settled. */
const PAUSE = 0.35;
/** A piece with less speech waits for more, because single words are often heard wrongly. */
const SHORTEST = 1;
/** Without a pause, a piece is closed after this many seconds, at a quiet moment. Short pieces are quick, and nothing piles up. */
const LONGEST = 6;
/** Seconds of new sound before it is worth to look again. */
const STEP = 0.45;
/** Passes that fail one after the other before the person is told. */
const TRIES = 3;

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
export function placeIn(heard: string[], settled: string[]): { at: number; changes: number } {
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
  return { at: best, changes: row[best]! };
}
export const alreadyIn = (heard: string[], settled: string[]) => placeIn(heard, settled).at;

/** Words that seldom begin a sentence in the middle of one. */
const SMALL = /^(And|But|Or|So|The|A|An|Of|To|In|On|At|For|With|That|Which|Who|Because|Since|When|While|If|Then|It|Is|Are|Was|We|You|He|She|They|My|Your|His|Her|Our|Their|This|From|By|As|Not)(?=[\s,]|$)/;
/** The model ends each piece like a sentence. Where nobody paused, the sentence goes on. */
export const joined = (words: string[], goesOn: boolean, wentOn: boolean) => {
  const all = [...words];
  if (goesOn && all.length) all[all.length - 1] = all.at(-1)!.replace(/(?<!\.)[.。]$/, '');
  if (wentOn && all.length) all[0] = all[0]!.replace(SMALL, (word) => word.toLowerCase());
  return all.filter(Boolean);
};

type Write = (sound: Float32Array, before: string) => Promise<string>;
/**
 * Writes down speech while it goes on, piece by piece. A pause closes a piece, and its words are settled at once.
 * When they are shown while one speaks, a growing piece is looked at in between, and words are settled once two looks agree on them.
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
  /** The piece before was closed in the middle of speech. */
  #wentOn = false;
  #failed = 0;
  #busy: Promise<void> | null = null;
  #over = false;
  /** Somebody sees the words while they are spoken. Otherwise each piece is only looked at once. */
  live = false;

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
    while (this.#sound.length) {
      const until = this.#sound.length > LONGEST * 1.5 * RATE ? this.#quietest() : this.#sound.length;
      await this.#hear(until, true, until < this.#sound.length).catch((error) => { if (++this.#failed >= TRIES) throw error; });
    }
    return this.#done.join(' ');
  }

  #look() {
    if (this.#busy || this.#over || this.#sound.length - this.#seen < STEP * RATE) return;
    // What failed stays in the sound, and is tried again with the next look.
    this.#busy = this.#next().then(() => { this.#failed = 0; }, () => { this.#failed++; }).finally(() => { this.#busy = null; this.#look(); });
  }

  async #next() {
    const { length } = this.#sound;
    // When it fell behind: the first piece on its own, and not everything at once.
    if (length >= LONGEST * RATE) { this.#seen = 0; return this.#hear(this.#quietest(), true, true); }
    this.#seen = length;
    const { spoken, quiet } = voiceIn(this.#sound);
    if (!spoken) {
      // Only the last moment, where a first word may begin.
      if (length > 2 * RATE) this.#cut(length - RATE / 2);
      return;
    }
    if (quiet >= PAUSE && length >= (SHORTEST + PAUSE) * RATE) return this.#hear(length, true);
    if (this.live) await this.#hear(length, false);
  }

  /** The best place for a cut in the first seconds: as late as possible, where it is quietest. */
  #quietest(): number {
    const { all } = voiceIn(this.#sound.slice(0, LONGEST * RATE));
    const from = Math.floor(all.length * 0.55);
    // Three moments together, because a single one can lie inside a word.
    const calm = (i: number) => (all[i - 1] ?? 0) + all[i]! + (all[i + 1] ?? all[i]!);
    let best = all.length - 2;
    for (let i = all.length - 2; i >= from; i--) if (calm(i) < calm(best)) best = i;
    return Math.floor((best + 0.5) * FRAME);
  }

  #cut(until: number) { this.#sound = this.#sound.slice(until); this.#seen = Math.max(0, this.#seen - until); }

  async #hear(until: number, whole: boolean, goesOn = false) {
    const piece = this.#sound.slice(0, until);
    // Only what was said before this piece. Told the piece itself, the model would skip it.
    const heard = voiceIn(piece).spoken ? joined(wordsOf(await this.write(piece, this.#done.join(' ').slice(-200))).split(' ').filter(Boolean), goesOn, this.#wentOn) : [];
    const { at, changes } = placeIn(heard, this.#given);
    // Now and then the model writes something else altogether. Then only the number of words helps, and a look in between counts for nothing.
    const odd = changes > Math.max(1, this.#given.length * 0.4);
    if (odd && !whole) return;
    const rest = heard.slice(odd ? this.#given.length : at);
    let agreed = 0;
    while (agreed < rest.length && agreed < this.#last.length && plain(rest[agreed]!) === plain(this.#last[agreed]!)) agreed++;
    // The last word may only be a part of a longer one.
    const now = rest.slice(0, whole ? rest.length : Math.max(0, Math.min(agreed, rest.length - 1)));
    if (whole) {
      if (heard.length) { this.#done.push(heard.join(' ')); this.#wentOn = goesOn; }
      // Words behind the cut may be settled already. The next piece begins with them, and must not give them again.
      const beyond = goesOn ? this.#given.slice(placeIn(this.#given, heard).at) : [];
      [this.#given, this.#last] = [beyond, []];
      this.#cut(until);
    } else {
      this.#given.push(...now);
      this.#last = rest.slice(now.length);
    }
    if (now.length) this.told(now.join(' '));
  }
}
