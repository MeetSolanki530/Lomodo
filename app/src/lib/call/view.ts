import type { Call, Turn } from './call.svelte.ts';

/** What the moving bars need to know. */
export interface VoiceView { state: Call['state']; muted: boolean; spectrum(who: 'you' | 'model'): Float32Array | null }

/** An answer up to the end of the word that is spoken now, and what is still to come. */
export function heardOf({ text, heard = 0 }: Pick<Turn, 'text' | 'heard'>): { said: string; coming: string } {
  if (!heard) return { said: '', coming: text.trimStart() };
  const end = text.slice(Math.floor(heard)).search(/\s/);
  const said = end < 0 ? text : text.slice(0, Math.floor(heard) + end);
  return { said: said.trimStart(), coming: text.slice(said.length) };
}

/** Two or three lines around the word that is spoken now, beginning with a sentence where there is one. */
export function captionOf({ turns, state }: Pick<Call, 'turns' | 'state'>, most = 180): { said: string; coming: string; thought: boolean } {
  const turn = turns.at(-1);
  if (turn?.who !== 'model') return { said: '', coming: '', thought: false };
  if (state === 'thinking' && turn.thought) {
    // Its last words, without the signs of Markdown, from the beginning of a word.
    const all = turn.thought.replace(/[*#`_]+/g, '').replace(/\s+/g, ' ').trim();
    return { said: '', coming: all.length > most ? all.slice(-most).replace(/^\S*\s/, '') : all, thought: true };
  }
  const { said, coming } = heardOf(turn);
  let from = 0;
  for (const { index, 0: gap } of said.matchAll(/[.!?…。！？]["”')]*\s+|[。！？]/g)) if (said.length - from > most * 0.7) from = index + gap.length;
  while (said.length - from > most) { const next = said.indexOf(' ', from + 40); if (next < 0) break; from = next + 1; }
  const shown = said.slice(from);
  const room = Math.max(0, most - shown.length);
  const rest = coming.length > room ? coming.slice(0, Math.max(0, coming.lastIndexOf(' ', room))) : coming;
  return { said: shown, coming: rest, thought: false };
}
