/** Swaps one passage of a file, for the tool edit_file. Nothing is changed unless it is clear which passage is meant. */
export type Edited = { text: string } | { problem: string };

const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** All places of a passage. Small models copy the words right, but not always the spaces and line ends. */
function places(text: string, old: string): [start: number, end: number][] {
  const exact: [number, number][] = [];
  for (let at = text.indexOf(old); at >= 0; at = text.indexOf(old, at + old.length)) exact.push([at, at + old.length]);
  if (exact.length) return exact;
  const words = old.trim().split(/\s+/);
  if (!words[0]) return [];
  return [...text.matchAll(new RegExp(words.map(literally).join('\\s+'), 'g'))].map((m) => [m.index, m.index + m[0].length]);
}

/** Pieces of the call itself, when a small model wrote it wrong. They must never become a document. */
const PIECES = /<\/?tool_call>|<\/?(?:function|parameter)\b|^\s*(?:name|old|new|text)\s*=\s*["']/i;
/** Why this cannot be the text of a file, or ''. What already stood there before is fine. */
export function brokenPart(now: string, before = ''): string {
  return PIECES.test(now) && !PIECES.test(before) ? 'It holds pieces of a tool call and not only the text. Call the tool once more, with nothing but the words of the file.' : '';
}

/** Puts something at the end. In a page that is before its last mark, and in a document it begins a paragraph, or it would run on in the last line. */
function added(text: string, more: string, name: string): Edited {
  if (!more.trim()) return { problem: 'There is nothing to add. Say in new what comes at the end.' };
  // Some models send the whole file again, with the addition.
  if (text.trim() && more.trim().startsWith(text.trim())) return more.trim() === text.trim() ? { problem: 'The old and the new passage are the same.' } : { text: `${more.trim()}\n` };
  const end = /\s*<\/(?:body|html|svg)>\s*(?:<\/html>\s*)?$/i.exec(text);
  let body = (end ? text.slice(0, end.index) : text).trimEnd();
  // Others repeat the last line before what they add. It must not stand there twice.
  const last = body.slice(body.lastIndexOf('\n') + 1).trim();
  if (last.length > 3 && more.trim().startsWith(last)) body = body.slice(0, body.length - last.length).trimEnd();
  return { text: `${body}${body ? (/\.(md|markdown)$/i.test(name) ? '\n\n' : '\n') : ''}${more.replace(/^\n+|\s+$/g, '')}${end ? end[0] : '\n'}` };
}

/** Without an old passage, the new one comes at the end. */
export function edited(text: string, old: string, now: string, all = false, name = ''): Edited {
  const broken = brokenPart(now, text);
  if (broken) return { problem: broken };
  // Some write the end of a line as two letters.
  if (now.includes('\\n') && !now.includes('\n') && !text.includes('\\n')) now = now.replaceAll('\\n', '\n');
  if (!old.trim()) return added(text, now, name);
  if (old === now) return { problem: 'The old and the new passage are the same.' };
  const found = places(text, old);
  if (!found.length) return { problem: 'This passage is not in the file. Copy it exactly as it stands there, or send the whole file with create_file.' };
  if (found.length > 1 && !all) return { problem: `This passage stands ${found.length} times in the file. Give a longer one that stands there only once, or set all to true to change every one.` };
  // A whole document for a few words is a mistake, and no change.
  const gone = found.reduce((n, [start, end]) => n + end - start, 0);
  if (text.length > 300 && gone > text.length * 0.6 && now.length * found.length < gone * 0.2) return { problem: 'This would take away nearly the whole file. Give only the passage that changes, or send the whole new file with create_file.' };
  return { text: found.toReversed().reduce((whole, [start, end]) => whole.slice(0, start) + now + whole.slice(end), text) };
}
