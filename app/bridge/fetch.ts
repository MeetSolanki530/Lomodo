import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface FileOrder {
  url: URL;
  target: string;
  bytes: number;
  sha256: string;
  /** Named in error messages. */
  site: string;
  connections: number;
  signal: AbortSignal;
  /** New bytes on disk. Negative when a broken piece is fetched again. */
  progress: (bytes: number, resumed?: boolean) => void;
  checking: () => void;
}

export async function sha256Of(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(chunk);
  return hash.digest('hex');
}

/** Downloads a file in several pieces at once, checks it, and only then gives it its real name. */
export async function fetchFile({ url, target, bytes, sha256, site, connections, signal, progress, checking }: FileOrder) {
  const count = bytes > 32_000_000 ? connections : 1;
  const step = Math.ceil(bytes / count);
  const parts = Array.from({ length: count }, (_, i) => ({ path: `${target}.part${i}`, from: i * step, to: Math.min(bytes, (i + 1) * step) - 1 }));
  // One failed piece stops the others. Pieces stay on disk, so a new try resumes.
  const group = new AbortController();
  const both = AbortSignal.any([signal, group.signal]);
  try {
    await Promise.all(parts.map((part) => fetchPiece(url, part, site, both, progress)));
  } catch (error) {
    group.abort();
    throw error;
  }
  checking();
  const joined = `${target}.joining`;
  const hash = createHash('sha256');
  rmSync(joined, { force: true });
  for (const part of parts) {
    await pipeline(createReadStream(part.path), async function* (chunks) { for await (const c of chunks) { hash.update(c); yield c; } },
      createWriteStream(joined, { flags: 'a' }), { signal });
  }
  parts.forEach((part) => rmSync(part.path));
  if (hash.digest('hex') !== sha256) {
    rmSync(joined);
    throw new Error('The file arrived damaged and was deleted. Download it again.');
  }
  renameSync(joined, target);
}

async function fetchPiece(url: URL, part: { path: string; from: number; to: number }, site: string, signal: AbortSignal, progress: FileOrder['progress']) {
  const want = part.to - part.from + 1;
  let have = existsSync(part.path) ? statSync(part.path).size : 0;
  if (have > want) { rmSync(part.path); have = 0; }
  if (have) progress(have, true);
  for (let failures = 0; have < want; ) {
    const before = have;
    // A connection that goes silent is opened again.
    const quiet = new AbortController();
    let timer = setTimeout(() => quiet.abort(), 30_000);
    try {
      const response = await fetch(url, { signal: AbortSignal.any([signal, quiet.signal]), headers: { Range: `bytes=${part.from + have}-${part.to}` } });
      if (response.status === 401 || response.status === 403) throw Object.assign(new Error(`${site} needs an account with access to this file.`), { final: true });
      if (response.status === 404) throw Object.assign(new Error(`${site} no longer has this file.`), { final: true });
      if (response.status !== 206 || !response.body) throw new Error(`${site} answered with status ${response.status}.`);
      await pipeline(Readable.fromWeb(response.body as never), async function* (chunks) {
        for await (const chunk of chunks) {
          clearTimeout(timer);
          timer = setTimeout(() => quiet.abort(), 30_000);
          have += chunk.length;
          progress(chunk.length);
          yield chunk;
        }
      }, createWriteStream(part.path, { flags: 'a' }), { signal: AbortSignal.any([signal, quiet.signal]) });
    } catch (error) {
      if (signal.aborted || (error as { final?: boolean }).final) throw error;
      const disk = existsSync(part.path) ? statSync(part.path).size : 0;
      progress(disk - have);
      have = disk;
      failures = have > before ? 1 : failures + 1;
      if (failures > 5) throw error instanceof TypeError || quiet.signal.aborted ? new Error(`Cannot reach ${site}. Check your internet connection.`) : error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * failures));
    } finally {
      clearTimeout(timer);
    }
  }
}
