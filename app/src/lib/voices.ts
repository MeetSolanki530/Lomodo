export interface Speaker { id: string; name: string; /** en-US or en-GB, when it has an accent of its own. */ accent?: 'en-US' | 'en-GB'; sex?: 'f' | 'm' }
interface Kind {
  speakers: Speaker[];
  /** What it can read, when its file does not say. */
  languages: string[];
  /** Can speak faster and slower. */
  speed: boolean;
  /** Follows a short sample of a voice. The app gives it one that was made by Kokoro, and never that of a person. */
  sample?: boolean;
  /** Letters that it reads well in one go. */
  most: number;
  /** The type of the main file, when only one of several works. */
  only?: string;
}

/** Kokoro has more voices, but its text is only turned into sounds for English. The best ones come first (grades on its model page). */
const KOKORO = 'af_heart af_bella af_nicole af_aoede af_kore af_sarah af_nova af_sky af_alloy af_jessica af_river am_fenrir am_michael am_puck am_echo am_eric am_liam am_onyx am_santa am_adam bf_emma bf_isabella bf_alice bf_lily bm_george bm_fable bm_lewis bm_daniel'.split(' ');
/** The voice models that were tried with this app, by the name of the part that makes their sound. */
const KINDS: Record<string, Kind> = {
  kokoro: { speakers: KOKORO.map((id) => ({ id, name: id[3]!.toUpperCase() + id.slice(4), accent: id[0] === 'b' ? 'en-GB' : 'en-US', sex: id[1] as 'f' | 'm' })), languages: ['en'], speed: true, most: 300 },
  tiny_voca: { speakers: [{ id: 'F2', name: 'F2', sex: 'f' }, { id: 'M2', name: 'M2', sex: 'm' }], languages: ['en'], speed: true, most: 300 },
  soprano: { speakers: [{ id: 'default', name: 'Soprano', sex: 'f' }], languages: ['en'], speed: false, most: 220 },
  // The one for many languages needs two answers at once, which the server of the engine cannot do yet.
  chatterbox: { speakers: [{ id: 'default', name: 'Chatterbox' }], languages: ['en'], speed: false, most: 250, only: 'gpt2' },
  pockettts_gen: { speakers: [{ id: 'woman', name: 'Heart', sex: 'f' }, { id: 'man', name: 'Michael', sex: 'm' }], languages: ['en'], speed: false, sample: true, most: 200 },
};
/** The types that their main files have. Most voice files on the internet are for other programs, and one look at this type tells. */
export const VOICE_MAINS = ['kokoro', 'tiny-voca', 'qwen3', 'gpt2', 'pockettts'];
/** Which of them a model is, from the types of its two files. Null for any other model. */
export function voiceKindOf(main: string, sound: string): string | null { const kind = KINDS[sound]; return kind && (!kind.only || kind.only === main) ? sound : null; }
export const kindOfVoice = (kind: string): Kind => KINDS[kind] ?? KINDS.kokoro!;
export const speakersOf = (kind: string) => kindOfVoice(kind).speakers;

/** Other apps send the names of OpenAI. Each gets a voice that sounds alike. */
const LIKE: Record<string, string> = { alloy: 'af_alloy', ash: 'am_adam', ballad: 'bm_george', cedar: 'am_michael', coral: 'af_bella', echo: 'am_echo', fable: 'bm_fable', marin: 'af_heart', nova: 'af_nova', onyx: 'am_onyx', sage: 'af_sarah', shimmer: 'af_sky', verse: 'am_fenrir' };
/** The voice that a request means. Without one it is the first. Null when there is none of this name. */
export function speakerFor(kind: string, wanted: string): Speaker | null {
  const all = speakersOf(kind);
  if (!wanted) return all[0]!;
  const id = wanted.toLowerCase();
  const found = all.find((s) => s.id.toLowerCase() === id || s.name.toLowerCase() === id);
  if (found) return found;
  if (!LIKE[id]) return null;
  return all.find((s) => s.id === LIKE[id]) ?? all.find((s) => s.sex === LIKE[id]![1]) ?? all[0]!;
}

/** The letters of each language that is not written in Latin ones. */
const LETTERS: Record<string, RegExp> = { hi: /\p{Script=Devanagari}/u, mr: /\p{Script=Devanagari}/u, ne: /\p{Script=Devanagari}/u, kn: /\p{Script=Kannada}/u, ta: /\p{Script=Tamil}/u, te: /\p{Script=Telugu}/u, ml: /\p{Script=Malayalam}/u, bn: /\p{Script=Bengali}/u, gu: /\p{Script=Gujarati}/u, pa: /\p{Script=Gurmukhi}/u, ru: /\p{Script=Cyrillic}/u, ar: /\p{Script=Arabic}/u, ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, zh: /\p{Script=Han}/u, ko: /\p{Script=Hangul}/u, el: /\p{Script=Greek}/u, he: /\p{Script=Hebrew}/u };
/** Whether a model knows the letters of a text. Others would become noise. */
export function isReadable(text: string, languages: string[] = ['en']): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const known = [...new Set(languages.map((l) => LETTERS[l] ?? /\p{Script=Latin}/u))];
  return !letters.length || letters.filter((l) => known.some((k) => k.test(l))).length / letters.length > 0.8;
}

/** A text in pieces for the voice: whole sentences, the first ones short so that the sound begins soon. */
export function piecesOf(text: string, longest = 300): string[] {
  const pieces: string[] = [];
  let piece = '';
  const put = () => { if (piece.trim()) pieces.push(piece.replace(/\s+/g, ' ').trim()); piece = ''; };
  for (const paragraph of text.split(/\n\s*\n|\r?\n(?=\s*(?:[-*•]|\d+[.)])\s)/)) {
    for (const sentence of paragraph.split(/(?<=[.!?…।॥]["'”’)\]]?)\s+(?=\S)/)) {
      const most = pieces.length ? longest : 140;
      if (piece && piece.length + sentence.length > most) put();
      // One sentence that never ends is cut at a comma, or at least between words.
      const limit = Math.round(longest * 1.4);
      let rest = sentence;
      while (rest.length > limit) {
        const near = limit - 20;
        const at = Math.max(rest.lastIndexOf(', ', near), rest.lastIndexOf('; ', near), rest.lastIndexOf(': ', near));
        const cut = at > near / 3 ? at + 1 : rest.lastIndexOf(' ', near) > near / 3 ? rest.lastIndexOf(' ', near) : near;
        piece += rest.slice(0, cut);
        put();
        rest = rest.slice(cut).trimStart();
      }
      piece += `${piece ? ' ' : ''}${rest}`;
    }
    put();
  }
  return pieces.filter((p) => /[\p{L}\p{N}]/u.test(p));
}
