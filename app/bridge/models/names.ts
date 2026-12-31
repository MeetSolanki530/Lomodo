import type { PastDownload } from '../../src/lib/backend/types.ts';
/** The short names that other apps use for models. Kept, so that a name never changes by itself. */
export interface NameBook { names(): Record<string, string>; setName(id: string, name: string): void; removeName(id: string): void; /** Writes down a download that has ended. */ addDownload?(past: Omit<PastDownload, 'id'>): void }

export const memoryBook = (): NameBook => {
  const all = new Map<string, string>();
  return { names: () => Object.fromEntries(all), setName: (id, name) => void all.set(id, name), removeName: (id) => void all.delete(id) };
};

/** Lower case, with single hyphens: easy to type in any app. */
export const tidy = (text: string) => text.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40).replace(/[-.]+$/, '');

const NOISE = /^(gguf|it|instruct|chat|hf|ud|i1|imatrix|qat|\d{4}|\d{6,8})$/;
const SIZE = /^[ae]?\d+(\.\d+)?[bm]$/;

/** LFM3-Omni-2B-Q8_0.gguf becomes lfm3-omni. The size and compression are only added when the name is taken. */
export function shortName(id: string, quant: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const file = id.split('/').at(-1)!.replace(/\.(gguf|bin)$/i, '');
  const plain = quant && file.toUpperCase().endsWith(quant) ? file.slice(0, -quant.length) : file;
  const words = tidy(plain.replace(/(\d)_(\d)/g, '$1.$2')).split('-').filter((w) => !NOISE.test(w));
  const short = words.filter((w) => !SIZE.test(w)).join('-');
  const long = words.join('-') || 'model';
  const best = /[a-z]/.test(short) ? short : long;
  for (const name of [best, long, tidy(`${long}-${quant}`)]) if (!used.has(name)) return name;
  let number = 2;
  while (used.has(`${best}-${number}`)) number++;
  return `${best}-${number}`;
}
