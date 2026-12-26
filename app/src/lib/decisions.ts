import type { Decision, Question } from './backend/types.ts';

export type Kind = Question['type'];
export const kinds: Kind[] = ['noul', 'choice', 'score'];

/** One answer per line, without repeats. */
const lines = (text: string) => [...new Set(text.split('\n').map((line) => line.trim()).filter(Boolean))];

/** Null while something is missing. The engine takes 2 to 255 choices, and 2 to 10 steps of a scale. */
export function questionFrom(kind: Kind, asked: string, answers: string): Question | null {
  const instructions = asked.trim();
  if (!instructions) return null;
  if (kind === 'noul') return { type: kind, instructions };
  const all = lines(answers);
  if (all.length < 2 || all.length > (kind === 'score' ? 10 : 255)) return null;
  return kind === 'score' ? { type: kind, instructions, criteria: all } : { type: kind, instructions, criteria: Object.fromEntries(all.map((name) => [name, null])) };
}

export interface Share { name: string; share: number }
/** Choices from the most likely down. A scale keeps its order. */
export function sharesOf({ type, noul = 0, probabilities = {}, legend = {} }: Decision, words: { yes: string; no: string }): Share[] {
  if (type === 'noul') return [{ name: words.yes, share: noul }, { name: words.no, share: 1 - noul }];
  const all = Object.entries(probabilities).map(([name, share]) => ({ name: legend[name] ?? name, share }));
  return type === 'score' ? all : all.sort((a, b) => b.share - a.share);
}

/** The most likely answer. */
export const bestOf = (shares: Share[]) => shares.reduce((best, next) => (next.share > best.share ? next : best));
