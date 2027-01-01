import { closeSync, openSync, readSync } from 'node:fs';
import { runs } from '../models/supported.ts';

/** The names of the parts of a model file, from its start. GGUF and safetensors, on the disk or on Hugging Face. */
type Read = (from: number, to: number) => Promise<Buffer>;
/** The list of a real model has less than 1 MB. More is a file that is broken or wants to fill the memory. */
const MOST = 24 * 1024 ** 2;
const WIDTH: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
class Short extends Error {}

function ggufNames(data: Buffer): string[] {
  let at = 8;
  const need = (bytes: number) => { if (at + bytes > data.length) throw new Short(); };
  const big = () => { need(8); const n = Number(data.readBigUInt64LE(at)); at += 8; return n; };
  const small = () => { need(4); const n = data.readUInt32LE(at); at += 4; return n; };
  const text = () => { const length = big(); need(length); at += length; return data.toString('utf8', at - length, at); };
  const skip = (type: number): void => {
    if (type === 8) { const length = big(); need(length); at += length; return; }
    if (type !== 9) { const width = WIDTH[type]; if (!width) throw new Error('This GGUF file can’t be read.'); need(width); at += width; return; }
    const [item, count] = [small(), big()];
    if (WIDTH[item]) { need(WIDTH[item] * count); at += WIDTH[item] * count; } else for (let i = 0; i < count; i++) skip(item);
  };
  const [tensors, facts] = [big(), big()];
  for (let i = 0; i < facts; i++) { text(); skip(small()); }
  return Array.from({ length: Math.min(tensors, 100_000) }, () => { const name = text(); const sides = small(); need(8 * sides + 12); at += 8 * sides + 12; return name; });
}

export async function partNames(read: Read): Promise<string[]> {
  const start = await read(0, 16);
  if (start.toString('latin1', 0, 4) === 'GGUF') {
    for (let size = 1024 ** 2; ; size *= 4) {
      const data = await read(0, Math.min(size, MOST));
      // A model for chats says so at the very start. Its long list of words need not be read.
      const kind = /general\.architecture\x08\0\0\0.{8}([\w-]+)/s.exec(data.toString('latin1', 0, 4096))?.[1];
      if (kind && runs(kind)) return [];
      try { return ggufNames(data); } catch (error) { if (!(error instanceof Short) || size >= MOST || data.length < Math.min(size, MOST)) throw error instanceof Short ? new Error('This GGUF file can’t be read.') : error; }
    }
  }
  const length = start.length >= 9 ? Number(start.readBigUInt64LE(0)) : 0;
  if (length < 2 || length > MOST || start[8] !== 0x7b) throw new Error('This isn’t a model file that can be read.');
  return Object.keys(JSON.parse((await read(8, 8 + length)).toString('utf8')) as object).filter((name) => name !== '__metadata__');
}

export const onDisk = (file: string): Read => async (from, to) => {
  const handle = openSync(file, 'r');
  try { const data = Buffer.alloc(to - from); return data.subarray(0, readSync(handle, data, 0, to - from, from)); } finally { closeSync(handle); }
};
export const onSite = (url: URL): Read => async (from, to) => {
  const answer = await fetch(url, { headers: { Range: `bytes=${from}-${to - 1}` }, signal: AbortSignal.timeout(30_000) });
  // Without 206 the whole file would come.
  if (answer.status !== 206) { await answer.body?.cancel(); throw new Error(`Hugging Face isn’t working right now (error ${answer.status}). Try again later.`); }
  return Buffer.from(await answer.arrayBuffer());
};
