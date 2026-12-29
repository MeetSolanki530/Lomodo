import type { Model, Status } from './backend/types.ts';
import { WORKING_ROOM } from './format.ts';

const MB = 1024 ** 2;
/** Buffers of the engine that hardly change with the length. Measured with LFM3 Omni and Gemma 4: 270 to 370 MB. */
const BASE = 512 * MB;
/** Buffers for each token of the context, on the graphics card and beside it. Measured: 2 KB. */
const EACH = 2048;
/** The engine leaves this free on the graphics card ('--fit-target'). */
const MARGIN = 256 * MB;
/** Stays free for Windows. */
export const RESERVE = 1024 * MB;

/** What a model needs besides its own file, for a conversation of so many tokens. */
export function roomFor(model: Pick<Model, 'talk'>, context: number): number {
  return model.talk ? BASE + model.talk.fixed + context * (model.talk.each + EACH) : WORKING_ROOM;
}

export type Place = 'gpu' | 'split' | 'none';
/** Where a model would run if it was loaded now. 'inUse' is the one that would leave. Null while nothing is measured, or without a graphics card. */
export function placeNow(model: Pick<Model, 'talk' | 'bytes'>, status: Status, context: number, inUse: Pick<Model, 'talk' | 'bytes'> | null): Place | null {
  if (!status.ramTotal) return null;
  const need = model.bytes + roomFor(model, context);
  const leaves = inUse && status.state === 'running' ? inUse.bytes + roomFor(inUse, context) : 0;
  // What does not come back from the card was in the RAM.
  const back = Math.min(status.memoryUsed, leaves);
  const gpu = status.memoryTotal - status.memoryUsed + back;
  const ram = status.ramTotal - status.ramUsed + leaves - back;
  if (status.memoryTotal && need + MARGIN <= gpu) return 'gpu';
  if (Math.max(0, need - Math.max(0, gpu)) + RESERVE > ram) return 'none';
  return status.memoryTotal ? 'split' : null;
}
