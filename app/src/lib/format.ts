import type { Fit } from './backend/types.ts';

export const gigabytes = (bytes: number) => (bytes / 1e9).toFixed(bytes < 1e9 ? 2 : 1);
/** For lists: small models in MB, so that they can be told apart. */
/** 'so much of so much', in the unit of the whole: a small file in GB would stay at 0.00. */
export const partOf = (done: number, total: number) => (total < 999.5e6 ? `${Math.round(done / 1e6)} of ${Math.round(total / 1e6)} MB` : `${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB`);
export const size = (bytes: number) => (bytes < 999.5e6 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
/** Memory uses 1024-based units, so a 4 GB card reads as 4.0. */
export const memoryGb = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
export const seconds = (ms: number) => (ms < 950 ? 'under 1 s' : `${Math.round(ms / 1000)} s`);
/** Time left as hours and minutes, or nothing while the speed is not known. */
export function timeLeft(bytes: number, speed: number): { hours: number; minutes: number } | null {
  if (speed <= 0) return null;
  const minutes = Math.ceil(bytes / speed / 60);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
/** Minutes and seconds, such as 0:07. */
export const clock = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
export const thousands = (n: number) => (n >= 1024 ? `${Math.round(n / 1024)}K` : String(n));
/** About how many tokens a text has. Counted in bytes, because letters of other scripts take more tokens. */
export const tokensIn = (text: string) => Math.ceil(new TextEncoder().encode(text).length / 3.6);
export const count = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Room for the conversation and the engine's own buffers. A rough allowance. */
export const WORKING_ROOM = 0.6 * 1024 ** 3;
/** What must be left beside the file so that a model is whole on the card: a conversation, buffers, and what Windows keeps for itself. From the measurements in tests/unit/room.test.ts. */
export const WHOLE = 1600 * 1024 ** 2;
/** 'room' when more is known about the model. */
export function fitOf(bytes: number, gpu: number, ram: number, room?: number): Fit {
  if (bytes + (room ?? WHOLE) <= gpu) return 'gpu';
  return bytes + (room ?? WORKING_ROOM) <= gpu + ram * 0.7 ? 'split' : 'none';
}

/** The usual 4-bit file of a model, from the number of its parameters. Measured on ten pages: 0.61 to 0.74 bytes for each. */
export const roughBytes = (parameters: number) => parameters * 0.65;
export const date = (time: number) => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const clockTime = (time: number) => new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The time of a message, with its day when that is not today. */
export const sentAt = (time: number, now = Date.now()) => (age(time, now) === 'today' ? clockTime(time) : `${date(time)}, ${clockTime(time)}`);

export type Age = 'today' | 'yesterday' | 'older';
export function age(time: number, now = Date.now()): Age {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  if (time >= midnight.getTime()) return 'today';
  midnight.setDate(midnight.getDate() - 1);
  return time >= midnight.getTime() ? 'yesterday' : 'older';
}

/** A chat is named after its first line. */
export function titleFrom(text: string, max = 42): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : max)}…`;
}
