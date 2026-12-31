/** Px between two places of an edge. */
export const STEP = 3;
/** Something on the page that things can lie on: its upper edge at each step, NaN where there is nothing. */
export interface Edge { id: string; x: number; tops: number[]; /** This high at most. */ most: number; /** What walks along the bottom goes behind it. */ hides?: { x: number; y: number; width: number; height: number; round: number } }

/** Six digits each, because some are made transparent. */
export interface Colours { /** In the air. */ falls: string; /** What lies there. */ fill: string; shade: string }

/** One season moves by itself, and a hand can reach into it. */
export interface Scene {
  resize(width: number, height: number): void;
  settle(edges: Edge[]): void;
  step(seconds: number): void;
  /** What happened before the page was opened. */
  before(seconds: number): void;
  draw(pen: CanvasRenderingContext2D, colours: Colours): void;
  /** Whether there is something at this place that can be taken. */
  holds(x: number, y: number): boolean;
  take(x: number, y: number): boolean;
  move(x: number, y: number, seconds: number): void;
  /** 'still' lets it fall without a throw. */
  drop(still?: boolean): void;
  sweep(x: number, y: number, by: number): void;
}
