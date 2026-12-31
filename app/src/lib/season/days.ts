import type { Colours } from './scene.ts';

/**
 * What an empty chat shows on some days of the year. The first that fits today is shown, and goes by itself when its days are over.
 * The card, its switch, the mouse and the pauses are the same for all (Season.svelte).
 *
 * A new one, such as another festival, needs three things: an entry here, its name in strings.ts (season), and a scene in index.ts.
 * Short ones stand before long ones.
 */
export interface Season {
  id: SeasonId;
  /** The first and the last day, as month and day. It may go over the end of a year. */
  from: [number, number];
  to: [number, number];
  icon: 'winter';
  /** The logo wears a red cap. */
  cap?: boolean;
  light: Colours;
  dark: Colours;
}
export type SeasonId = 'winter';

export const SEASONS: Season[] = [
  // On a light page, white alone would not be seen.
  { id: 'winter', from: [12, 23], to: [1, 1], icon: 'winter', cap: true, light: { falls: '#a3bcdd', fill: '#eaf1fa', shade: '#8fabcf' }, dark: { falls: '#f4f8ff', fill: '#f1f6fc', shade: '#8ea6c6' } },
];

export function seasonOf(day: Date, all: Pick<Season, 'from' | 'to'>[] = SEASONS): Season | null {
  const now = (day.getMonth() + 1) * 100 + day.getDate();
  return (all.find(({ from, to }) => {
    const [first, last] = [from[0] * 100 + from[1], to[0] * 100 + to[1]];
    return first <= last ? now >= first && now <= last : now >= first || now <= last;
  }) as Season | undefined) ?? null;
}
/** Whether the logo wears its cap today. 'on' is the switch of the person. */
export const capOn = (on: boolean, day = new Date()) => on && seasonOf(day)?.cap === true;
