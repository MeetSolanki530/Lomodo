import type { Complaint, Rating } from '../src/lib/backend/types.ts';
import { tokensIn } from '../src/lib/format.ts';

/**
 * How ratings change later answers. The model itself stays as it is: rated answers go back into its instructions.
 * They stand after the question, as words of the person. Measured on 2026-12-30 with Gemma 4 E2B, four questions, three times each:
 * there it follows 12 of 12 wishes, before the question 6, and in the instructions at the top 4.
 * LFM3 follows 12 of 12 too, but only 4 when a general line such as "answer exactly what is asked" stands beside them.
 */
type Message = { role: string; content: unknown };
const say: Record<Complaint, string> = {
  long: 'Answer shorter than you usually would.', short: 'Answer with more detail than you usually would.', hard: 'Use simple words and short sentences.',
  wrong: 'An earlier answer to a question like this was wrong. Check the facts, and say when you are not sure.', missed: 'An earlier answer to a question like this missed the point. Answer exactly what is asked.',
};
/** Of these, only the newest counts. */
const opposite: Partial<Record<Complaint, Complaint>> = { long: 'short', short: 'long' };
const MOST_WISHES = 8;

/** What a person wants from every answer. */
export function wishes(ratings: Rating[]): string[] {
  const said: Complaint[] = [];
  const lines: string[] = [];
  /** Own words stand first, because small models forget them more easily than the usual reasons. */
  const notes: string[] = [];
  for (const { good, all, reasons, note } of ratings) {
    if (good || !all) continue;
    for (const reason of reasons) if (!said.includes(reason) && !said.includes(opposite[reason]!)) { said.push(reason); if (!['wrong', 'missed'].includes(reason)) lines.push(say[reason]); }
    if (note && !notes.includes(note)) notes.push(note);
  }
  return [...notes, ...lines].slice(0, MOST_WISHES).map((l) => l.replace(/\s+/g, ' '));
}

/** Words that say nothing about what a question is about. */
const COMMON = new Set('the and for are was were with that this from what when where which who whom how why can could would should will shall does did has have had not you your please tell give make write about into some any its it is in on of to a an me my we our they them there then than der die das und ist ein eine einen mit für von wie was wer wann bitte ich mir mein los las una uno que por para con como es un de el la le les des est et dans pour avec'.split(' '));
/** The start of each word, so that "invoice" and "invoices" are the same. */
const words = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !COMMON.has(w)).map((w) => (/^[a-zà-ÿ]+$/.test(w) ? w.slice(0, 5) : w)));

/** From 0 to 1: how many of the words that matter are in both questions. */
export function alike(one: string, two: string): number {
  const [a, b] = [words(one), words(two)];
  const both = [...a].filter((w) => b.has(w)).length;
  // One word in common says little, unless there are no others.
  if (!both || (both < 2 && Math.max(a.size, b.size) > 1)) return 0;
  return (2 * both) / (a.size + b.size);
}
const ALIKE = 0.5;

/** Puts wishes for all answers, and what was rated for questions like the last one, beside it. There the engine also need not read the whole chat again. */
export function learned(ratings: Rating[], messages: Message[], room: number): Message[] {
  const at = messages.findLastIndex((m) => m.role === 'user');
  const last = messages[at];
  if (!last) return messages;
  const parts = Array.isArray(last.content) ? (last.content as { type: string; text?: string }[]) : null;
  const question = parts ? parts.filter((p) => p.type === 'text').map((p) => p.text).join(' ') : String(last.content ?? '');
  const near = ratings.map((rating) => ({ rating, near: alike(question, rating.question) })).filter((r) => r.near >= ALIKE).sort((a, b) => b.near - a.near);
  const good = near.find(({ rating }) => rating.good && tokensIn(rating.answer) <= room)?.rating;
  const bad = near.filter(({ rating }) => !rating.good && !rating.all).slice(0, 2).map(({ rating }) => rating);
  const hints = [...new Set([...bad.flatMap(({ reasons, note }) => [...(note ? [note.replace(/\s+/g, ' ')] : []), ...reasons.filter((r) => !note || !['wrong', 'missed'].includes(r)).map((r) => say[r])]), ...wishes(ratings)])];
  if (!hints.length && !good) return messages;
  const before = good ? `I liked this answer to "${good.question.replace(/\s+/g, ' ').slice(0, 300)}". Its text was:\n\n${good.answer.trim()}\n\nUse the same style and form for my new question: ` : '';
  // Several are numbered and asked for once more. Gemma then followed the own words 20 times of 20, and 16 times in a plain list.
  const after = hints.length > 1 ? `\n\nMy ${hints.length} wishes for this answer. Check that it follows ${hints.length === 2 ? 'both' : 'all'}:\n${hints.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
    : hints.length ? `\n\nMy wishes for this answer:\n- ${hints[0]}` : '';
  return messages.with(at, { ...last, content: parts ? [...(before ? [{ type: 'text', text: before }] : []), ...parts, ...(after ? [{ type: 'text', text: after }] : [])] : before + question + after });
}

/** As the trainers for thumbs up and down read it: huggingface.co/docs/trl/kto_trainer. */
export const forTraining = ({ question, answer, good, reasons, note, created }: Rating) => ({
  prompt: [{ role: 'user', content: question }], completion: [{ role: 'assistant', content: answer }], label: good, reasons, note, rated_at: new Date(created).toISOString(),
});
