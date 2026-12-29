import type { Settings } from './backend/types.ts';

export const accents = ['green', 'teal', 'blue', 'purple', 'pink', 'grey'] as const satisfies readonly Settings['accent'][];

/** Green is the look without a choice, so it needs no mark. Kept for the small window of a call too. */
export function paint(accent: string) {
  const { dataset } = document.documentElement;
  if (accent === 'green' || !(accents as readonly string[]).includes(accent)) delete dataset.accent;
  else dataset.accent = accent;
  localStorage.setItem('accent', accent);
}
