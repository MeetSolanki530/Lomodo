import { execFile } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { EngineSetup } from '../../src/lib/backend/types.ts';
import { type Build, buildFor, builds } from './builds.ts';
import { fetchFile, sha256Of } from '../models/fetch.ts';

const run = promisify(execFile);

const hasSize = (file: string, bytes: number) => existsSync(file) && statSync(file).size === bytes;
const missingIn = (root: string, build: Build) => build.files.filter((f) => !existsSync(join(root, f.folder)));

/**
 * Removes the engines of earlier versions, which nothing uses after an update, and gives their names.
 * Only folders that the app made itself: older releases of llama.cpp, and engines for images that are not in 'pictures'.
 * Another build of the same release stays: the PC may change between CUDA and the processor.
 */
export function removeOld(folder: string, current: string, pictures: string[]): string[] {
  const release = (name: string) => Number(/^b(\d+)-(?:cuda[\d.]+|cpu)(?:\.new|\.old)?$/.exec(name)?.[1] ?? NaN);
  const isOld = (name: string) => release(name) < release(current) || (/^pictures-master-\d+-[\w-]+(?:\.new|\.old)?$/.test(name) && !pictures.some((p) => name.replace(/\.(?:new|old)$/, '') === `pictures-${p}`));
  const gone: string[] = [];
  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    const at = join(folder, name);
    const away = at.replace(/(?:\.new|\.old)?$/, '.old');
    // A link could lead to files of somebody else.
    if (!isOld(name) || !lstatSync(at).isDirectory()) continue;
    try {
      // Windows opens no program for writing while it runs. Then all of it stays until the next start.
      for (const file of readdirSync(at, { recursive: true, encoding: 'utf8' })) if (/\.(?:exe|dll)$/i.test(file)) closeSync(openSync(join(at, file), 'r+'));
      if (away !== at) { rmSync(away, { recursive: true, force: true }); renameSync(at, away); }
      rmSync(away, { recursive: true, force: true });
      gone.push(name);
    } catch { /* The next start tries again. */ }
  }
  return gone;
}

/** Unpacks the engine that suits this PC from the installer, or downloads it when it is not there. A part that is there is never touched. */
export class Setup {
  root: string;
  #running: Promise<void> | null = null;
  #control = new AbortController();

  constructor(
    readonly folder: string,
    readonly report: (progress: EngineSetup | undefined) => void,
    /** Takes the place of the official sites in tests. */
    readonly site = process.env.ENGINE_URL ?? '',
    readonly choose = async () => buildFor((await run('nvidia-smi', ['--query-gpu=driver_version,compute_cap', '--format=csv,noheader'], { windowsHide: true }).catch(() => ({ stdout: '' }))).stdout),
    /** Microsoft runtime files that the engine needs and some PCs do not have. */
    readonly runtime = process.env.APP_RUNTIME ?? '',
    /** The engines that came with the installer, still packed. */
    readonly packed = process.env.APP_ENGINES ?? '',
  ) {
    this.root = join(folder, builds.new.name);
  }

  /** The name of the engine this PC needs, or nothing when it is already there. */
  async missing(): Promise<string> {
    const build = await this.choose();
    return missingIn(join(this.folder, build.name), build).length ? build.name : '';
  }

  /** Finishes when the engine is ready or could not be installed. Errors arrive through report(). */
  start(): Promise<void> {
    return (this.#running ??= this.#install().finally(() => (this.#running = null)));
  }

  close() {
    this.#control.abort();
  }

  async #install() {
    if (process.env.ENGINE_COMMAND) return;
    const build = await this.choose();
    this.root = join(this.folder, build.name);
    const parts = missingIn(this.root, build);
    if (!parts.length) return this.report(undefined);
    const isPacked = this.packed !== '' && parts.every((f) => hasSize(join(this.packed, f.name), f.bytes));
    const progress: EngineSetup = { state: isPacked ? 'unpacking' : 'downloading', done: 0, total: parts.reduce((sum, f) => sum + f.bytes, 0) };
    const tell = (change: Partial<EngineSetup> = {}) => this.report({ ...Object.assign(progress, change) });
    const downloads = join(this.folder, 'downloads');
    const source = isPacked ? this.packed : downloads;
    const fresh = `${this.root}.new`;
    try {
      tell();
      rmSync(fresh, { recursive: true, force: true });
      mkdirSync(downloads, { recursive: true });
      const { bavail, bsize } = statfsSync(this.folder);
      // The archives, and about twice their size once unpacked.
      if (bavail * bsize < progress.total * 3) throw new Error(`The engine needs ${(progress.total * 3 / 1024 ** 3).toFixed(1)} GB of free disk space.`);
      let last = 0;
      for (const file of isPacked ? [] : parts) {
        const target = join(downloads, file.name);
        // Only a checked file ever gets this name.
        if (hasSize(target, file.bytes)) { progress.done += file.bytes; continue; }
        await fetchFile({ url: new URL(file.name, this.site || file.site), target, bytes: file.bytes, sha256: file.sha256, site: 'GitHub', connections: 6, signal: this.#control.signal, checking: () => {},
          progress: (bytes) => { progress.done += bytes; if (Date.now() - last > 400) { last = Date.now(); tell(); } } });
      }
      tell({ state: 'unpacking', done: 0 });
      for (const file of parts) {
        // Whatever way it came here: only the exact file that the makers released is unpacked.
        if ((await sha256Of(join(source, file.name))) !== file.sha256) {
          if (!isPacked) rmSync(join(source, file.name));
          throw new Error('An engine file was changed or damaged, so it wasn’t installed. Get the installer again from its official page.');
        }
        const folder = join(fresh, file.folder);
        mkdirSync(folder, { recursive: true });
        // Part of Windows since 2018, and it reads zip files.
        await run(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', join(source, file.name), '-C', folder, ...(file.only ? ['--strip-components', '1', ...file.only] : [])], { windowsHide: true });
        tell({ done: progress.done + file.bytes });
      }
      if (this.runtime && existsSync(join(fresh, 'llama'))) for (const name of readdirSync(this.runtime)) copyFileSync(join(this.runtime, name), join(fresh, 'llama', basename(name)));
      mkdirSync(this.root, { recursive: true });
      for (const { folder } of parts) await moveInPlace(join(fresh, folder), join(this.root, folder));
      rmSync(fresh, { recursive: true, force: true });
      rmSync(downloads, { recursive: true, force: true });
      this.report(undefined);
    } catch (error) {
      if (!this.#control.signal.aborted) tell({ state: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }
}

/** A virus scanner may hold new files for a moment. */
async function moveInPlace(from: string, to: string) {
  rmSync(to, { recursive: true, force: true });
  for (let left = 20; ; left--) {
    try { return renameSync(from, to); } catch (error) { if (!left) throw error; }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
