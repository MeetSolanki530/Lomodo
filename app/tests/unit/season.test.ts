import { describe, expect, it } from 'vitest';
import { SEASONS, type Season, capOn, seasonOf } from '../../src/lib/season/days.ts';
import { letterTops, roundTops } from '../../src/lib/season/edges.ts';
import type { Edge } from '../../src/lib/season/scene.ts';
import { Snow } from '../../src/lib/season/snow.ts';
import { strings } from '../../src/lib/strings.ts';

/** Always the same numbers, so that a test never depends on luck. */
function luck(seed = 7) { return () => { seed = (seed * 16_807) % 2_147_483_647; return seed / 2_147_483_647; }; }
const box = (y = 300, more: Partial<Edge> = {}): Edge => ({ id: 'box', x: 100, tops: Array(200).fill(y), most: 14, ...more });
function snow(edges: Edge[] = [box()]) { const s = new Snow(luck()); s.resize(800, 500); s.settle(edges); return s; }
const run = (s: Snow, seconds: number) => { for (let i = 0; i < seconds * 30; i++) s.step(1 / 30); };
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

describe('snow', () => {
  it('falls, and collects on an edge up to its height, lower at the ends', () => {
    const s = snow();
    expect(sum(s.lying('box'))).toBe(0);
    run(s, 40);
    const early = sum(s.lying('box'));
    expect(early).toBeGreaterThan(20);
    run(s, 1500);
    const high = s.lying('box');
    expect(Math.max(...high)).toBeLessThanOrEqual(14);
    expect(sum(high)).toBeGreaterThan(early * 1.8);
    expect(high[0]).toBeLessThan(high[100]!);
    expect(s.flakes.length).toBeLessThanOrEqual(95);
  });
  it('lies on nothing that is not there, such as the gap between two words', () => {
    const tops = Array(200).fill(300).map((y, i) => (i > 80 && i < 120 ? NaN : y));
    const s = snow([box(300, { tops })]);
    run(s, 1200);
    const high = s.lying('box');
    expect(sum(high.slice(81, 120))).toBe(0);
    expect(sum(high)).toBeGreaterThan(50);
  });
  it('keeps what lies there when the page moves or gets another width', () => {
    const s = snow();
    run(s, 600);
    const before = sum(s.lying('box'));
    s.settle([box(350)]);
    expect(sum(s.lying('box'))).toBeCloseTo(before, 1);
    s.settle([box(350, { tops: Array(100).fill(350) })]);
    expect(s.lying('box')).toHaveLength(100);
    expect(sum(s.lying('box'))).toBeGreaterThan(before * 0.3);
  });
  it('is taken as a ball, thrown, and bursts where it lands hard', () => {
    const s = snow();
    run(s, 1800);
    const before = sum(s.lying('box'));
    expect([s.holds(400, 296), s.holds(400, 310), s.holds(400, 200)]).toEqual([true, false, false]);
    expect(s.take(400, 200)).toBe(false);
    expect(s.take(400, 296)).toBe(true);
    expect(sum(s.lying('box'))).toBeLessThan(before);
    for (let i = 1; i <= 6; i++) s.move(400, 296 - i * 25, 1 / 60);
    s.drop();
    expect(s.balls[0]).toMatchObject({ held: false });
    expect(s.balls[0]!.vy).toBeLessThan(-300);
    let burst = 0;
    for (let i = 0; i < 90; i++) { s.step(1 / 30); burst = Math.max(burst, s.bits.length); }
    expect(s.balls).toHaveLength(0);
    expect(burst).toBeGreaterThan(5);
  });
  it('stays a ball when it is put down gently, and can be taken again', () => {
    const s = snow();
    run(s, 900);
    s.take(400, 297);
    s.move(400, 280, 0.2);
    s.drop(true);
    run(s, 2);
    expect(s.balls).toHaveLength(1);
    const { x, y } = s.balls[0]!;
    expect(s.holds(x, y)).toBe(true);
    expect(s.take(x, y)).toBe(true);
    expect(s.balls).toHaveLength(1);
  });
  it('is pushed along by the mouse', () => {
    const s = snow();
    run(s, 1800);
    const at = Math.floor((400 - 100) / 3), before = s.lying('box');
    s.sweep(400, 296, 10);
    const now = s.lying('box');
    expect(now[at]).toBeLessThan(before[at]!);
    expect(now[at + 1]).toBeGreaterThan(before[at + 1]!);
  });
  it('sends the snowman when the page is seen, who takes the snow from the ground and comes back later', () => {
    const s = snow([box(500, { id: 'floor', x: 0, tops: Array(267).fill(500), most: 8 })]);
    s.before(60);
    expect(s.man).toBe(null);
    const before = sum(s.lying('floor'));
    run(s, 3);
    expect(s.man!.x).toBeLessThan(0);
    run(s, 15);
    // Behind him the ground is almost free, before him it is not.
    const at = Math.floor(s.man!.x / 3);
    expect(sum(s.lying('floor').slice(at - 20, at))).toBeLessThan(sum(s.lying('floor').slice(at + 60, at + 80)));
    expect(s.man!.load).toBeGreaterThan(before * 0.3);
    run(s, 12);
    expect(s.man).toBe(null);
    run(s, 10);
    expect(s.man).toMatchObject({ load: expect.any(Number) });
  });
  it('makes a ball in the hand larger, with the lying and the falling snow', () => {
    const s = snow();
    run(s, 900);
    s.take(400, 297);
    const small = s.balls[0]!.r;
    for (let i = 0; i < 14; i++) { s.move(400 - i * 4, 292, 1 / 30); s.step(1 / 30); }
    const rolled = s.balls[0]!.r;
    expect(rolled).toBeGreaterThan(small + 1);
    for (let i = 0; i < 1200; i++) s.step(1 / 30);
    expect(s.balls[0]!.r).toBeGreaterThan(rolled);
    expect(s.balls[0]!.r).toBeLessThanOrEqual(30);
  });
  it('never keeps more than a few balls, and loses those that leave the page', () => {
    const s = snow();
    run(s, 2400);
    for (let i = 0; i < 20; i++) { s.take(130 + i * 28, 297); s.move(130 + i * 28, 150, 1); s.drop(true); }
    expect(s.balls.length).toBeLessThanOrEqual(8);
    s.settle([]);
    run(s, 5);
    expect(s.balls).toHaveLength(0);
  });
});

it('snows from 23 December to 1 January, and the logo wears its cap then', () => {
  const days = [[12, 22], [12, 23], [12, 31], [1, 1], [1, 2], [7, 1]].map(([m, d]) => new Date(2026, m! - 1, d));
  expect(days.map((day) => seasonOf(day)?.id ?? null)).toEqual([null, 'winter', 'winter', 'winter', null, null]);
  expect(days.map((day) => capOn(true, day))).toEqual([false, true, true, true, false, false]);
  expect(capOn(false, days[1])).toBe(false);
});
it('shows the first that fits, so a festival of a few days goes before a long season', () => {
  const all = [{ id: 'festival', from: [12, 24], to: [12, 26] }, { id: 'long', from: [12, 1], to: [2, 28] }, { id: 'spring', from: [3, 20], to: [5, 31] }] as unknown as Season[];
  const id = (month: number, day: number) => seasonOf(new Date(2026, month - 1, day), all)?.id ?? null;
  expect([id(12, 23), id(12, 24), id(12, 26), id(12, 27), id(2, 28), id(3, 1), id(3, 20), id(6, 1)]).toEqual(['long', 'festival', 'festival', 'long', 'long', null, 'spring', null]);
});
it('has a name and an icon for each season', () => {
  for (const one of SEASONS) expect(strings.season[one.id]).toBeTruthy();
});

it('finds the upper side of round corners and of letters', () => {
  const round = roundTops(60, 100, 12);
  expect([round.length, round[10], round[0]! > 105, round[0] === round[19]]).toEqual([20, 100, true, true]);
  // An i and an l with a thin gap between them, and a wide gap behind.
  const picture = ['.........######............', '...###...######............', '.........######............', '...###...######.........###'];
  expect(letterTops((x, y) => picture[y]![x] === '#', 27, 4)).toEqual([NaN, 1, 1, 0, 0, NaN, NaN, NaN, 3]);
  // In the notch of a v no snow stays.
  const v = letterTops((x, y) => y >= 14 - Math.abs(x - 15), 30, 20, 5).map(Number.isNaN);
  expect([v[0], v[5], v[9]]).toEqual([false, true, false]);
});
