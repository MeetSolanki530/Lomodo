import type { SeasonId } from './days.ts';
import type { Scene } from './scene.ts';
import { Snow } from './snow.ts';

/** What moves in each season. */
export const SCENES: Record<SeasonId, () => Scene> = { winter: () => new Snow() };
