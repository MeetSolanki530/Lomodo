import { isOwn, shadesOf } from '../src/lib/accent.ts';

// Colours of a terminal, and what each terminal can show.

/** How many colours: 0 none, 1 the sixteen of every console, 2 256 of them, 3 all. */
export type Depth = 0 | 1 | 2 | 3;
interface Screen { isTTY?: boolean; getColorDepth?: () => number; columns?: number }

/** Git Bash can hide that it is a terminal. The program that starts this one finds out (core/cli/src/terminal.rs): "i" for the input, "o" for the output. */
const hidden = process.env.APP_PTY ?? '';
export const typed = () => Boolean(process.stdin.isTTY) || hidden.includes('i');
export const seen = () => Boolean(process.stdout.isTTY) || hidden.includes('o');
export const columns = () => process.stdout.columns || 80;

export function depthOf(env: Record<string, string | undefined>, screen: Screen, pty = false): Depth {
  if (env.NO_COLOR) return 0;
  const force = env.FORCE_COLOR?.toLowerCase();
  if (force) return force === '0' || force === 'false' ? 0 : force === '1' ? 1 : force === '2' ? 2 : 3;
  if (env.TERM === 'dumb' || !(screen.isTTY || pty)) return 0;
  if (pty || env.COLORTERM === 'truecolor') return 3;
  const bits = screen.getColorDepth?.() ?? 4;
  return bits >= 24 ? 3 : bits >= 8 ? 2 : bits >= 4 ? 1 : 0;
}

let depth = depthOf(process.env, process.stdout, hidden.includes('o'));
let accent = '#64b78c';
/** For tests. */
export function switchInk(to: Depth) { depth = to; }
export const inked = () => depth > 0;

const night: Record<string, string> = { green: '#64b78c', olive: '#b3bd5e', teal: '#5bb5c2', blue: '#7eb0ee', indigo: '#a0a6f2', purple: '#b79ae8', pink: '#e394be', brown: '#d3a27c', grey: '#c3c8c4' };
/** The bright shade, because a terminal is dark. */
export const brightOf = (name: string) => (isOwn(name) ? shadesOf(name).dark : (night[name] ?? night.green!));
export function useColour(name: string) { accent = brightOf(name); }

const basic: [number, number, number, number][] = [[91, 231, 72, 86], [92, 22, 198, 12], [93, 249, 241, 165], [94, 59, 120, 255], [95, 180, 0, 158], [96, 97, 214, 214], [97, 242, 242, 242]];
/** The code for a colour, or for the nearest one that this terminal has. */
export function codeOf(hex: string, level: Depth = depth): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
  if (level === 3) return `38;2;${r};${g};${b}`;
  if (level === 2) { const six = (v: number) => (v < 48 ? 0 : v < 115 ? 1 : Math.floor((v - 35) / 40)); return `38;5;${16 + 36 * six(r) + 6 * six(g) + six(b)}`; }
  // Compared by its tone, because a pale colour is near to white.
  const [low, high] = [Math.min(r, g, b), Math.max(r, g, b)];
  const [tr, tg, tb] = high - low < 40 ? [r, g, b] : [r, g, b].map((v) => ((v - low) / (high - low)) * 255) as [number, number, number];
  return String(basic.map(([code, x, y, z]) => [code, (x - tr) ** 2 + (y - tg) ** 2 + (z - tb) ** 2]).sort((x, y) => x[1]! - y[1]!)[0]![0]);
}
export type Paint = (text: string) => string;
const code = (open: string, close: string): Paint => (text) => (depth && text ? `\x1b[${open}m${text}\x1b[${close}m` : text);
export const coloured = (hex: string): Paint => (text) => (depth && text ? `\x1b[${codeOf(hex)}m${text}\x1b[39m` : text);
export const bold = code('1', '22');
export const italic = code('3', '23');
export const underlined = code('4', '24');
export const grey = code('90', '39');
export const red = code('91', '39');
export const main: Paint = (text) => coloured(accent)(text);
/** What they mean in the app: green is the graphics card, amber is the processor and its memory. */
export const gpu = coloured('#58b586');
export const ram = coloured('#f2ae2e');
export const sign = () => (depth ? main('≡') + ram('■') : '');
export const field = (name: string) => coloured(brightOf(name))('██');

const splitter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}|\ufe0f/u;
export const isWide = (letter: string) => WIDE.test(letter);
/** Cells that a text takes up: Chinese letters and emoji take two, accents and codes for colours none. */
export function widthOf(text: string): number {
  const plain = text.replace(/\x1b\[[\d;]*m/g, '');
  if (/^[\x20-\x7e]*$/.test(plain)) return plain.length;
  let wide = 0;
  for (const { segment } of splitter.segment(plain)) wide += isWide(segment) ? 2 : /^[\p{M}\p{Cf}\p{Cc}]+$/u.test(segment) ? 0 : 1;
  return wide;
}
export const pad = (text: string, wide: number) => text + ' '.repeat(Math.max(0, wide - widthOf(text)));

/** How full something is. These signs are in the fonts of old consoles too. */
export function bar(part: number, paint: Paint = main, wide = 20) {
  const full = Math.max(0, Math.min(wide, Math.round(part * wide)));
  return `${paint('█'.repeat(full))}${grey('░'.repeat(wide - full))}`;
}

/** What a program or an old console sends: UTF-8, or UTF-16 with its mark in front. */
export function wordsFrom(bytes: Uint8Array): string {
  const kind = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(kind).decode(bytes);
}
