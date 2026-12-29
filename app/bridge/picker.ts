import { emitKeypressEvents } from 'node:readline';
import { accents, isOwn } from '../src/lib/accent.ts';
import { bold, coloured, brightOf, field, grey, inked, pad } from './ink.ts';

type Mix = [number, number, number];
export interface Picking { row: number; mix: Mix; name: string }
const names = accents as readonly string[];
const hexOf = (mix: Mix) => `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const mixOf = (name: string) => { const hex = isOwn(name) ? name : brightOf(name); return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Mix; };
export const begin = (name: string): Picking => ({ row: isOwn(name) ? 1 : 0, mix: mixOf(name), name });

/** What a key changes. The first row holds the named colours, the others red, green and blue. */
export function press({ row, mix, name }: Picking, key: string, quick = false): Picking {
  if (key === 'up') return { row: (row + 3) % 4, mix, name };
  if (key === 'down') return { row: (row + 1) % 4, mix, name };
  const step = key === 'right' ? 1 : key === 'left' ? -1 : 0;
  if (!step) return { row, mix, name };
  if (row === 0) {
    const at = names.indexOf(name);
    const next = names[at < 0 ? 0 : (at + step + names.length) % names.length]!;
    return { row, mix: mixOf(next), name: next };
  }
  const changed = mix.map((v, i) => (i === row - 1 ? Math.max(0, Math.min(255, v + step * (quick ? 32 : 8))) : v)) as Mix;
  return { row, mix: changed, name: hexOf(changed) };
}

export function drawn({ row, mix, name }: Picking): string {
  const mark = (i: number, text: string) => (row === i ? `${bold('>')} ${bold(pad(text, 7))}` : `  ${pad(text, 7)}`);
  const slide = (value: number, hex: string) => { const full = Math.round((value / 255) * 24); return `${coloured(hex)('█'.repeat(full))}${grey('░'.repeat(24 - full))} ${value}`; };
  return [
    `${mark(0, 'Colour')} ${names.map((one) => (one === name ? `[${field(one)}]` : ` ${field(one)} `)).join('')} ${isOwn(name) ? '' : name}`,
    `${mark(1, 'Red')} ${slide(mix[0], '#e74856')}`, `${mark(2, 'Green')} ${slide(mix[1], '#58b586')}`, `${mark(3, 'Blue')} ${slide(mix[2], '#7eb0ee')}`,
    '', `  ${pad('Looks', 7)} ${coloured(brightOf(name))(`██████  Lomodo ${name}`)}`,
    '', grey('  Arrow keys choose, Shift goes faster. Enter keeps it, Esc leaves it as it was.'),
  ].map((line) => `${line}\x1b[K`).join('\n');
}

/** Lets a person choose with the keys. Null when they left. */
export function pick(name: string): Promise<string | null> {
  const { stdin, stdout } = process;
  if (!inked() || !stdin.isTTY || !stdout.isTTY) return Promise.resolve(null);
  let now = begin(name);
  const lines = drawn(now).split('\n').length;
  stdout.write(`\x1b[?25l${drawn(now)}`);
  emitKeypressEvents(stdin);
  stdin.setRawMode(true).resume();
  return new Promise((done) => {
    const end = (chosen: string | null) => {
      stdin.off('keypress', key).setRawMode(false).pause();
      stdout.write('\x1b[?25h\n');
      done(chosen);
    };
    const key = (_: string, { name: pressed = '', ctrl = false, shift = false }: { name?: string; ctrl?: boolean; shift?: boolean }) => {
      if (pressed === 'return' || pressed === 'enter') return end(now.name);
      if (pressed === 'escape' || pressed === 'q' || (ctrl && pressed === 'c')) return end(null);
      now = press(now, pressed, shift);
      stdout.write(`\r\x1b[${lines - 1}A${drawn(now)}`);
    };
    stdin.on('keypress', key);
  });
}
