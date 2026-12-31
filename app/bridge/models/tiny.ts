import { closeSync, existsSync, openSync, readSync } from 'node:fs';
import { basename, join } from 'node:path';

/** Small models of Telegram that only write down speech, in 75 languages. They run on the processor, in the helper of the app (core/cli/src/hear.rs). */
export const TINY_PAGE = 'TelegramMessenger/TinyASR';
const PACK = /^[a-z]{2,3}(?:-[a-z]{2,3})*\.tzf\.gz$/;
export const isPack = (path: string) => PACK.test(basename(path));
export const languagesOf = (path: string) => basename(path).replace(/\.tzf\.gz$/, '').split('-');
const names = new Intl.DisplayNames(['en'], { type: 'language' });
export const languageName = (code: string) => { try { return names.of(code) ?? code; } catch { return code; } };
/** English, Spanish, Italian, Portuguese */
export const packName = (path: string) => languagesOf(path).map(languageName).join(', ');

/** Packed with gzip, as the page has them. */
export function isPackFile(file: string): boolean {
  if (!isPack(file)) return false;
  const handle = openSync(file, 'r');
  try { const data = Buffer.alloc(2); return readSync(handle, data, 0, 2, 0) === 2 && data.readUInt16BE() === 0x1f8b; } finally { closeSync(handle); }
}

/** What all packs need: they find the speech, its language and its paragraphs. The installer brings them. While developing, scripts/tiny.mjs gets them. */
export const COMMON = ['silero_vad.onnx.gz', 'tinylid.bin.gz', 'tinypar.tpar.gz'];
export const commonFolder = () => process.env.APP_TINY ?? [join(import.meta.dirname, 'packs/tiny'), join(import.meta.dirname, '../../../step0/downloads/tiny')].find((folder) => COMMON.every((name) => existsSync(join(folder, name)))) ?? '';
