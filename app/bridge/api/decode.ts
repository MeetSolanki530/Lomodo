import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ApiError } from './errors.ts';

export const RATE = 16_000;
/** "lomodo --decode" (core/cli/src/sound.rs) next to the service, or the one that was built last. */
const program = () => process.env.APP_DECODER ?? [join(import.meta.dirname, 'cli/lomodo.exe'), join(import.meta.dirname, '../../../core/target/debug/cli.exe'), join(import.meta.dirname, '../../../core/target/release/cli.exe')].find(existsSync) ?? '';

/** Samples of a sound that Windows can play: 16 kHz, one channel, 16 bits. Null when it cannot. */
export function decode(sound: Buffer, type: string, most: number): Promise<Buffer | null> {
  const file = program();
  if (!file) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['--decode', type, String(most)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 120_000 });
    const parts: Buffer[] = [];
    child.stdout.on('data', (part) => parts.push(part));
    child.once('error', () => resolve(null));
    child.once('close', (code) => {
      if (code === 3) reject(tooLarge(most));
      else resolve(code === 0 && parts.length ? Buffer.concat(parts) : null);
    });
    // It may end before it has read everything.
    child.stdin.on('error', () => {});
    child.stdin.end(sound);
  });
}

export const tooLarge = (most: number) => new ApiError(400, 'audio_too_large', `The sound in this request is larger than ${Math.round(most / 1024 ** 2)} MB after unpacking. Send fewer or shorter recordings.`, 'input');
