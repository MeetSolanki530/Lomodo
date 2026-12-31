import { SCALE, balls, flakes, lying, snowman } from './paint.ts';
import type { Colours, Edge, Scene } from './scene.ts';
import { STEP } from './scene.ts';

/** Snow that falls, lies on the edges of a page, and can be pushed, taken and thrown. It knows nothing of the page. All sizes are in px. */
interface Flake { x: number; y: number; r: number; speed: number; sway: number; turn: number }
interface Bit { x: number; y: number; vx: number; vy: number; r: number }
/** Walks along the bottom with his trolley, and takes away the snow that lies there. */
interface Man { x: number; load: number; steps: number; hop: number }
interface Ball { x: number; y: number; vx: number; vy: number; r: number; /** How far it has rolled. */ turn: number; held: boolean }

const FALL = 1500;
/** A ball that lands faster than this bursts. */
const HARD = 420;
/** The largest ball that a hand can roll. */
const LARGEST = 30;
const WALK = 38;
/** From the snowman to the front of his trolley. */
const REACH = 104 * SCALE;
const MOST_BALLS = 8;
const MOST_BITS = 120;
const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

export class Snow implements Scene {
  flakes: Flake[] = [];
  balls: Ball[] = [];
  bits: Bit[] = [];
  man: Man | null = null;
  /** Seconds until he comes. */
  #until = 2;
  #edges: { edge: Edge; high: Float32Array }[] = [];
  #width = 0;
  #height = 0;
  #random: () => number;

  constructor(random: () => number = Math.random) { this.#random = random; }

  resize(width: number, height: number) {
    [this.#width, this.#height] = [width, height];
    const many = Math.round(between(16, (width * height) / 12_000, 95));
    while (this.flakes.length < many) this.flakes.push(this.#flake(-this.#random() * height));
    this.flakes.length = many;
    for (const flake of this.flakes) if (flake.x > width) flake.x = this.#random() * width;
  }
  #flake(y: number): Flake {
    // The larger ones are nearer, and so they fall faster.
    const near = this.#random();
    return { x: this.#random() * this.#width, y, r: 1.3 + near * 2.5, speed: 38 + near * 62, sway: 6 + this.#random() * 14, turn: this.#random() * 6.3 };
  }

  /** The places where snow can lie. What lies there stays when only the place has moved. */
  settle(edges: Edge[]) {
    this.#edges = edges.map((edge) => {
      const old = this.#edges.find((e) => e.edge.id === edge.id);
      const high = new Float32Array(edge.tops.length);
      if (old) for (let i = 0; i < high.length; i++) high[i] = old.high[Math.floor((i * old.high.length) / high.length)] ?? 0;
      for (let i = 0; i < high.length; i++) if (Number.isNaN(edge.tops[i]!)) high[i] = 0;
      return { edge, high };
    });
  }
  /** How high the snow lies at each step of an edge. */
  lying(id: string): number[] { return [...this.#edges.find((e) => e.edge.id === id)?.high ?? []]; }

  /** Where something that moves down between two heights meets an edge or the snow on it. */
  #meets(x: number, from: number, to: number) {
    let first: { at: number; top: number; on: { edge: Edge; high: Float32Array } } | null = null;
    for (const on of this.#edges) {
      const at = Math.floor((x - on.edge.x) / STEP);
      const top = on.edge.tops[at];
      if (top === undefined || Number.isNaN(top)) continue;
      const surface = top - on.high[at]!;
      if (from <= surface + 1 && to >= surface && (!first || surface < first.top)) first = { at, top: surface, on };
    }
    return first;
  }
  /** Near an end the snow lies lower, as it does on a roof. */
  #room({ edge, high }: { edge: Edge; high: Float32Array }, at: number): number {
    let free = 0;
    while (free < 5 && at - free - 1 >= 0 && at + free + 1 < high.length && !Number.isNaN(edge.tops[at - free - 1]!) && !Number.isNaN(edge.tops[at + free + 1]!)) free++;
    return edge.most * Math.sqrt((free + 1) / 6);
  }
  #add(on: { edge: Edge; high: Float32Array }, at: number, amount: number) {
    for (const [side, part] of [[-1, 0.25], [0, 0.5], [1, 0.25]] as const) {
      const i = at + side;
      if (i < 0 || i >= on.high.length || Number.isNaN(on.edge.tops[i]!)) continue;
      on.high[i] = Math.min(this.#room(on, i), on.high[i]! + (amount * part) / STEP);
    }
  }
  /** Steep snow slides down to the side. */
  #slide({ edge, high }: { edge: Edge; high: Float32Array }) {
    for (let i = 0; i < high.length - 1; i++) {
      const [a, b] = [edge.tops[i]!, edge.tops[i + 1]!];
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      const slope = b - high[i + 1]! - (a - high[i]!);
      const over = Math.abs(slope) - STEP * 0.9;
      if (over <= 0) continue;
      const [down, up] = slope > 0 ? [i + 1, i] : [i, i + 1];
      const moves = Math.min(high[up]!, over * 0.25);
      high[up]! -= moves;
      high[down]! += moves;
    }
  }

  /** Only the snow. The snowman comes when somebody can see him. */
  before(seconds: number) {
    this.#until += seconds;
    for (let i = 0; i < seconds * 30; i++) this.step(1 / 30);
  }
  step(seconds: number) {
    const dt = Math.min(seconds, 0.1);
    for (const flake of this.flakes) {
      const from = flake.y;
      flake.turn += dt * 0.9;
      flake.y += flake.speed * dt;
      flake.x += Math.sin(flake.turn) * flake.sway * dt;
      const ground = from > -5 ? this.#meets(flake.x, from, flake.y) : null;
      if (ground) this.#add(ground.on, ground.at, flake.r * flake.r * 2.1);
      if (ground || flake.y > this.#height + 5) Object.assign(flake, this.#flake(-5 - this.#random() * 60));
    }
    this.bits = this.bits.filter((bit) => {
      const from = bit.y;
      bit.vy += FALL * 0.5 * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      const ground = bit.vy > 0 ? this.#meets(bit.x, from, bit.y) : null;
      if (ground) this.#add(ground.on, ground.at, bit.r * bit.r * 3.2);
      return !ground && bit.y < this.#height + 5;
    });
    this.balls = this.balls.filter((ball) => { if (ball.held) this.#gather(ball); return ball.held || this.#roll(ball, dt); });
    this.#walk(dt);
    for (const one of this.#edges) this.#slide(one);
  }
  /** A ball in the hand grows with the snow it touches, the lying and the falling one. */
  #gather(ball: Ball) {
    let got = 0;
    for (const { edge, high } of this.#edges) {
      const from = Math.max(0, Math.floor((ball.x - ball.r - edge.x) / STEP));
      const to = Math.min(high.length - 1, Math.floor((ball.x + ball.r - edge.x) / STEP));
      for (let i = from; i <= to; i++) {
        const top = edge.tops[i]!;
        if (!high[i] || ball.y + ball.r < top - high[i]! - 1 || ball.y - ball.r > top) continue;
        got += high[i]! * 0.5 * STEP;
        high[i]! *= 0.5;
      }
    }
    for (const flake of this.flakes) if (Math.hypot(flake.x - ball.x, flake.y - ball.y) < ball.r + flake.r) {
      got += flake.r * flake.r * 9;
      Object.assign(flake, this.#flake(-5 - this.#random() * 60));
    }
    ball.r = Math.max(ball.r, Math.min(LARGEST, Math.sqrt(ball.r * ball.r + got / Math.PI)));
  }
  #walk(dt: number) {
    if (!this.man) {
      this.#until -= dt;
      if (this.#until <= 0) this.man = { x: -REACH - 20, load: 0, steps: 0, hop: 0 };
      return;
    }
    const { man } = this;
    man.x += WALK * dt;
    man.steps += WALK * dt;
    man.hop = Math.max(0, man.hop - dt);
    const floor = this.#edges.find((e) => e.edge.id === 'floor');
    if (floor) for (let i = Math.max(0, Math.floor((man.x + REACH - 14) / STEP)); i < Math.min(floor.high.length, (man.x + REACH) / STEP); i++) {
      const got = floor.high[i]! * 0.7;
      floor.high[i]! -= got;
      man.load += got * STEP;
    }
    // Somebody throws well: he jumps.
    const hit = this.balls.find((b) => !b.held && Math.abs(b.x - man.x) < 18 + b.r && b.y > this.#height - 100 - b.r && Math.hypot(b.vx, b.vy) > 120);
    if (hit) { this.#burst(hit); this.balls = this.balls.filter((b) => b !== hit); man.hop = 0.5; }
    if (man.x > this.#width + 40) { this.man = null; this.#until = 12; }
  }
  /** False when the ball is gone. */
  #roll(ball: Ball, dt: number): boolean {
    const from = ball.y + ball.r;
    ball.vy += FALL * dt;
    ball.x += ball.vx * dt;
    ball.turn += (ball.vx * dt) / ball.r;
    ball.y += ball.vy * dt;
    if (ball.x < -20 || ball.x > this.#width + 20 || ball.y > this.#height + 30) return false;
    const ground = ball.vy > 0 ? this.#meets(ball.x, from - 2, ball.y + ball.r) : null;
    if (!ground) return true;
    if (ball.vy > HARD) { this.#burst(ball); return false; }
    ball.y = ground.top - ball.r;
    ball.vy = 0;
    ball.vx *= Math.exp(-2.2 * dt);
    if (Math.abs(ball.vx) < 4) ball.vx = 0;
    else {
      // It grows with the snow it rolls over.
      const { high } = ground.on;
      const got = high[ground.at]! * 0.5;
      high[ground.at]! -= got;
      ball.r = Math.max(ball.r, Math.min(LARGEST, Math.sqrt(ball.r * ball.r + (got * STEP) / Math.PI)));
    }
    return true;
  }
  #burst(ball: Ball) {
    const many = Math.round(between(6, ball.r * 1.6, 34));
    const r = Math.sqrt((ball.r * ball.r * 0.8) / many);
    for (let i = 0; i < many && this.bits.length < MOST_BITS; i++) {
      const turn = Math.PI * (1 + this.#random());
      const speed = 60 + this.#random() * 170;
      this.bits.push({ x: ball.x, y: ball.y - 2, vx: Math.cos(turn) * speed + ball.vx * 0.2, vy: Math.sin(turn) * speed, r });
    }
  }

  #pile(x: number, y: number, least: number) {
    for (const on of this.#edges) {
      const at = Math.floor((x - on.edge.x) / STEP);
      const top = on.edge.tops[at];
      if (top === undefined || Number.isNaN(top) || on.high[at]! < least) continue;
      // Only above the edge. What is below it belongs to the page.
      if (y >= top - on.high[at]! - 5 && y <= top + 1) return { on, at };
    }
    return null;
  }
  #ball(x: number, y: number) { return this.balls.findLast((b) => Math.hypot(b.x - x, b.y - y) <= b.r + 5); }
  holds(x: number, y: number) { return !!this.#ball(x, y) || !!this.#pile(x, y, 2.5); }

  take(x: number, y: number): boolean {
    const there = this.#ball(x, y);
    if (there) { there.held = true; there.vx = there.vy = 0; return true; }
    const pile = this.#pile(x, y, 2.5);
    if (!pile) return false;
    let got = 0;
    for (let i = pile.at - 7; i <= pile.at + 7; i++) {
      const part = (pile.on.high[i] ?? 0) * 0.75;
      if (part) { pile.on.high[i]! -= part; got += part * STEP; }
    }
    if (this.balls.length >= MOST_BALLS) this.balls.shift();
    this.balls.push({ x, y, vx: 0, vy: 0, r: between(5, Math.sqrt(got / Math.PI) * 1.3, 14), turn: 0, held: true });
    return true;
  }
  move(x: number, y: number, seconds: number) {
    const ball = this.balls.find((b) => b.held);
    if (!ball) return;
    const dt = Math.max(seconds, 0.004);
    // The last movements count, so that a throw goes where the hand went.
    ball.vx = ball.vx * 0.55 + ((x - ball.x) / dt) * 0.45;
    ball.vy = ball.vy * 0.55 + ((y - ball.y) / dt) * 0.45;
    ball.turn += (x - ball.x) / ball.r / 2;
    [ball.x, ball.y] = [x, y];
  }
  drop(still = false) {
    for (const ball of this.balls) if (ball.held) {
      ball.held = false;
      ball.vx = still ? 0 : between(-1300, ball.vx, 1300);
      ball.vy = still ? 0 : between(-1300, ball.vy, 1300);
    }
  }
  /** The mouse goes through lying snow and pushes it along. */
  sweep(x: number, y: number, by: number) {
    const pile = this.#pile(x, y, 1);
    const way = Math.sign(by);
    if (!pile || !way) return;
    const { on: { edge, high }, at } = pile;
    const next = at + way;
    const moves = high[at]! * 0.6;
    high[at]! -= moves;
    if (next >= 0 && next < high.length && !Number.isNaN(edge.tops[next]!)) high[next] = Math.min(edge.most * 1.6, high[next]! + moves);
    if (Math.abs(by) > 6 && moves > 1 && this.bits.length < MOST_BITS) this.bits.push({ x, y: edge.tops[at]! - high[at]! - 3, vx: way * (30 + this.#random() * 90), vy: -60 - this.#random() * 90, r: 1.6 });
  }

  draw(pen: CanvasRenderingContext2D, colours: Colours) {
    const edges = this.#edges.map(({ edge }) => edge);
    flakes(pen, colours.falls, this.flakes);
    for (const { edge, high } of this.#edges) lying(pen, colours, edge, high);
    if (this.man) snowman(pen, this.man, this.#height, { width: this.#width, height: this.#height }, edges);
    flakes(pen, colours.falls, this.bits);
    balls(pen, this.balls);
  }
}
