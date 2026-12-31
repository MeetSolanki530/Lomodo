// Renders the snowman and his trolley as pictures with real light and shadow: node scripts/season/snowman.mjs [folder] [parts, with commas]
// Every surface is described by its distance to a point (ray marching). One unit is one px in the app, and the pictures are FINE times larger.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { join } from 'node:path';

const OUT = process.argv[2] ?? join(import.meta.dirname, '../../src/lib/season/pictures');
export const FINE = 3, SMOOTH = 3;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, n) => [a[0] * n, a[1] * n, a[2] * n];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => mul(a, 1 / (len(a) || 1));
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
function noise(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)], s = (t) => t * t * (3 - 2 * t), [u, v, w] = [s(x - i), s(y - j), s(z - k)];
  const l = (a, b, c) => mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), a), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), a), b), mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), a), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), a), b), c);
  return l(u, v, w) * 2 - 1;
}
const rough = (p, f) => noise(p[0] * f, p[1] * f, p[2] * f) * 0.6 + noise(p[0] * f * 2.1 + 7, p[1] * f * 2.1, p[2] * f * 2.1) * 0.3 + noise(p[0] * f * 4.3, p[1] * f * 4.3 + 3, p[2] * f * 4.3) * 0.15;

const ball = (p, c, r) => len(sub(p, c)) - r;
const soft = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
/** A stick that gets thinner. */
const cone = (p, a, b, ra, rb) => { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / dot(ab, ab)); return len(sub(p, add(a, mul(ab, t)))) - mix(ra, rb, t); };
const chain = (p, points, k = 0) => { let d = 1e9; for (let i = 0; i < points.length - 1; i++) { const one = cone(p, points[i], points[i + 1], points[i][3], points[i + 1][3]); d = k ? soft(d, one, k) : Math.min(d, one); } return d; };
const box = (p, c, h, r) => { const q = [Math.abs(p[0] - c[0]) - h[0] + r, Math.abs(p[1] - c[1]) - h[1] + r, Math.abs(p[2] - c[2]) - h[2] + r]; return Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0)) + Math.min(Math.max(...q), 0) - r; };
const ring = (p, c, big, small, flat = 1) => { const q = sub(p, c), x = Math.hypot(q[0], q[2]) - big; return Math.hypot(x, q[1] / flat) * Math.min(1, flat) - small; };

// He walks to the right and looks a little towards us.
const F = unit([0.8, 0, 0.62]), R = [-F[2], 0, F[0]], HEAD = [1, 82, 0];
const face = (x, y, r) => add(HEAD, mul(unit(add(add(mul(F, 1), mul(R, x)), [0, y, 0])), r));
const front = (y, c, r, x = 0) => { const up = (y - c[1]) / r; return add(c, mul(unit(add(add(mul(F, Math.sqrt(Math.max(0, 1 - up * up))), mul(R, x)), [0, up, 0])), r)); };
const LOW = [0, 21, 0], MID = [0.5, 54, 0];
const COAL = [face(-0.36, 0.3, 13), face(0.36, 0.3, 13)], MOUTH = [-0.44, -0.23, 0, 0.23, 0.44].map((x) => face(x, -0.4 + x * x * 0.75, 13)), BUTTONS = [front(62, MID, 17.6), front(53, MID, 17.8), front(33, LOW, 24.6)];
const ARMS = [[[7, 57, 14, 1.7], [21, 50, 17, 1.4], [35, 47, 15, 1.1], [40, 47, 13, 0.8]], [[7, 57, -13, 1.7], [22, 52, -15, 1.4], [35, 47, -13, 1.1], [40, 47, -12, 0.8]]];
const TWIG = [[27, 48.6, 16.4, 0.9], [31, 53.5, 19, 0.45]];

const SNOW = 0, BLACK = 1, CARROT = 2, WOOL = 3, FELT = 4, FUR = 5, BARK = 6, WOOD = 7, IRON = 8;
function man(p) {
  const all = [];
  const lumps = rough(p, 0.16) * 0.9 + rough(p, 0.75) * 0.28;
  let snow = soft(soft(ball(p, LOW, 24.5), ball(p, MID, 17.5), 4), ball(p, HEAD, 13), 3) - lumps;
  snow = Math.max(snow, -p[1] + 0.4 * lumps);
  all.push([snow, SNOW]);
  let coal = 1e9;
  for (const c of COAL) coal = Math.min(coal, ball(p, c, 2.1));
  for (const c of MOUTH) coal = Math.min(coal, ball(p, c, 1.15));
  for (const c of BUTTONS) coal = Math.min(coal, ball(p, c, 2));
  if (coal < 3) coal -= rough(p, 0.9) * 0.55;
  all.push([coal, BLACK]);
  const tip = add(add(HEAD, mul(F, 27)), [0, -2.5, 0]);
  all.push([cone(p, add(HEAD, mul(F, 11)), tip, 2.9, 0.5) - 0.16 * Math.sin(dot(sub(p, HEAD), F) * 2.4), CARROT]);
  // The scarf, with one end that hangs down over the front.
  const knit = 0.35 * Math.sin(Math.atan2(p[2], p[0]) * 34) * Math.sin(p[1] * 2.1);
  const scarf = soft(ring(p, [0.8, 69.5, 0], 11.6, 3.4, 1.15), cone(p, front(67, MID, 17.8, 0.42), front(47, MID, 19.4, 0.5), 3.4, 3.8), 1.5);
  all.push([scarf - knit, WOOL]);
  // The cap falls to the back.
  all.push([chain(p, [[0.6, 91, 0, 11], [-0.5, 100, 0, 8.2], [-6, 108, -0.5, 5.4], [-14, 109.5, 0, 3.4], [-19, 104, 1, 2.4]], 5) - rough(p, 0.35) * 0.5, FELT]);
  all.push([Math.min(ring(p, [0.8, 91, 0], 11.4, 3.7, 1.05), ball(p, [-20.5, 100, 1.5], 4.9)) - rough(p, 0.55) * 1.5, FUR]);
  const bark = 0.3 * noise(p[0] * 0.5, p[1] * 1.7, p[2] * 1.7);
  all.push([Math.min(chain(p, ARMS[0]), chain(p, ARMS[1]), chain(p, TWIG)) - bark, BARK]);
  return all;
}
const planks = (p) => { const y = ((p[1] - 15) / 7) % 1, gap = Math.min(Math.abs(y), Math.abs(1 - y)); return clamp(0.09 - gap, 0, 0.09) * 9; };
function cartBack(p) {
  const wall = Math.min(box(p, [73, 26, -17], [31, 11, 1.4], 0.6), box(p, [73, 16, 0], [30, 1.4, 17], 0.6), box(p, [43, 26, 0], [1.4, 11, 17], 0.6), box(p, [103, 26, 0], [1.4, 11, 17], 0.6));
  return [[wall + planks(p), WOOD], [wheel(p, [55, 9, -21]), WOOD], [wheel(p, [91, 9, -21]), WOOD]];
}
function cartFront(p) {
  const rail = Math.min(chain(p, [[44, 34, 17, 1.5], [37, 47, 15, 1.3]]), chain(p, [[44, 34, -17, 1.5], [37, 47, -15, 1.3]]), cone(p, [37, 47, -16], [37, 47, 16], 1.4, 1.4));
  const wood = Math.min(box(p, [73, 26, 17.5], [31.5, 11, 1.5], 0.6) + planks(p), box(p, [44.5, 26, 19.2], [1.8, 12, 0.9], 0.5), box(p, [101.5, 26, 19.2], [1.8, 12, 0.9], 0.5), rail);
  const iron = Math.min(...[21, 31].flatMap((y) => [44.5, 101.5].map((x) => ball(p, [x, y, 20], 0.9))), cone(p, [55, 9, 17], [55, 9, 21], 1.4, 1.4), cone(p, [91, 9, 17], [91, 9, 21], 1.4, 1.4));
  // A little snow stays on the upper edge.
  return [[wood, WOOD], [iron, IRON], [box(p, [73, 37.4, 17.5], [30, 1 + rough([p[0], 0, 0], 0.13) * 1.6, 1.5], 0.9) - rough(p, 0.5) * 0.4, SNOW]];
}
function wheel(p, c) {
  const q = sub(p, c), away = Math.hypot(q[0], q[1]);
  let d = Math.max(Math.abs(away - 7.6) - 1.3, Math.abs(q[2]) - 1.5);
  d = Math.min(d, Math.max(away - 2.2, Math.abs(q[2]) - 2.2));
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 4, s = [Math.cos(a), Math.sin(a)]; d = Math.min(d, Math.max(Math.hypot(q[0] * s[1] - q[1] * s[0], q[2]) - 0.8, away - 7.6)); }
  return d;
}
const frontWheel = (p) => { const q = Math.hypot(p[0], p[1]); return [[wheel(p, [0, 0, 0]), WOOD], [Math.max(Math.abs(q - 9) - 0.45, Math.abs(p[2]) - 1.6), IRON], [ball(p, [0, 0, 2.2], 1.3), IRON]]; };
const heap = (p) => { const q = [(p[0] - 73) / 28, (p[1] - 22) / 25, p[2] / 15], d = (len(q) - 1) * 14; return [[Math.max(d - rough(p, 0.13) * 2.6 - rough(p, 0.7) * 0.4, 20 - p[1]), SNOW]]; };
const snowball = (p) => [[ball(p, [0, 0, 0], 20) - rough(p, 0.14) * 1.7 - rough(p, 0.6) * 0.6, SNOW]];

/** The cap for the logo, on its upper left corner. The picture has the size of the icon, in which the logo fills the lower right seven eighths (core/src/sign.rs). */
function cap(p) {
  const [cos, sin] = [Math.cos(0.49), Math.sin(0.49)], q = [p[0] * cos + p[1] * sin, -p[0] * sin + p[1] * cos, p[2]];
  return [[Math.max(chain(q, [[0, 0, 0, 11], [-0.6, 8, 0, 8.4], [-2, 15, 0, 5.6], [-5, 19.5, 0, 3.6], [-7.5, 19, 1, 2.6]], 5) - rough(q, 0.35) * 0.5, -q[1]), FELT], [Math.min(ring(q, [0, 0, 0], 11.4, 3.8, 1.05), ball(q, [-8.6, 16.4, 3], 4.4)) - rough(q, 0.55) * 1.4, FUR]];
}

/** The scene of each picture, and what it shows of it: left, bottom, width and height. */
const PARTS = { man: [man, -28, -3, 72, 121], 'cart-back': [cartBack, 30, -3, 80, 46], 'cart-front': [cartFront, 30, -3, 80, 54], wheel: [frontWheel, -11, -11, 22, 22], heap: [heap, 40, 18, 66, 34], ball: [snowball, -23, -23, 46, 46], cap: [cap, -23.2, -42.8, 64, 64, 8] };

const SUN = unit([-0.55, 0.75, 0.62]), EYE = unit([0, 0.13, 1]), UP = unit(sub([0, 1, 0], mul(EYE, EYE[1])));
const near = (scene, p) => { let d = 1e9, what = 0; for (const [one, kind] of scene(p)) if (one < d) [d, what] = [one, kind]; return [d, what]; };
function look(p, n, what) {
  const grain = noise(p[0] * 1.9, p[1] * 1.9, p[2] * 1.9);
  switch (what) {
    case SNOW: return [[0.93 + grain * 0.02, 0.95 + grain * 0.02, 0.985], 0.12];
    case BLACK: return [[0.045, 0.045, 0.05], 0.5];
    case CARROT: return [blend([0.86, 0.36, 0.07], [0.7, 0.24, 0.04], clamp(0.5 + noise(p[0] * 0.9, p[1] * 0.9, p[2] * 0.9))), 0.18];
    case WOOL: { const band = Math.sin(Math.atan2(p[2], p[0]) * 5 + p[1] * 0.25) > 0.72; return [blend(band ? [0.86, 0.83, 0.74] : [0.09, 0.27, 0.17], [0.03, 0.1, 0.06], clamp(grain * 0.5)), 0.02]; }
    case FELT: return [blend([0.62, 0.05, 0.07], [0.42, 0.02, 0.04], clamp(0.4 + grain * 0.6)), 0.03];
    case FUR: return [[0.9 + grain * 0.06, 0.88 + grain * 0.06, 0.84 + grain * 0.06], 0.02];
    case BARK: return [blend([0.27, 0.18, 0.11], [0.12, 0.08, 0.05], clamp(0.5 + noise(p[0] * 0.6, p[1] * 2.4, p[2] * 2.4))), 0.05];
    case WOOD: return [blend([0.5, 0.31, 0.16], [0.27, 0.15, 0.07], clamp(0.45 + 0.55 * noise(p[0] * 0.12, p[1] * 1.7, p[2] * 1.7) + 0.2 * noise(p[0] * 0.6, p[1] * 4, p[2] * 4))), 0.08];
    default: return [[0.2, 0.21, 0.23], 0.7];
  }
}
function shade(scene, p, what) {
  const e = 0.22, at = (q) => near(scene, q)[0];
  const n = unit([at(add(p, [e, 0, 0])) - at(add(p, [-e, 0, 0])), at(add(p, [0, e, 0])) - at(add(p, [0, -e, 0])), at(add(p, [0, 0, e])) - at(add(p, [0, 0, -e]))]);
  const [colour, shine] = look(p, n, what);
  // Soft shadow of the sun.
  let light = 1;
  for (let t = 1.2; t < 60;) { const d = at(add(p, mul(SUN, t))); light = Math.min(light, (9 * d) / t); if (light < 0.01) { light = 0; break; } t += Math.max(0.6, d); }
  // Less light where surfaces meet.
  let shut = 0; for (let i = 1; i <= 5; i++) shut += (i * 1.7 - at(add(p, mul(n, i * 1.7)))) / 2 ** i; const open = clamp(1 - shut * 0.16);
  const snowy = what === SNOW || what === FUR;
  // Snow lets light through, so its edge to the shadow is soft and its shadow is blue.
  const facing = snowy ? clamp((dot(n, SUN) + 0.35) / 1.35) : clamp(dot(n, SUN)), sun = facing * mix(snowy ? 0.25 : 0.08, 1, clamp(light));
  const sky = 0.5 + 0.5 * n[1], back = clamp(1 - Math.abs(dot(n, EYE))) ** 3;
  const half = unit(add(SUN, EYE)), glint = shine * clamp(dot(n, half)) ** (what === BLACK || what === IRON ? 26 : 12) * light;
  const lit = [1.02, 0.97, 0.88].map((c, i) => sun * c * 0.86 + ([0.4, 0.52, 0.74][i] * sky * 0.62 + [0.2, 0.22, 0.27][i] * (1 - sky) * 0.8) * open);
  return colour.map((c, i) => c * lit[i] + glint + back * (snowy ? 0.1 : 0.05) * open);
}
function render(name) {
  const [scene, left, bottom, wide, high, fine = FINE] = PARTS[name], w = wide * fine, h = high * fine, out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sum = [0, 0, 0]; let seen = 0;
    for (let i = 0; i < SMOOTH * SMOOTH; i++) {
      const px = left + (x + ((i % SMOOTH) + 0.5) / SMOOTH) / fine, py = bottom + high - (y + (Math.floor(i / SMOOTH) + 0.5) / SMOOTH) / fine;
      let p = add(add([px, 0, 0], mul(UP, py)), mul(EYE, 60)), t = 0;
      for (let n = 0; n < 110 && t < 125; n++) { const [d, what] = near(scene, p); if (d < 0.03) { shade(scene, p, what).forEach((c, k) => (sum[k] += c)); seen++; break; } p = add(p, mul(EYE, -d * 0.72)); t += d * 0.72; }
    }
    const at = (y * w + x) * 4; if (!seen) continue;
    // A film curve, and then the brightness of a screen.
    for (let k = 0; k < 3; k++) { const c = sum[k] / seen, film = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); out[at + k] = Math.round(clamp(mix(c, film, 0.45)) ** (1 / 2.2) * 255); }
    out[at + 3] = Math.round((seen / (SMOOTH * SMOOTH)) * 255);
  }
  return [w, h, out];
}
/** For the icons that Windows shows: only the pixels, 256 by 256 (core/src/cap.rgba). */
function smaller([w, , rgba], size) {
  const by = w / size, out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0];
    for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) { const at = ((y * by + j) * w + x * by + i) * 4, solid = rgba[at + 3]; for (let k = 0; k < 3; k++) sum[k] += rgba[at + k] * solid; sum[3] += solid; }
    for (let k = 0; k < 3; k++) out[(y * size + x) * 4 + k] = sum[3] ? sum[k] / sum[3] : 0;
    out[(y * size + x) * 4 + 3] = sum[3] / (by * by);
  }
  return out;
}
function png(w, h, rgba) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); let c = 0xffffffff; for (const b of body) c = table[(c ^ b) & 255] ^ (c >>> 8); const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length); body.copy(out, 4); out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
  const lines = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.concat([Buffer.from([0]), rgba.subarray(y * w * 4, (y + 1) * w * 4)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(lines, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
if (isMainThread) {
  mkdirSync(OUT, { recursive: true });
  // Two at a time, so that the PC stays usable.
  const work = (process.argv[3]?.split(',') ?? Object.keys(PARTS)), next = () => { const name = work.shift(); if (name) new Worker(new URL(import.meta.url), { workerData: { name, OUT } }).once('exit', next); };
  next(); next(); next();
} else { const { name, OUT: folder } = workerData, t = Date.now(), made = render(name), file = png(...made); writeFileSync(join(folder, `${name}.png`), file); if (name === 'cap') writeFileSync(join(folder, 'cap.rgba'), smaller(made, 256)); console.log(name, (file.length / 1000).toFixed(0), 'KB', ((Date.now() - t) / 1000).toFixed(1), 's'); }
