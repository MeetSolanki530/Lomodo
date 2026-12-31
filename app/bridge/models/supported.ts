import type { Repo } from '../../src/lib/backend/types.ts';
import { VOICE_MAINS, voiceKindOf } from '../../src/lib/voices.ts';
import supported from './supported.json' with { type: 'json' };

/** The engine these lists belong to. A test compares it with the one in builds.ts. */
export const listedFor = supported.release;
const models = new Set(supported.models);
const helpers = new Set(supported.helpers);
const decisions = new Set(supported.decisions);
/** Known to the engine, but not models to chat with: helper and draft files, and voices that only speak. */
const PARTS = new Set(['clip', 'dflash', 'eagle3', 'gemma4-assistant', 't5encoder', 'wavtokenizer-dec', 'qwen3tts', 'pockettts', 'moshi', 'zonos3', 'kokoro', 'tiny-voca']);

/** Only reads aloud, in a process of its own. */
/** Its second file makes the sound, and says how. Gives the kind of voice, or null for all other models. */
export const voiceOf = (kind: string, helper: Record<string, unknown>) => (helper['general.architecture'] === 'clip' ? voiceKindOf(kind, String(helper['clip.gen.audio.projector_type'])) : null);
export const runs = (kind: string) => models.has(kind) && !PARTS.has(kind);
/** The kind of decision model, or nothing. These answer typed questions with probabilities instead of words. */
export const decisionOf = (facts: Record<string, unknown>) => String(facts[`${facts['general.architecture']}.decision.type`] ?? '');
export const decides = (type: string) => decisions.has(type);
/** Can also write, like a chat model. */
export const alsoWrites = (type: string) => type === 'granite-switch';
/** Reads a question with everything around it in one step (README of the engine, /v1/systemone). */
export const inOneStep = (type: string) => /^(laya|clef|cloudflare-clef-omni|vllm-d3|lfm2-d1-omni|lfm3-d1|lfm3-d1-omni)$/.test(type);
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
  voices: ['text-to-speech'],
  omni: ['any-to-any', 'audio-text-to-text'],
  embeddings: ['feature-extraction', 'sentence-similarity'],
  decisions: [],
};
/** Decision models have many tasks, but share this tag. */
export const DECISION_TAG = 'decision-model';
/** Tasks this app has no page for. */
export const isForeign = (task = '') => /^(text-to-|image-to-|text-ranking|audio-to-|audio-classification|voice-)/.test(task) || /-to-(image|video|3d)$/.test(task);
/** Whether files of this type can be a voice for this engine, before looking into them. */
export const maySpeak = (kind = '') => VOICE_MAINS.includes(kind);
export const kindOf = (task?: string) => (Object.keys(TASKS) as Kind[]).find((kind) => TASKS[kind].includes(task ?? ''));
