import type { Message } from './backend/types.ts';
import { viewable } from './code.ts';
import { lookOf, plainName } from './looks.ts';
import { toHtml } from './markdown.ts';

export { type Look, endingOf, lookOf, plainName } from './looks.ts';

/** What a model makes beside the chat: pages, documents, drawings, tables and code. The same name again is the next version. */
/** 'own' is the file as the model wrote it. */
export type Format = 'own' | 'html' | 'docx' | 'pdf' | 'png';
export interface Version { text: string; /** The answer that it belongs to. */ message?: string; at?: number; /** The model that wrote it. */ by?: string; /** The person changed it. */ mine?: boolean; as?: 'docx' | 'pdf' }
/** As it was asked for: a report for Word is called so, and not after the signs it is written in. */
export const calledBy = (name: string, as?: 'docx' | 'pdf') => (as ? `${plainName(name)}.${as}` : name);
export interface Artifact { name: string; versions: Version[] }

export function artifactsOf(messages: Message[]): Artifact[] {
  const all = new Map<string, Artifact>();
  for (const { id, at, made } of messages) for (const { name, text, ...who } of made ?? []) {
    const key = name.toLowerCase();
    const known = all.get(key) ?? { name, versions: [] };
    known.versions.push({ ...(at ? { at } : {}), ...who, text, message: id });
    all.set(key, known);
  }
  return [...all.values()];
}

/** A page that works with its visitor would be dead on paper. */
const ACTS = /<(?:script|canvas|form|button|input|select|textarea|video|audio)\b/i;
/** In what it can be saved. A PDF needs the window of the app. */
export function formatsOf(name: string, text: string, prints: boolean): Format[] {
  const pdf: Format[] = prints ? ['pdf'] : [];
  switch (lookOf(name)) {
    case 'page': return ['own', ...pdf, ...(ACTS.test(text) ? [] : ['docx'] as const)];
    case 'words': case 'table': case 'plain': return ['own', 'docx', ...pdf, 'html'];
    case 'picture': return ['own', 'png', ...pdf];
    default: return ['own'];
  }
}

/** Things that a page wants from the internet. The preview loads nothing from there. */
export const wantsNet = (html: string) => /<(?:script|img|iframe|audio|video|source)\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?\/\/|<link\b[^>]*\bhref\s*=\s*["']?(?:https?:)?\/\/|@import\s+(?:url\()?\s*["']?(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|\bfrom\s+["']https?:\/\//i.test(html);

/** The rows of a CSV file. Commas, semicolons or tabs are told apart by the first line. */
export function rowsOf(text: string): string[][] {
  const first = text.replace(/"(?:[^"]|"")*"/g, '').split(/\r?\n/, 1)[0]!;
  const split = ['\t', ';', ','].map((mark) => ({ mark, count: first.split(mark).length })).sort((a, b) => b.count - a.count)[0]!;
  const mark = split.count > 1 ? split.mark : ',';
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  const end = () => { rows.at(-1)!.push(field); field = ''; };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"' && !field) quoted = true;
    else if (c === mark) end();
    else if (c === '\n') { end(); rows.push([]); }
    else if (c !== '\r') field += c;
  }
  if (field || rows.at(-1)!.length) end();
  return rows.filter((row) => row.some((cell) => cell.trim()));
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const svgAddress = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(/\bxmlns\s*=/.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
const NUMBER = /^[-+]?[$€£₹]?\s?\d[\d.,\s]*%?$/;

/** What stands in the document, as HTML without anything that runs. */
export function bodyOf(name: string, text: string): string {
  switch (lookOf(name)) {
    case 'words': {
      // The buttons belong to the chat, and not to the document.
      const page = new DOMParser().parseFromString(toHtml(text), 'text/html');
      for (const one of page.querySelectorAll('.code > .head, [data-copy]')) one.remove();
      for (const one of page.querySelectorAll('[tabindex]')) one.removeAttribute('tabindex');
      return page.body.innerHTML;
    }
    case 'table': {
      const [head = [], ...rows] = rowsOf(text);
      const right = head.map((_, i) => rows.length > 0 && rows.every((row) => !row[i]?.trim() || NUMBER.test(row[i].trim())) && rows.some((row) => row[i]?.trim()));
      const cells = (row: string[], tag: string) => `<tr>${head.map((_, i) => `<${tag}${right[i] ? ' align="right"' : ''}>${escape(row[i] ?? '')}</${tag}>`).join('')}</tr>`;
      return `<table><thead>${cells(head, 'th')}</thead><tbody>${rows.map((row) => cells(row, 'td')).join('')}</tbody></table>`;
    }
    case 'picture': return `<img alt="${escape(plainName(name))}" src="${escape(svgAddress(text))}">`;
    default: return `<pre>${escape(text)}</pre>`;
  }
}

const PAPER = `@page{size:A4;margin:18mm}body{max-width:760px;margin:0 auto;padding:32px 24px;color:#1a1c1a;background:#fff;font:16px/1.6 'Segoe UI',system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.4em 0 .5em;break-after:avoid}h1{font-size:1.8em}h2{font-size:1.4em}h3{font-size:1.15em}body>:first-child{margin-top:0}
table{border-collapse:collapse;width:100%;margin:0 0 1em}th,td{border:1px solid #c9ccc8;padding:6px 10px;text-align:left;vertical-align:top}[align=right]{text-align:right}[align=center]{text-align:center}th{background:#f2f3f1}tr{break-inside:avoid}
pre{padding:12px 14px;border:1px solid #dcdedb;background:#f7f7f6;white-space:pre-wrap}code{font:.9em Consolas,monospace}blockquote{margin:0 0 1em;padding-left:14px;border-left:3px solid #c9ccc8;color:#585c58}img{max-width:100%}
@media print{body{max-width:none;padding:0}}`;

/** One whole page that opens in every browser, also for printing. */
export function pageOf(name: string, text: string): string {
  if (lookOf(name) !== 'page') return `<!doctype html>\n<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(plainName(name))}</title><style>${PAPER}</style></head><body>${bodyOf(name, text)}</body></html>\n`;
  // Without this, a browser reads the letters of most languages wrong.
  if (/<meta\b[^>]*charset/i.test(text)) return text;
  const meta = '<meta charset="utf-8">';
  if (/<head\b[^>]*>/i.test(text)) return text.replace(/<head\b[^>]*>/i, (head) => head + meta);
  const [start = ''] = /^\s*(?:<!doctype[^>]*>)?\s*(?:<html\b[^>]*>)?/i.exec(text) ?? [];
  return start + meta + text.slice(start.length);
}

/** A name for a page or drawing that the model only wrote into its answer. */
export function nameFor(text: string, ending: 'html' | 'svg'): string {
  const title = (/<title[^>]*>([^<]{1,80})</i.exec(text) ?? /<h1[^>]*>([^<]{1,80})</i.exec(text))?.[1]?.replace(/&\w+;/g, ' ').replace(/[<>:"/\\|?*\s]+/g, ' ').trim();
  return `${title || (ending === 'svg' ? 'drawing' : 'page')}.${ending}`;
}

/** The last whole page or drawing that stands in an answer. Small models write it there instead of making a file. */
export function wholeIn(answer: string): { text: string; ending: 'html' | 'svg' } | null {
  for (const [, , language = '', text = ''] of [...answer.matchAll(/^(`{3,})([\w-]*)[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm)].toReversed()) {
    const ending = viewable(text, language.toLowerCase());
    if (ending) return { text, ending };
  }
  return null;
}
