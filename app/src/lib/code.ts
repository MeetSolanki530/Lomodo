import hljs from 'highlight.js/lib/common';
import { strings } from './strings.ts';

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** While an answer arrives, the same blocks are drawn again with every word. */
const known = new Map<string, string>();

/** Code as HTML with colours. */
export function colour(code: string, language: string): string {
  const key = `${language}\n${code}`;
  let html = known.get(key);
  if (html === undefined) {
    // The library escapes the code itself.
    html = hljs.getLanguage(language) ? hljs.highlight(code, { language, ignoreIllegals: true }).value : escape(code);
    if (known.size > 200) known.clear();
    known.set(key, html);
  }
  return html;
}

/** A page or drawing that can be looked at, and not only a few lines of one. */
export function viewable(code: string, language: string): 'html' | 'svg' | '' {
  if (/^\s*<svg\b[\s\S]*<\/svg>\s*$/i.test(code)) return 'svg';
  return /^html?$/.test(language) && /<(?:!doctype|html|body|style|script)\b/i.test(code) ? 'html' : '';
}

/** A block of code with the name of its language, colours, and a button that copies it. */
export function drawCode(code: string, info = ''): string {
  const language = (/^[\w+#.-]+/.exec(info.trim())?.[0] ?? '').toLowerCase();
  const name = hljs.getLanguage(language)?.name?.split(',')[0] ?? language;
  return `<div class="code"><div class="head"><span>${escape(name)}</span>${viewable(code, language) ? `<button type="button" class="plain" data-view="${viewable(code, language)}">${strings.artifacts.viewCode}</button>` : ''}<button type="button" class="plain" data-copy>${strings.chat.copyCode}</button></div><pre tabindex="0"><code>${colour(code, language)}</code></pre></div>`;
}

/** Copies the block whose button was pressed. */
export async function copyCode(event: MouseEvent) {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-copy]');
  const code = button?.closest('.code')?.querySelector('code');
  if (!button || !code) return;
  await navigator.clipboard.writeText(code.textContent ?? '');
  button.textContent = strings.chat.copied;
  setTimeout(() => (button.textContent = strings.chat.copyCode), 1500);
}
