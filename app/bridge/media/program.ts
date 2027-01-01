import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fetchFile, sha256Of } from '../models/fetch.ts';
import { sizeOf } from '../engine/facts.ts';
import { CUDA_PICTURES, PICTURES } from '../packs.ts';
export { CUDA_PICTURES, PICTURES };
import { type Card, QUIET_VULKAN } from './place.ts';

const run = promisify(execFile);
/** A card inside the processor takes its memory from the RAM, and wins nothing here. */
const INSIDE = 1.6 * 1024 ** 3;

/** The program that makes images. It is unpacked, or downloaded, when somebody uses it for the first time. */
export class PictureProgram {
  #coming: Promise<void> | null = null;
  #names: string[] | null = null;

  constructor(readonly folder: string, /** Where the installer has put it, still packed. */ readonly packed = process.env.PICTURES_PACKED ?? join(import.meta.dirname, 'packs'), readonly file: { release: string; name: string; bytes: number; sha256: string; url: string; inside?: boolean } = PICTURES, /** Takes the place of the program in tests. */ readonly command = process.env.PICTURES_COMMAND ?? '') {}

  get #root() { return join(this.folder, `pictures-${this.file.release}`); }
  get build() { return /-(\d+)-/.exec(this.file.release)?.[1] ?? this.file.release; }
  /** On this PC: unpacked, or as it came with the installer. */
  get bytes() { return sizeOf(this.#root) || (existsSync(join(this.packed, this.file.name)) ? this.file.bytes : 0); }
  /** It can be used without the internet. */
  get here() { return this.ready || existsSync(join(this.packed, this.file.name)); }
  get ready() { return this.command !== '' || existsSync(join(this.#root, 'sd-server.exe')); }
  server(): string[] { return this.command ? JSON.parse(this.command) as string[] : [join(this.#root, 'sd-server.exe')]; }

  /** Puts it in place. Only the exact file that its makers released is unpacked. */
  prepare(signal: AbortSignal, tell: (done: number, total: number) => void): Promise<void> {
    if (this.ready) return Promise.resolve();
    return (this.#coming ??= (async () => {
      const { name, bytes, sha256, url } = this.file;
      const here = this.packed ? join(this.packed, name) : '';
      const isHere = here !== '' && existsSync(here) && statSync(here).size === bytes;
      const zip = isHere ? here : join(this.folder, name);
      mkdirSync(this.folder, { recursive: true });
      let done = 0;
      if (!isHere && !existsSync(zip)) await fetchFile({ url: new URL(url), target: zip, bytes, sha256, site: 'GitHub', connections: 4, signal, progress: (more) => tell(done += more, bytes), checking: () => {} });
      if (await sha256Of(zip) !== sha256) { if (!isHere) rmSync(zip, { force: true }); throw new Error('The engine for images was changed or damaged, so it isn’t used. Try again.'); }
      const fresh = `${this.#root}.new`;
      rmSync(fresh, { recursive: true, force: true });
      mkdirSync(fresh, { recursive: true });
      await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', fresh, ...(this.file.inside ? ['--strip-components', '1'] : [])], { windowsHide: true });
      if (!existsSync(join(fresh, 'sd-server.exe'))) throw new Error('The engine for images is not complete. A protection program may have removed a part of it.');
      rmSync(this.#root, { recursive: true, force: true });
      renameSync(fresh, this.#root);
      if (!isHere) rmSync(zip, { force: true });
    })().finally(() => { this.#coming = null; }));
  }

  /** The cards that it can use, with their memory. What NVIDIA tells is exact. For others Windows knows the size, and a part of it is taken as free. */
  async cards(nvidia: () => Promise<{ name: string; total: number; used: number } | null>): Promise<Card[]> {
    const card = await nvidia();
    if (this.command) return card ? [{ id: 'Vulkan0', name: card.name, kind: 'gpu', free: card.total - card.used, total: card.total }] : [];
    this.#names ??= await run(join(this.#root, 'sd-cli.exe'), ['--list-devices'], { windowsHide: true, timeout: 20_000, env: { ...process.env, ...QUIET_VULKAN } }).then(({ stdout }) => devicesIn(stdout), () => null);
    const sizes = this.#names?.some((line) => !/nvidia/i.test(line)) ? await sizesOfWindows() : [];
    // A protection program may have removed the part that knows the names. Then the card of NVIDIA is tried, and the processor is still there.
    return cardsFrom(this.#names ?? (card ? [`Vulkan0\tNVIDIA ${card.name}`] : []), card, sizes);
  }
}

/** Lines such as 'Vulkan0<TAB>AMD Radeon(TM) Graphics'. */
export const devicesIn = (text: string) => text.split(/\r?\n/).filter((line) => /^Vulkan\d+\t\S/.test(line));
export function cardsFrom(lines: string[], nvidia: { name: string; total: number; used: number } | null, sizes: { name: string; bytes: number }[]): Card[] {
  return lines.flatMap((line): Card[] => {
    const [id = '', name = ''] = line.split('\t');
    if (/nvidia/i.test(name)) return nvidia ? [{ id, name: name.trim(), kind: 'gpu', free: Math.max(0, nvidia.total - nvidia.used), total: nvidia.total }] : [];
    const total = sizes.find((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase())?.bytes ?? 0;
    return total ? [{ id, name: name.trim(), kind: total < INSIDE ? 'igpu' : 'gpu', free: Math.round(total * 0.8), total }] : [];
  });
}
/** What the drivers told Windows. The older number of 32 bits ends at 4 GB. */
async function sizesOfWindows(): Promise<{ name: string; bytes: number }[]> {
  const ask = "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | Where-Object { $_.'HardwareInformation.qwMemorySize' } | ForEach-Object { \"$($_.DriverDesc)`t$($_.'HardwareInformation.qwMemorySize')\" }";
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ask], { windowsHide: true, timeout: 20_000 }).catch(() => ({ stdout: '' }));
  return stdout.split(/\r?\n/).flatMap((line) => { const [name = '', bytes] = line.split('\t'); return Number(bytes) ? [{ name, bytes: Number(bytes) }] : []; });
}
