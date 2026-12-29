import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bar, codeOf, depthOf, grey, main, pad, switchInk, useColour, widthOf, wordsFrom } from '../../bridge/ink.ts';
import { begin, drawn, press } from '../../bridge/picker.ts';
import { Prose, painted } from '../../bridge/prose.ts';

const plain = (text: string) => text.replace(/\x1b\[[\d;]*m/g, '');
/** In pieces of this length, as a model may send it. */
const show = (text: string, wide = 60, piece = 1) => { const prose = new Prose(wide); let out = ''; for (let i = 0; i < text.length; i += piece) out += prose.add(text.slice(i, i + piece)); return out + prose.add('', true); };

beforeEach(() => switchInk(3));
afterEach(() => { switchInk(0); useColour('green'); });

describe('what a terminal can show', () => {
  it('finds out how many colours there are', () => {
    const screen = (bits: number) => ({ isTTY: true, getColorDepth: () => bits });
    expect([24, 8, 4, 1].map((bits) => depthOf({}, screen(bits)))).toEqual([3, 2, 1, 0]);
    // A program that reads, a wish for no colours, a wish for colours, and Git Bash that hides its terminal.
    expect([depthOf({}, {}), depthOf({ NO_COLOR: '1', FORCE_COLOR: '3' }, screen(24)), depthOf({ FORCE_COLOR: '0' }, screen(24)), depthOf({ TERM: 'dumb' }, screen(24)), depthOf({ FORCE_COLOR: '2' }, {}), depthOf({}, {}, true)]).toEqual([0, 0, 0, 0, 2, 3]);
    expect([codeOf('#ff0000', 3), codeOf('#ff0000', 2), codeOf('#ff2020', 1), codeOf('#7eb0ee', 1)]).toEqual(['38;2;255;0;0', '38;5;196', '91', '94']);
  });
  it('uses the chosen colour, and none when a program reads', () => {
    useColour('blue');
    expect(main('x')).toBe('\x1b[38;2;126;176;238mx\x1b[39m');
    expect(plain(bar(0.25, main, 8))).toBe('██░░░░░░');
    switchInk(0);
    expect([main('x'), grey('y'), new Prose().add('**as** `it` is')]).toEqual(['x', 'y', '**as** `it` is']);
  });
  it('knows how wide letters are, and reads what old consoles send', () => {
    expect(['abc', 'é', 'e\u0301', '你好', '👍', '👨‍👩‍👧', main('ab'), 'नमस्ते'].map(widthOf).slice(0, 7)).toEqual([3, 1, 1, 4, 2, 2, 2]);
    expect(widthOf(pad('你好', 6))).toBe(6);
    expect(wordsFrom(Buffer.from('Grüße नमस्ते'))).toBe('Grüße नमस्ते');
    expect(wordsFrom(Buffer.from('\ufeffGrüße', 'utf16le'))).toBe('Grüße');
  });
});

describe('an answer in a terminal', () => {
  it('is the same however it is cut', () => {
    const text = '# Title\nSome **strong**, *soft* and `co de`, 2 * 3 = 6, 2*3*4, snake_case_name.\n- one\n  * two\n1. first\n- [x] done\n> said\n\n---\n```js\nlet a = `b` ** 2;\n# no title\n```\nSee [the page](https://a.b/c_d_e) or \\*this\\*.\n| A | B |\n|---|--:|\n| **x** | 1 |\n| y | 22 |\nEnd';
    const wanted = `Title\nSome strong, soft and co de, 2 * 3 = 6, 2*3*4,\nsnake_case_name.\n• one\n  • two\n1. first\n[x] done\n│ said\n\n${'─'.repeat(40)}\n  js\n  let a = \`b\` ** 2;\n  # no title\nSee the page (https://a.b/c_d_e) or *this*.\n┌───┬────┐\n│ A │  B │\n├───┼────┤\n│ x │  1 │\n│ y │ 22 │\n└───┴────┘\nEnd`;
    for (const piece of [1, 2, 7, 1000]) expect(plain(show(text, 50, piece)), `pieces of ${piece}`).toBe(wanted);
    // Nothing gets lost when an answer is stopped.
    expect(['#', '-', 'a *', '[x](htt', '```js\nlet', '| a |'].map((t) => plain(show(t)).trim())).toEqual(['#', '-', 'a *', '[x](htt', 'js\n  let', '┌───┐\n│ a │\n└───┘']);
  });
  it('wraps at words, also in lists and in Chinese', () => {
    for (const line of plain(show(`- ${'word '.repeat(30)}\n${'你好世界'.repeat(20)}\n${'x'.repeat(10)} **${'bold '.repeat(20).trim()}**`, 40)).split('\n')) expect(widthOf(line), line).toBeLessThanOrEqual(40);
    expect(plain(show('- aaa bbb ccc', 9))).toBe('• aaa bbb\n  ccc');
  });
  it('fits tables into the window', () => {
    const table = `| Name | About |\n|---|---|\n| one | ${'long text '.repeat(12)}|\n| 你好 | https://example.com/${'a'.repeat(60)} |\n`;
    const lines = plain(show(table, 50)).trimEnd().split('\n');
    expect(new Set(lines.map(widthOf)).size).toBe(1);
    expect(widthOf(lines[0]!)).toBeLessThanOrEqual(50);
    expect(plain(show(table, 20))).toContain('Name: one\nAbout: long text');
  });
  it('gives each part its colour', () => {
    const out = show('# T\n**b** `c`\n```python\nx = "s" # n\n```\n');
    expect(out).toContain('\x1b[1m\x1b[38;2;100;183;140mT');
    expect(out).toContain('\x1b[1mb\x1b[22m');
    expect(out).toContain(`\x1b[${codeOf('#f2ae2e')}mc`);
    expect(painted('x = "s" # n', 'python')[0]).toBe(`x = \x1b[${codeOf('#92d3ac')}m"s"\x1b[39m \x1b[90m# n\x1b[39m`);
    expect(painted('a <b> & "c"', 'unknown')).toEqual(['a <b> & "c"']);
    expect(plain(painted('a < b && c > "d"', 'js')[0]!)).toBe('a < b && c > "d"');
  });
});

it('chooses a colour with the keys', () => {
  let now = begin('green');
  now = press(now, 'right');
  expect(now.name).toBe('olive');
  expect(press(begin('green'), 'left').name).toBe('grey');
  for (const key of ['down', 'right', 'x']) now = press(now, key);
  expect(now).toEqual({ row: 1, mix: [187, 189, 94], name: '#bbbd5e' });
  for (let i = 0; i < 9; i++) now = press(now, 'left', true);
  expect(now.name).toBe('#00bd5e');
  expect(plain(drawn(now))).toMatch(/> Red +░{24} 0/);
  expect(press(now, 'up').row).toBe(0);
});
