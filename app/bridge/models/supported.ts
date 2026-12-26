import type { Repo } from '../../src/lib/backend/types.ts';
import supported from './supported.json' with { type: 'json' };

/** The engine these lists belong to. A test compares it with the one in builds.ts. */
export const listedFor = supported.release;
const models = new Set(supported.models);
const helpers = new Set(supported.helpers);
/** Known to the engine, but not models to chat with: helper and draft files, and voices that only speak. */
const PARTS = new Set(['clip', 'dflash', 'eagle3', 'gemma4-assistant', 't5encoder', 'wavtokenizer-dec', 'qwen3tts', 'pockettts', 'moshi', 'zonos3', 'kokoro', 'tiny-voca']);

export const runs = (kind: string) => models.has(kind) && !PARTS.has(kind);
/** Files that say nothing about the main model next to them. */
export const isPart = (kind: string) => PARTS.has(kind);
/** One helper file can hold up to three parts, such as eyes, ears and a voice. All must be known. */
export function helperRuns(facts: Record<string, unknown>): boolean {
  if (facts['general.architecture'] !== 'clip') return false;
  const kinds = Object.entries(facts).filter(([name]) => /^clip\.(\w+\.)?projector_type$/.test(name)).map(([, kind]) => String(kind));
  return kinds.length > 0 && kinds.every((kind) => helpers.has(kind));
}

export type Kind = NonNullable<Repo['kind']>;
/** The names Hugging Face uses for what a model does. */
export const TASKS: Record<Kind, string[]> = {
  chat: ['text-generation'],
  images: ['image-text-to-text'],
  speech: ['automatic-speech-recognition'],
  omni: ['any-to-any', 'audio-text-to-text'],
  embeddings: ['feature-extraction', 'sentence-similarity'],
};
/** Tasks this app has no page for. */
export const isForeign = (task = '') => /^(text-to-|image-to-|text-ranking|audio-to-|audio-classification|voice-)/.test(task) || /-to-(image|video|3d)$/.test(task);
export const kindOf = (task?: string) => (Object.keys(TASKS) as Kind[]).find((kind) => TASKS[kind].includes(task ?? ''));
