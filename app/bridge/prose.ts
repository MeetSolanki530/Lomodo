import hljs from 'highlight.js/lib/common';
import { type Paint, bold, coloured, columns, grey, inked, isWide, italic, main, ram, underlined, widthOf } from './ink.ts';

/** The colours of code in the dark theme of the app (base.css). */
const inks: Record<string, Paint> = { word: coloured('#e59abf'), text: coloured('#92d3ac'), value: coloured('#93c0ee'), note: grey };
const kinds: Record<string, string> = {
  keyword: 'word', built_in: 'value', type: 'value', literal: 'value', number: 'value', string: 'text', regexp: 'text', symbol: 'text', comment: 'note', quote: 'note', meta: 'note', title: 'value', attr: 'value', attribute: 'value',
  name: 'word', tag: 'word', 'selector-tag': 'word', 'selector-class': 'value', 'selector-id': 'value', variable: 'value', 'template-variable': 'value', addition: 'text', deletion: 'word', section: 'word', property: 'value', params: '', subst: '',
};
const signs: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&amp;': '&' };

/** Code in colours, line by line. */
export function painted(code: string, language: string): string[] {
  if (!inked() || !hljs.getLanguage(language)) return code.split('\n');
  const open: string[] = [];
  let out = '';
  for (const [part, name, end] of hljs.highlight(code, { language, ignoreIllegals: true }).value.matchAll(/<span class="hljs-([\w-]+)[^"]*">|(<\/span>)|[^<]+/g)) {
    if (name) open.push(kinds[name] ?? '');
    else if (end) open.pop();
    else {
      const paint = inks[open.findLast(Boolean) ?? ''] ?? ((text: string) => text);
      out += part.replace(/&(?:lt|gt|quot|amp|#x27);/g, (sign) => signs[sign]!).split('\n').map(paint).join('\n');
    }
  }
  return out.split('\n');
}

interface Word { text: string; wide: number; /** A space stands before it. */ apart: boolean }

/**
 * Shows the Markdown of an answer while it is written, wrapped at words. What is not clear yet waits: a word until its end,
 * a line of code until it is complete, a table until its last row, because its columns depend on all of them.
 * Without colours the text stays as the model wrote it.
 */
export class Prose {
  #held = '';
  #fresh = true;
  #code: { language: string; fence: string; lines: string[] } | null = null;
  #table: string[] = [];
  #strong = false;
  #soft = false;
  #tick = '';
  #title = false;
  #quote = false;
  #before = ' ';
  #at = 0;
  #indent = 0;
  constructor(readonly wide = columns()) {}

  add(more: string, last = false): string {
    if (!inked()) return more;
    this.#held += more.replace(/\r/g, '');
    let out = '';
    for (;;) {
      const before = [this.#held.length, this.#fresh].join();
      out += this.#fresh ? this.#begin(last) : this.#go(last);
      if ([this.#held.length, this.#fresh].join() === before) break;
    }
    if (last) out += this.#endTable();
    return out;
  }

  /** At the start of a line: what kind of line is it? */
  #begin(last: boolean): string {
    const end = this.#held.indexOf('\n');
    const line = end < 0 ? this.#held : this.#held.slice(0, end);
    const whole = end >= 0 || last;
    const take = () => { this.#held = end < 0 ? '' : this.#held.slice(end + 1); };
    if (!this.#held) return '';
    if (this.#code) {
      if (!whole) return '';
      take();
      if (line.trim().startsWith(this.#code.fence) && !line.trim().slice(this.#code.fence.length).trim()) { this.#code = null; return ''; }
      this.#code.lines.push(line);
      return `  ${painted(this.#code.lines.join('\n'), this.#code.language).at(-1)}\n`;
    }
    if (/^\s{0,3}\|/.test(line)) {
      if (!whole) return '';
      take();
      this.#table.push(line.trim());
      return '';
    }
    const table = this.#endTable();
    if (table) return table + this.#begin(last);
    // Perhaps the rest of the sign is still on its way.
    if (!whole && /^\s*(`{1,}[^`\n]*|[-*+]\s+\[?[ xX]?\]?\s?|~+|#{1,6}|[-*+_]+|[-*_ ]+|\d{1,3}[.)]?|>+)?$/.test(line)) return '';
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/.exec(line);
    if (fence) {
      if (!whole) return '';
      take();
      this.#code = { fence: fence[1]!, language: fence[2]!.toLowerCase(), lines: [] };
      return fence[2] ? grey(`  ${fence[2]}\n`) : '';
    }
    if (whole && /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { take(); return `${grey('─'.repeat(Math.min(40, this.wide)))}\n`; }
    const mark = /^(\s*)(#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,3}[.)]\s+|>\s?)/.exec(line);
    this.#fresh = false;
    if (!mark) return '';
    this.#held = this.#held.slice(mark[0].length);
    const [, lead, sign] = mark as unknown as [string, string, string];
    if (sign.startsWith('#')) { this.#title = true; return ''; }
    if (sign.startsWith('>')) { this.#quote = true; this.#at = this.#indent = 2; return grey('│ '); }
    const done = /\[(.)\]/.exec(sign);
    const shown = done ? (done[1] === ' ' ? '[ ]' : '[x]') : /^\d/.test(sign) ? sign.trim() : '•';
    this.#at = this.#indent = lead.length + shown.length + 1;
    return `${lead}${main(shown)} `;
  }

  /** Inside a line: all words that are complete. */
  #go(last: boolean): string {
    const end = this.#held.indexOf('\n');
    let line = end < 0 ? this.#held : this.#held.slice(0, end);
    if (end < 0 && !last) {
      // Up to the last space, or the last letter of a script that has none. A link stays in one piece.
      let cut = 0;
      for (const { index } of line.matchAll(/\s|[\u2e80-\u303e\u3041-\ua4cf\uf900-\ufaff\uff00-\uff60]/gu)) cut = index + 1;
      const link = line.lastIndexOf('[', cut);
      const rest = link < 0 ? '' : line.slice(link);
      const whole = /^\[[^\]]*\]\([^)]*\)/.exec(rest);
      if (rest && rest.length < 400 && !/^\[[^\]]*\][^(]/.test(rest) && (!whole || cut < link + whole[0].length)) cut = Math.min(cut, link);
      line = line.slice(0, cut);
    }
    this.#held = this.#held.slice(line.length + (end < 0 ? 0 : 1));
    let out = '';
    for (const { text, wide, apart } of this.#words(line)) {
      const room = this.#at + Number(apart) + wide <= this.wide;
      if (!room && this.#at > this.#indent) { out += `\n${this.#quote ? grey('│ ') : ' '.repeat(this.#indent)}`; this.#at = this.#indent; } else if (apart && this.#at > this.#indent) { out += ' '; this.#at++; }
      out += text;
      this.#at += wide;
    }
    if (end >= 0) {
      out += '\n';
      this.#fresh = true;
      this.#title = this.#strong = this.#soft = this.#quote = false;
      [this.#tick, this.#before, this.#at, this.#indent] = ['', ' ', 0, 0];
    }
    return out;
  }

  #space = false;
  /** Splits a text into words that carry their colours. */
  #words(line: string): Word[] {
    const words: Word[] = [];
    let word: Word | null = null;
    const put = (text: string, paint: Paint) => {
      for (const part of text.match(/\s+|\S+/g) ?? []) {
        if (/^\s/.test(part)) { word = null; this.#space = true; continue; }
        // Scripts without spaces may break anywhere.
        for (const piece of part.match(/[\u2e80-\u303e\u3041-\ua4cf\uf900-\ufaff\uff00-\uff60]|[^\u2e80-\u303e\u3041-\ua4cf\uf900-\ufaff\uff00-\uff60]+/gu)!) {
          if (!word || isWide(piece[0]!)) { word = { text: '', wide: 0, apart: this.#space }; this.#space = false; words.push(word); }
          word.text += paint(piece);
          word.wide += widthOf(piece);
        }
      }
    };
    const usual: Paint = (text) => {
      const inner = this.#title ? main(text) : this.#quote ? grey(text) : this.#soft ? italic(text) : text;
      return this.#title || this.#strong ? bold(inner) : inner;
    };
    for (let rest = line; rest;) {
      const [part, ticks, twice, once, link, address, escaped] = (this.#tick
        ? /^(`+)|^[^`]+/ : /^(`+)|^(\*\*|__)|^([*_])|^\[([^\]]+)\]\(([^)\s]+)[^)]*\)|^\\([\\`*_[\]()#+.!|~-])|^[^`*_[\\]+|^[\s\S]/).exec(rest)!;
      rest = rest.slice(part.length);
      const [before, after] = [this.#before, rest[0] ?? ' '];
      this.#before = part.at(-1)!;
      const opens = !/\s/.test(after) && !/[\p{L}\p{N}]/u.test(before);
      const closes = !/\s/.test(before) && !/[\p{L}\p{N}]/u.test(after);
      if (ticks && (!this.#tick || this.#tick === ticks)) this.#tick = this.#tick ? '' : ticks;
      else if (this.#tick) put(part, ram);
      else if (twice && (this.#strong ? !/\s/.test(before) : !/\s/.test(after))) this.#strong = !this.#strong;
      else if (once && (this.#soft ? closes : opens)) this.#soft = !this.#soft;
      else if (link) { put(link, (text) => underlined(main(text))); if (address !== link) put(` (${address})`, grey); } else put(escaped ?? part, usual);
    }
    return words;
  }

  #endTable(): string {
    if (!this.#table.length) return '';
    const lines = this.#table;
    this.#table = [];
    const cells = lines.map((line) => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|')));
    const isRule = (row: string[]) => row.every((cell) => /^:?-+:?$/.test(cell));
    const count = Math.max(...cells.map((row) => row.length));
    const right = (cells.find(isRule) ?? []).map((cell) => /^-+:$/.test(cell));
    const rows = cells.filter((row) => !isRule(row)).map((row, i) => Array.from({ length: count }, (_, c) => {
      [this.#strong, this.#soft, this.#tick, this.#before, this.#space, this.#title] = [false, false, '', ' ', false, i === 0];
      const words = this.#words(row[c] ?? '');
      this.#title = this.#strong = this.#soft = false;
      return words;
    }));
    [this.#tick, this.#before, this.#space] = ['', ' ', false];
    if (!rows.length) return '';
    const natural = Array.from({ length: count }, (_, c) => Math.max(1, ...rows.map((row) => row[c]!.reduce((sum, w) => sum + w.wide + Number(w.apart), 0))));
    const room = this.wide - 3 * count - 1;
    // Too narrow for columns: each row as a small list.
    if (room < count * 8) return `${rows.slice(1).map((row) => row.map((cell, c) => `${rows[0]![c]!.map(shown).join('')}${grey(':')} ${cell.map(shown).join('')}`).join('\n')).join(`\n${grey('─'.repeat(8))}\n`)}\n`;
    const wide = [...natural];
    // The widest column gives way first.
    while (wide.reduce((a, b) => a + b, 0) > room) wide[wide.indexOf(Math.max(...wide))]!--;
    const edge = (l: string, m: string, r: string) => `${grey(l + wide.map((w) => '─'.repeat(w + 2)).join(m) + r)}\n`;
    const draw = (row: Word[][]) => {
      const laid = row.map((cell, c) => laidOut(cell, wide[c]!));
      return Array.from({ length: Math.max(...laid.map((l) => l.length)) }, (_, i) => `${grey('│')}${laid.map((l, c) => { const part = l[i] ?? ''; const gap = ' '.repeat(Math.max(0, wide[c]! - widthOf(part))); return ` ${right[c] ? gap + part : part + gap} `; }).join(grey('│'))}${grey('│')}\n`).join('');
    };
    return edge('┌', '┬', '┐') + draw(rows[0]!) + (rows.length > 1 ? edge('├', '┼', '┤') : '') + rows.slice(1).map(draw).join('') + edge('└', '┴', '┘');
  }
}
const shown = ({ text, apart }: Word) => `${apart ? ' ' : ''}${text}`;

/** The words of a cell in lines that fit. A word that is longer than the column is cut, without its colours. */
function laidOut(words: Word[], wide: number): string[] {
  const lines: string[] = [''];
  let at = 0;
  for (const word of words) {
    if (at && at + Number(word.apart) + word.wide > wide) { lines.push(''); at = 0; }
    if (word.wide > wide) {
      let part = '';
      for (const letter of word.text.replace(/\x1b\[[\d;]*m/g, '')) {
        if (widthOf(part + letter) > wide) { lines[lines.length - 1] = part; lines.push(''); part = ''; }
        part += letter;
      }
      lines[lines.length - 1] = part;
      at = widthOf(part);
      continue;
    }
    lines[lines.length - 1] += at ? shown(word) : word.text;
    at += (at ? Number(word.apart) : 0) + word.wide;
  }
  return lines;
}
