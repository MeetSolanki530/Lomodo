import temml from 'temml';
import type { MarkedExtension, Tokens } from 'marked';

/** Marks that open and close a formula. `whole` formulas get their own line. */
const closed = [
  { pattern: /^\$\$([\s\S]+?)\$\$/, whole: true },
  { pattern: /^\\\[([\s\S]+?)\\\]/, whole: true },
  { pattern: /^\\\(([\s\S]+?)\\\)/, whole: false },
  { pattern: /^(\\begin\{(equation|align|aligned|gather|cases|[bpvV]?matrix)(\*?)\}[\s\S]+?\\end\{\2\3\})/, whole: true },
  // Not "$5 and $10": no space inside the marks, and no digit after them.
  { pattern: /^\$((?:\\.|[^\\\s$])(?:(?:\\.|[^\\$\n])*?(?:\\.|[^\\\s$]))?)\$(?!\d)/, whole: false },
];

/** A price with words behind it, such as "$5, or US$". */
const isPrice = (text: string) => /^\d[\d.,]*[^\\]*\s[a-z]{2,}/i.test(text);

function read(source: string): { raw: string; text: string; whole: boolean } | undefined {
  for (const { pattern, whole } of closed) {
    const found = pattern.exec(source);
    if (found?.[1]?.trim() && (whole || !source.startsWith('$') || !isPrice(found[1]))) return { raw: found[0], text: found[1].trim(), whole };
  }
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A live answer is drawn again for each new word. */
const drawings = new Map<string, string>();

/** MathML, which the browser draws itself. A formula with a mistake is shown as it was written. */
export function draw(text: string, whole: boolean): string {
  const name = `${whole}${text}`;
  const known = drawings.get(name);
  if (known !== undefined) return known;
  const html = make(text, whole);
  if (drawings.size > 500) drawings.clear();
  drawings.set(name, html);
  return html;
}

function make(text: string, whole: boolean): string {
  try {
    return temml.renderToString(text, { displayMode: whole, throwOnError: true, trust: false, maxExpand: 500, maxSize: [20, 40] });
  } catch {
    return `<code>${escape(text)}</code>`;
  }
}

/** Teaches the Markdown reader formulas. `put` gives what stands in the page for each one. */
export function formulas(put: (text: string, whole: boolean) => string): MarkedExtension {
  const renderer = (token: Tokens.Generic) => put(token.text, token.whole);
  return {
    extensions: [
      {
        // Before paragraphs, because a line of a formula may start with "=" or "-".
        name: 'formulaBlock', level: 'block', renderer,
        start: (source) => { const at = source.search(/\n {0,3}(?:\$\$|\\\[|\\begin\{)/); return at < 0 ? undefined : at + 1; },
        tokenizer(source) {
          const lead = /^ {0,3}(?=\$\$|\\\[|\\begin\{)/.exec(source)?.[0];
          const found = lead === undefined ? undefined : read(source.slice(lead.length));
          const rest = found && /^[ \t]*(?:\n+|$)/.exec(source.slice(lead!.length + found.raw.length));
          return found && rest ? { type: 'formulaBlock', ...found, raw: lead + found.raw + rest[0] } : undefined;
        },
      },
      {
        name: 'formula', level: 'inline', renderer,
        start: (source) => { const at = source.search(/\$|\\[([]|\\begin\{/); return at < 0 ? undefined : at; },
        tokenizer(source) {
          const found = read(source);
          return found && { type: 'formula', ...found };
        },
      },
    ],
  };
}

/** Holds back a formula that is only half written, but not for longer than a formula can be. */
export function holdBack(markdown: string): string {
  const marks = /```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|(\$\$|\\\[|\\\(|\\$)/g;
  for (let mark = marks.exec(markdown); mark; mark = marks.exec(markdown)) {
    if (!mark[1]) continue;
    if (markdown.length - mark.index < 1500) return markdown.slice(0, mark.index);
    break;
  }
  const at = markdown.lastIndexOf('\n') + 1;
  const line = markdown.slice(at).replace(/`[^`]*`|\$\$.*?\$\$/g, (part) => ' '.repeat(part.length));
  const single = [...line.matchAll(/(?<![\\$])\$(?!\$)/g)];
  const open = single.length % 2 ? single.at(-1)!.index : -1;
  // "$5" is a price until something of a formula follows it.
  return open >= 0 && /^\$(?:$|[^\s\d]|\d+[a-z\\^_{+*=])/i.test(line.slice(open)) ? markdown.slice(0, at + open) : markdown;
}

const words: Record<string, string> = {
  times: 'times', cdot: 'times', div: 'divided by', pm: 'plus or minus', le: 'is at most', leq: 'is at most', ge: 'is at least', geq: 'is at least',
  ne: 'is not', neq: 'is not', approx: 'is about', to: 'to', rightarrow: 'to', infty: 'infinity', sum: 'the sum of', int: 'the integral of', degree: 'degrees',
};

/** A formula in words, for reading aloud. */
export function say(formula: string): string {
  let text = formula;
  // From the inside out, because fractions and roots may be nested.
  for (let before = ''; before !== text; ) {
    before = text;
    text = text
      .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|boxed)\s*\{([^{}]*)\}/g, ' $1 ')
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, ' $1 over $2 ')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, ' the square root of $1 ')
      .replace(/\^\s*(?:\{\s*2\s*\}|2)/g, ' squared ').replace(/\^\s*(?:\{\s*3\s*\}|3)/g, ' cubed ')
      .replace(/\^\s*\\circ|\^\s*\{\s*\\circ\s*\}/g, ' degrees ')
      .replace(/\^\s*(?:\{([^{}]*)\}|(\w))/g, ' to the power $1$2 ')
      .replace(/_\s*(?:\{([^{}]*)\}|(\w))/g, ' $1$2 ');
  }
  return text
    .replace(/\\(?:begin|end)\s*\{[^{}]*\}|\\(?:left|right|quad|qquad|displaystyle)(?![a-z])|\\[,;:! ]|\\\\|&/gi, ' ')
    .replace(/\\([a-z]+)/gi, (_, name: string) => ` ${words[name] ?? name} `)
    .replace(/\\%|%/g, ' percent ').replace(/=/g, ' equals ').replace(/\+/g, ' plus ').replace(/-/g, ' minus ')
    .replace(/</g, ' is less than ').replace(/>/g, ' is more than ')
    .replace(/[{}\\$]/g, ' ').replace(/\s+/g, ' ').trim();
}
