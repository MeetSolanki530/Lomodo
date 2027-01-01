import { asFile } from './backend/sse.ts';
import { lookOf } from './looks.ts';

/** One change of an artifact by the model: only the marked part is written again, and the rest stays letter by letter. */
export interface Part { start: number; end: number }
/**
 * The text first and without the name of its file, which slipped into a translation, then what to do with it, in few words. Measured on 2027-01-01 with LFM3-Omni-2B on four changes, three times each:
 * 9 of 12 are done this way, and 3 with the text around the part and longer rules, after which the model mostly gave the old text back.
 */
export function wishFor(name: string, text: string, { start, end }: Part, wish: string, asks = false): string {
  const whole = start === 0 && end === text.length;
  const what = { page: 'web page', words: 'text', table: 'CSV table', picture: 'SVG drawing', plain: 'text', code: 'code' }[lookOf(name)];
  const rule = whole && lookOf(name) === 'page' ? ' Keep it one whole file.' : '';
  return `${asFile('text', text.slice(start, end))}\n\nRewrite this ${whole || lookOf(name) === 'words' ? what : `part of a ${what}`}: ${wish.trim().replace(/[.\s]+$/, '')}.${rule} Answer with only the rewritten ${whole || lookOf(name) === 'words' ? what : 'part'}.${asks ? ' Only if it cannot be known what is wanted, ask one short question instead.' : ''}`;
}

/** What the model wrote, without the marks that small models put around it. Null when it is no use. */
export function partFrom(said: string, old: string): string | null {
  let text = said.replace(/^\s*<file name="[^"\n]*">\n?/, '').replace(/\n?<\/file>\s*$/, '');
  const fence = /^\s*(?:[^\n`]{0,120}:\s*\n+)?(`{3,})[\w-]*[ \t]*\n([\s\S]*?)\n?\1\s*$/.exec(text);
  if (fence && !/^\s*```/.test(old)) text = fence[2]!;
  text = text.trim();
  if (!text) return null;
  // The empty lines around the old part are what holds the document together.
  return /^\s*/.exec(old)![0] + text + (old.trim() ? /\s*$/.exec(old)![0] : '');
}
/** The model asks back, and gave no new text: one short question, where there was none before. */
export const asksBack = (said: string, old: string) => { const text = said.trim(); return /[?？؟]$/.test(text) && text.length < 300 && !text.includes('\n') && !/[?？؟]/.test(old); };
export const replaced = (text: string, { start, end }: Part, by: string) => text.slice(0, start) + by + text.slice(end);
