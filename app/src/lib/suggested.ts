import type { RepoFile, RepoFiles } from './backend/types.ts';
import { fitOf } from './format.ts';

/** Models that are offered where a page has none yet. Each was looked at with the engine of this app. 'file' names one of many kinds on a page. */
export const SUGGESTED = {
  small: { repo: 'LiquidAI/LFM3-1.7B-GGUF' },
  qwen: { repo: 'unsloth/Qwen3.5-4B-GGUF' },
  // 'speaks' is told on the page of calls. At this size only the family of LFM3 has a voice of its own (2026-12-31, 59 pages looked at).
  omni: { repo: 'LiquidAI/LFM3-Omni-2B-GGUF', speaks: true },
  gemma: { repo: 'ggml-org/gemma-4-E2B-it-GGUF', speaks: false },
  voxtral: { repo: 'ggml-org/Voxtral-Mini-3B-2507-GGUF', speaks: false },
  turbo: { repo: 'ggerganov/whisper.cpp', file: 'ggml-large-v3-turbo-q5_0.bin' },
  base: { repo: 'ggerganov/whisper.cpp', file: 'ggml-base-q5_1.bin' },
  tiny: { repo: 'TelegramMessenger/TinyASR', file: 'models/en-es-it-pt.tzf.gz' },
  kokoro: { repo: 'ggml-org/Kokoro-82M-GGUF', file: 'Kokoro-82M-F32.gguf' },
  pocket: { repo: 'codebucketsolutions/pocket-tts-multilingual-GGUF', file: 'pocket-tts-multilingual-q8_0.gguf' },
  soprano: { repo: 'ggml-org/Soprano-1.1-80M-GGUF', file: 'Soprano-1.1-80M-Q8_0.gguf' },
  minilm: { repo: 'second-state/All-MiniLM-L6-v2-Embedding-GGUF' },
  embedgemma: { repo: 'ggml-org/embeddinggemma-300M-GGUF' },
  decide: { repo: 'LiquidAI/d1-2B-GGUF' },
} as const satisfies Record<string, { repo: string; file?: string; speaks?: boolean }>;
export type Suggested = keyof typeof SUGGESTED;

/** What a model needs beside its file, for a chat of usual length, and what the engine leaves free. As much as the check before loading asks for (room.ts). */
export const SAFE = 900 * 1024 ** 2;

/** The largest file that fits the graphics card: the best answers at full speed. When none fits, the usual middle size, because very small files answer badly. */
export function bestFile(files: RepoFile[], extra: number, gpu: number, ram: number, room?: number): RepoFile | undefined {
  const able = files.filter((f) => !gpu || fitOf(f.bytes + extra, gpu, ram, room) !== 'none');
  return able.filter((f) => gpu && fitOf(f.bytes + extra, gpu, ram, room) === 'gpu').at(-1) ?? able.find((f) => f.quant === 'Q4_K_M') ?? able[0];
}
/** For a first download the usual middle size, when it fits: half as large, and nearly as good. */
export function firstFile({ files, helper }: Pick<RepoFiles, 'files' | 'helper'>, gpu: number, ram: number, name?: string): RepoFile | undefined {
  if (name) return files.find((f) => f.path === name);
  const extra = helper?.bytes ?? 0;
  const usual = files.find((f) => f.quant === 'Q4_K_M') ?? files.find((f) => f.quant === 'Q4_0');
  return usual && (!gpu || fitOf(usual.bytes + extra, gpu, ram, SAFE) === 'gpu') ? usual : bestFile(files, extra, gpu, ram, SAFE);
}
