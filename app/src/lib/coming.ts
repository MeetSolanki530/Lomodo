import type { Download } from './backend/types.ts';
import { timeLeft } from './format.ts';
import { strings } from './strings.ts';

/** How fast a download is and how long it still takes, in words. */
export function progressOf(item: Download): string {
  const text = strings.downloads;
  if (item.state === 'checking' || item.state === 'failed') return text[item.state];
  if (!item.speed) return '';
  const left = timeLeft(item.total - item.done, item.speed)!;
  const time = left.hours ? text.hours(left.hours, left.minutes) : left.minutes > 1 ? text.minutes(left.minutes) : text.soon;
  return `${text.speed((item.speed / 1e6).toFixed(1))}, ${time[0]!.toLowerCase()}${time.slice(1)}`;
}
