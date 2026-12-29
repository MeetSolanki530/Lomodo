import { closeSync, openSync, readSync } from 'node:fs';

type Value = string | number | boolean | null | string[] | number[];
const SIZES: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

/** Reads the facts at the start of a GGUF file. Long lists (the vocabulary) are skipped, short ones have a value for each layer. */
export function parseGguf(data: Buffer): Record<string, Value> {
  if (data.toString('latin1', 0, 4) !== 'GGUF') throw new Error('This is not a GGUF file.');
  const facts: Record<string, Value> = {};
  let at = 24;
  const size = () => { const n = Number(data.readBigUInt64LE(at)); at += 8; return n; };
  const text = () => {
    const length = size();
    if (at + length > data.length) throw new RangeError('end');
    at += length;
    return data.toString('utf8', at - length, at);
  };
  const scalar = (type: number): Value => {
    if (type === 8) return text();
    const width = SIZES[type];
    if (!width) throw new Error(`Unknown GGUF value type ${type}.`);
    const from = at;
    at += width;
    switch (type) {
      case 0: return data.readUInt8(from);
      case 1: return data.readInt8(from);
      case 2: return data.readUInt16LE(from);
      case 3: return data.readInt16LE(from);
      case 4: return data.readUInt32LE(from);
      case 5: return data.readInt32LE(from);
      case 6: return data.readFloatLE(from);
      case 7: return data.readUInt8(from) !== 0;
      case 12: return data.readDoubleLE(from);
      default: return Number(type === 10 ? data.readBigUInt64LE(from) : data.readBigInt64LE(from));
    }
  };
  try {
    for (let left = Number(data.readBigUInt64LE(16)); left > 0; left--) {
      const name = text();
      const type = data.readUInt32LE(at);
      at += 4;
      if (type !== 9) { facts[name] = scalar(type); continue; }
      const item = data.readUInt32LE(at);
      at += 4;
      const count = size();
      if (item === 8 && count <= 64) facts[name] = Array.from({ length: count }, text);
      else if (item === 8) for (let i = 0; i < count; i++) { const n = size(); at += n; }
      else if (SIZES[item] && count <= 512) {
        if (at + SIZES[item] * count > data.length) throw new RangeError('end');
        facts[name] = Array.from({ length: count }, () => Number(scalar(item)));
      } else if (SIZES[item]) at += SIZES[item] * count;
      else throw new Error('Nested lists are not supported.');
    }
  } catch (error) {
    // The part that was read may end before the facts do. Keep what was found.
    if (!(error instanceof RangeError)) throw error;
  }
  return facts;
}

/** Reads the facts of a file on a website, without downloading the rest. */
export async function readRemoteGguf(url: URL, kilobytes = 256): Promise<Record<string, Value>> {
  const response = await fetch(url, { headers: { Range: `bytes=0-${kilobytes * 1024 - 1}` }, signal: AbortSignal.timeout(15_000) });
  if (response.status !== 206) {
    void response.body?.cancel();
    throw new Error(`The site answered with status ${response.status}.`);
  }
  return parseGguf(Buffer.from(await response.arrayBuffer()));
}

export function readGguf(file: string, limit = 32 * 1024 * 1024) {
  const handle = openSync(file, 'r');
  try {
    const data = Buffer.alloc(limit);
    return parseGguf(data.subarray(0, readSync(handle, data, 0, limit, 0)));
  } finally {
    closeSync(handle);
  }
}
