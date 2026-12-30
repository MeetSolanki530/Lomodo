import { size as shownSize, tokensIn } from './format.ts';
import { strings } from './strings.ts';
import { readZip } from './zip.ts';

/** Text of the files that a person adds to a chat or a project. It is read in the page, and the file stays where it is. */
export interface TextFile { name: string; text: string; bytes: number; tokens: number }

const text = strings.files;
const PLAIN = 'txt md markdown csv tsv json jsonl yaml yml xml html htm css js mjs cjs ts tsx jsx svelte vue py rb php java kt c h cpp hpp cs go rs swift lua r sql sh ps1 bat ini toml cfg conf env log tex rtfd srt vtt diff patch'.split(' ');
export const kinds = [...PLAIN, 'pdf', 'docx'];
/** For the window that chooses files. */
export const accept = kinds.map((k) => `.${k}`).join(',');
export const kindOf = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
export const isTextFile = ({ name, type }: Pick<File, 'name' | 'type'>) => kinds.includes(kindOf(name)) || (type.startsWith('text/') && !/\.(rtf)$/i.test(name));
/** At once, and for one. A plain text of this size is far more than any model here reads. */
export const LIMITS = { files: 10, plain: 5_000_000, packed: 50_000_000 };

/** The text of a file, or an error that says what is wrong with it. */
export async function readText(file: File): Promise<TextFile> {
  const kind = kindOf(file.name);
  const packed = kind === 'pdf' || kind === 'docx';
  if (!isTextFile(file)) throw new Error(text.unknown(file.name));
  if (!file.size) throw new Error(text.empty(file.name));
  const most = packed ? LIMITS.packed : LIMITS.plain;
  if (file.size > most) throw new Error(text.large(file.name, shownSize(most)));
  const data = new Uint8Array(await file.arrayBuffer());
  let found: string;
  try { found = kind === 'pdf' ? await fromPdf(data) : kind === 'docx' ? await fromWord(data) : plain(data); } catch (error) {
    // Word packs a file with a password in another way, which begins with these bytes.
    const locked = (error as Error).name === 'PasswordException' || (kind === 'docx' && data[0] === 0xd0 && data[1] === 0xcf);
    throw new Error(locked ? text.locked(file.name) : text.unreadable(file.name));
  }
  // Without control characters, which mean nothing to a model.
  // eslint-disable-next-line no-control-regex
  found = found.replace(/\u001b\[[\d;]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (!found) throw new Error(kind === 'pdf' ? text.scanned(file.name) : text.empty(file.name));
  return { name: file.name, text: found, bytes: file.size, tokens: tokensIn(found) };
}

function plain(data: Uint8Array<ArrayBuffer>): string {
  // Windows programs also save as UTF-16, and older ones in the letters of the country.
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data);
  if (data.subarray(0, 8192).includes(0)) throw new Error('no text');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return new TextDecoder('windows-1252').decode(data); }
}

/** Paragraphs and tables of a Word file. */
async function fromWord(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const [main] = await readZip(data, { files: 5000, bytes: 60_000_000 }, (path) => path === 'word/document.xml');
  if (!main) throw new Error('no Word file');
  const page = new DOMParser().parseFromString(new TextDecoder().decode(main.data), 'application/xml');
  if (page.querySelector('parsererror')) throw new Error('broken');
  const said = (node: Element): string => [...node.children].map((child): string => {
    switch (child.localName) {
      case 't': return child.textContent ?? '';
      case 'tab': return '\t';
      case 'br': case 'cr': return '\n';
      case 'p': return `${said(child)}\n`;
      case 'tr': return `${[...child.children].filter((c) => c.localName === 'tc').map((c) => said(c).trim().replace(/\n+/g, ' ')).join(' | ')}\n`;
      // Words that were deleted, and drawings that are written a second time for older versions.
      case 'del': case 'Fallback': case 'instrText': return '';
      default: return said(child);
    }
  }).join('');
  return said(page.documentElement);
}

/** The library is only loaded when somebody adds a PDF. */
async function fromPdf(data: Uint8Array<ArrayBuffer>): Promise<string> {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  GlobalWorkerOptions.workerSrc = worker;
  const task = getDocument({ data, disableFontFace: true, useSystemFonts: false });
  try {
    const file = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= Math.min(file.numPages, 2000); n++) {
      const page = await file.getPage(n);
      const { items } = await page.getTextContent();
      pages.push(items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('').trim());
      page.cleanup();
    }
    return pages.filter(Boolean).join('\n\n');
  } finally { void task.destroy(); }
}

/** What fits: the files of one message or project may fill half of the context. */
export const roomFor = (context: number) => Math.floor(context / 2);
