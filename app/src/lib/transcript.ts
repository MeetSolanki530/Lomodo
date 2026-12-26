export interface Transcript {
  name: string;
  /** Length of the whole recording, and how much of it is written down, in seconds. */
  seconds: number;
  done: number;
  text: string;
  /** Address of the sound, so it can be played. */
  sound: string;
  stopped: boolean;
}

/** Longest piece in seconds. Some speech models take no more, and short pieces show text sooner. */
export const LONGEST = 30;

/** Cuts a recording where it is quietest, so that no word is split. */
export function splitSpeech(samples: Float32Array, rate: number, longest = LONGEST): Float32Array[] {
  const pieces: Float32Array[] = [];
  const step = Math.round(rate / 20);
  let from = 0;
  while (samples.length - from > longest * rate) {
    const end = from + longest * rate;
    let cut = end;
    let quietest = Infinity;
    // Looks at the last third in steps of 50 ms, and prefers a pause of 150 ms.
    for (let at = end - Math.floor((longest * rate) / 3); at + 3 * step <= end; at += step) {
      let sum = 0;
      for (let i = at; i < at + 3 * step; i++) sum += Math.abs(samples[i]!);
      if (sum <= quietest) { quietest = sum; cut = at + Math.floor(1.5 * step); }
    }
    pieces.push(samples.subarray(from, cut));
    from = cut;
  }
  if (from < samples.length) pieces.push(samples.subarray(from));
  return pieces;
}

/** Models make up words for silence, so a silent piece is not sent. */
export const isSilent = (samples: Float32Array) => !samples.some((s) => Math.abs(s) > 0.004);

/** Chinese and Japanese have no spaces between sentences. */
export function joinText(before: string, next: string): string {
  const text = next.trim();
  if (!before || !text) return before || text;
  return before + (/[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]$/.test(before) ? '' : ' ') + text;
}
