import type { Fit } from './backend/types.ts';

export const gigabytes = (bytes: number) => (bytes / 1e9).toFixed(bytes < 1e9 ? 2 : 1);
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
export const count = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Room for the conversation and the engine's own buffers. A rough allowance. */
export const WORKING_ROOM = 0.6 * 1024 ** 3;
export function fitOf(bytes: number, gpu: number, ram: number): Fit {
  const need = bytes + WORKING_ROOM;
  if (need <= gpu) return 'gpu';
  return need <= gpu + ram * 0.7 ? 'split' : 'none';
}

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
