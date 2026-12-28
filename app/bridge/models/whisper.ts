import { closeSync, openSync, readSync } from 'node:fs';
import { basename } from 'node:path';

/** Speech models of OpenAI in the format of whisper.cpp, which its makers publish on this page. Only these are offered. */
export const WHISPER_PAGE = 'ggerganov/whisper.cpp';
/** The name OpenAI's own API has for this kind of model. Many apps send it. */
export const WHISPER_NAME = 'whisper-1';
/** The compressed ones, which hear as well and need less than half the memory. Later versions replaced the first two large ones. */
const OFFERED = /^ggml-(?:(?:tiny|base|small|medium)(?:\.en)?|large-v3(?:-turbo)?)-q\d_\d\.bin$/;
export const isOffered = (path: string) => OFFERED.test(path);

/** tiny-q8_0, from ggml-tiny-q8_0.bin. */
export const versionOf = (path: string) => basename(path).replace(/^ggml-/, '').replace(/\.bin$/i, '');
const PACKED = /-(q\d_\d)$/i;
export const quantOfWhisper = (path: string) => PACKED.exec(versionOf(path))?.[1]?.toUpperCase() ?? 'F16';
/** Whisper large v3 turbo. */
export const whisperName = (path: string) => `Whisper ${versionOf(path).replace(PACKED, '').replace(/^whisper[-_. ]*/i, '').replaceAll('-', ' ').replace(/\.en\b/, ' (English only)')}`;

/** Whether a file is a model that whisper.cpp can run. Files of other programs have the same ending, and some even the same first letters. */
export function isWhisper(data: Buffer): boolean {
  if (data.length < 48 || data.toString('latin1', 0, 4) !== 'lmgg') return false;
  const [words, sound, width, , layers, , , , , tones] = Array.from({ length: 11 }, (_, i) => data.readInt32LE(4 + 4 * i));
  return words! >= 51_864 && words! <= 51_900 && sound === 1500 && [384, 512, 768, 1024, 1280].includes(width!) && layers! >= 4 && layers! <= 32 && (tones === 80 || tones === 128);
}

export function isWhisperFile(file: string): boolean {
  const handle = openSync(file, 'r');
  try {
    const data = Buffer.alloc(48);
    return isWhisper(data.subarray(0, readSync(handle, data, 0, 48, 0)));
  } finally {
    closeSync(handle);
  }
}
