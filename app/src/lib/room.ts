import type { Model, Status } from './backend/types.ts';
import { WORKING_ROOM } from './format.ts';

const MB = 1024 ** 2;
/** Buffers of the engine that hardly change with the length. Measured with LFM3 Omni and Gemma 4: 270 to 370 MB. */
const BASE = 512 * MB;
/** Buffers for each token of the context, on the graphics card and beside it. Measured: 2 KB. */
const EACH = 2048;
/** The engine leaves this free on the graphics card ('--fit-target'). */
const MARGIN = 256 * MB;
/** Windows keeps this part of the card for itself. Measured on an unused RTX 3050 Ti with 4096 MB, by asking the engine how many layers fit (tests/unit/room.test.ts). */
const HELD = 640 * MB;
/** What the part that sees and hears needs besides its file. Measured in the same way. */
const SENSES = 250 * MB;
/** Stays free for Windows. */
export const RESERVE = 1024 * MB;

/** The lengths that can be chosen, in Settings and in the bar at the bottom. */
export const CONTEXTS = [4096, 8192, 16384, 32768, 65536];

/** What models can run on, in the order of the menus. */
export const RUN_ON = ['auto', 'gpu', 'cpu'] as const;

/** What a model needs besides its own file, for a conversation of so many tokens. */
export function roomFor(model: Pick<Model, 'talk'>, context: number): number {
  return model.talk ? BASE + model.talk.fixed + context * (model.talk.each + EACH) : WORKING_ROOM;
}

export type Place = 'gpu' | 'split' | 'none';
/** Where a model would run if it was loaded now. 'inUse' is the one that would leave, with the length it has now. Null while nothing is measured, or without a graphics card. */
export function placeNow(model: Pick<Model, 'talk' | 'bytes'> & Partial<Pick<Model, 'vision' | 'audioIn'>>, status: Status, context: number, inUse: Pick<Model, 'talk' | 'bytes'> | null, length = context): Place | null {
  if (!status.ramTotal) return null;
  const need = model.bytes + roomFor(model, context) + (model.vision || model.audioIn ? SENSES : 0);
  const leaves = inUse && status.state === 'running' ? inUse.bytes + roomFor(inUse, length) : 0;
  // What does not come back from the card was in the RAM.
  const back = Math.min(status.memoryUsed, leaves);
  const gpu = status.memoryTotal - Math.max(HELD, status.memoryUsed - back);
  const ram = status.ramTotal - status.ramUsed + leaves - back;
  if (status.memoryTotal && need + MARGIN <= gpu) return 'gpu';
  if (Math.max(0, need - Math.max(0, gpu)) + RESERVE > ram) return 'none';
  return status.memoryTotal ? 'split' : null;
}

/** About what a model takes of the graphics card and of the RAM with so many tokens, when no other model is loaded. */
export function shareOf(model: Pick<Model, 'talk' | 'bytes'> & Partial<Pick<Model, 'vision' | 'audioIn'>>, status: Pick<Status, 'memoryTotal'>, context: number): { gpu: number; ram: number } {
  const need = model.bytes + roomFor(model, context) + (model.vision || model.audioIn ? SENSES : 0);
  const gpu = Math.min(need, Math.max(0, status.memoryTotal - HELD - MARGIN));
  // Less than 50 MB is within what such a calculation can know.
  return { gpu, ram: need - gpu > 50 * MB ? need - gpu : 0 };
}
