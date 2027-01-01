import DOMPurify from 'dompurify';
import { Marked, type Tokens } from 'marked';
import { drawCode } from './code.ts';
import { draw, formulas, holdBack, say } from './formula.ts';

// Model output is untrusted. Media and forms are dropped, because loading a
// remote file would tell its server what the chat is about.
const purifier = DOMPurify(window);
purifier.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

// Formulas are drawn by us, so they join the page after cleaning. Nobody can guess the mark that holds their place.
const mark = crypto.randomUUID();
const place = new RegExp(`${mark}-(\\d+)-`, 'g');
let drawn: string[] = [];
const hold = (html: string) => `${mark}-${drawn.push(html) - 1}-`;
const settings = { gfm: true, breaks: true, async: false } as const;
const reader = new Marked(settings, formulas((text, whole) => hold(draw(text, whole))));
// Blocks of code get colours, and lists of tasks keep their boxes.
/** Columns that hold only numbers line up on the right, unless the model chose the middle. */
reader.use({
  renderer: {
    // Drawn by us from escaped text, so it joins after cleaning, like a formula.
    code: ({ text, lang }) => hold(drawCode(text, lang)),
    checkbox: ({ checked }) => (checked ? '☑ ' : '☐ '),
  },
  walkTokens(token) {
    if (token.type !== 'table') return;
    const { header, rows, align } = token as Tokens.Table;
    header.forEach((head, i) => {
      const cells = rows.map((row) => row[i]!);
      if (align[i] === 'center' || !cells.length || !cells.every((c) => /^[-+]?[$€£₹]?\s?\d[\d.,\s]*%?$/.test(c.text.trim()))) return;
      for (const cell of [head, ...cells]) cell.align = 'right';
    });
  },
});
const speaker = new Marked(settings, formulas((text, whole) => hold(` ${say(text).replace(/[<>&]/g, ' ')}${whole ? '.' : ''} `)));

function convert(marked: Marked, markdown: string): string {
  drawn = [];
  // Models write narrow spaces, which are hardly to be seen in the fonts of this app.
  const html = purifier.sanitize(marked.parse(markdown.replace(/[\u2009\u202f]/g, '\u00a0')) as string, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'em', 'del', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'a', 'hr',
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['href', 'start', 'align'],
    // Their values are no addresses, so the rule for addresses does not apply.
    ADD_URI_SAFE_ATTR: ['start', 'align'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i,
  });
  return drawn.length ? html.replace(place, (_, n) => drawn[Number(n)] ?? '') : html;
}

/** A wide table moves sideways in its own frame, so that its words need not be cut. */
export const toHtml = (markdown: string) => convert(reader, markdown).replace(/<table>/g, '<div class="table"><table>').replace(/<\/table>/g, '</table></div>');
/** The same page, with formulas in words. */
export const toSpokenHtml = (markdown: string) => convert(speaker, markdown);

/** Closes or holds back marks that are only half written, so they do not flash while an answer arrives. */
export function settle(source: string): string {
  const markdown = holdBack(source);
  const at = markdown.lastIndexOf('\n') + 1;
  const before = markdown.slice(0, at);
  let line = markdown.slice(at);
  const inCode = (before.match(/^\s*```/gm)?.length ?? 0) % 2 === 1;
  if (/^\s*`{1,2}$/.test(line)) return before;
  if (inCode) return markdown;
  if (/^\s*```/.test(line)) return before;
  // A lone "-" would turn the line above into a heading.
  if (/^\s*([-*+=]+|#{1,6}|\d+\.)\s*$/.test(line)) return before;
  // A table is only a table after its second row.
  if (/^\s*\|/.test(line)) {
    const [above = '', top = ''] = before.split('\n').slice(-3, -1).reverse();
    const ruler = (row: string) => /^[ \t|:-]*$/.test(row) && row.includes('-');
    if (!/^\s*\|/.test(above)) return before;
    if (!/^\s*\|/.test(top) && !ruler(above)) return before.slice(0, -above.length - 1);
  } else if (!line && /(^|\n)[ \t]*\|[^\n]*\n$/.test(before)) {
    // The first row is complete, and the second has not begun.
    const [above = '', top = ''] = before.split('\n').slice(-3, -1).reverse();
    if (!/^\s*\|/.test(top)) return before.slice(0, -above.length - 1);
  }
  if ((line.match(/`/g)?.length ?? 0) % 2) return before + (line.endsWith('`') ? line.slice(0, -1) : `${line}\``);
  line = line.replace(/!?\[([^\]]*)(\]\([^)]*)?$/, '$1');
  if ((line.replace(/`[^`]*`/g, '').match(/\*\*/g)?.length ?? 0) % 2) {
    const open = line.replace(/\*+$/, '').trimEnd();
    line = line.endsWith('**') && (open.match(/\*\*/g)?.length ?? 0) % 2 === 0 ? open : `${open}**`;
  }
  return before + line;
}

/** The parts of a document with their place in its text, so that one of them can be changed. One part for all of it when they cannot be told apart. */
export function blocksOf(markdown: string): { text: string; start: number; end: number }[] {
  const all = [{ text: markdown, start: 0, end: markdown.length }];
  // The library counts other line ends and tabs in its own way.
  if (/[\r\t]/.test(markdown)) return all;
  const tokens = reader.lexer(markdown);
  // Links that are explained at the end belong to all parts.
  if (Object.keys(tokens.links).length || tokens.map((t) => t.raw).join('') !== markdown) return all;
  let at = 0;
  return tokens.flatMap(({ type, raw }) => { const start = at; at += raw.length; return type === 'space' ? [] : [{ text: raw, start, end: at }]; });
}
