import type { Embeddings } from './backend/types.ts';

export interface Match { text: string; score: number }
export interface Comparison {
  question: string;
  /** The numbers of the question. */
  numbers: number[];
  /** Closest in meaning first. */
  matches: Match[];
  tokens: number;
  ms: number;
}

/** One text per line. Empty lines and repeats are left out. */
export const linesOf = (texts: string) => [...new Set(texts.split('\n').map((line) => line.trim()).filter(Boolean))];

/** The cosine: 1 is the same meaning, around 0 is unrelated. */
export function similarity(a: number[], b: number[]): number {
  const product = a.reduce((sum, n, i) => sum + n * b[i]!, 0);
  return product / (Math.hypot(...a) * Math.hypot(...b) || 1);
}

/** Expects the numbers of the question first, then those of each text. */
export function compare(question: string, texts: string[], { vectors: [numbers = [], ...others], tokens, ms }: Embeddings): Comparison {
  const matches = texts.map((text, i) => ({ text, score: similarity(numbers, others[i]!) })).sort((a, b) => b.score - a.score);
  return { question, numbers, matches, tokens, ms };
}
