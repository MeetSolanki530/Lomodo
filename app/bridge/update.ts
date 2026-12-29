import { existsSync, mkdirSync, readdirSync, rmSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import type { Update } from '../src/lib/backend/types.ts';
import { gigabytes } from '../src/lib/format.ts';
import { identity } from '../src/lib/identity.ts';
import { version } from '../src/lib/releases.ts';
import { fetchFile, sha256Of } from './models/fetch.ts';

const HOME = 'MeetSolanki530/Lomodo';
const NEWEST = `https://api.github.com/repos/${HOME}/releases/latest`;
const FILES = `https://github.com/${HOME}/releases/download/`;
const NAME = /^Lomodo_(\d+\.\d+\.\d+)_x64-setup\.exe$/;
const DAY = 86_400_000;

interface Listed { tag_name?: string; html_url?: string; assets?: { name: string; size: number; digest?: string | null; browser_download_url: string }[] }
interface Offer { version: string; page: string; url: URL; bytes: number; sha256: string }

/** Whether version a comes after version b. */
export function isNewer(a: string, b: string): boolean {
  const [one, two] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (one![i] !== two![i]) return one![i]! > two![i]!;
  return false;
}

/** Looks for a newer version of the app and fetches its installer. Nothing is downloaded or installed unless the person asks for it. */
export class Updater {
  news: Update = { state: 'unknown' };
  #offer: Offer | null = null;
  #control: AbortController | null = null;
  #timers: NodeJS.Timeout[] = [];

  constructor(
    readonly folder: string,
    readonly changed: () => void,
    /** Hands the checked installer to the window, which closes the app first. Missing when the app runs without its window. */
    readonly install?: (file: string) => void,
    /** Takes the place of GitHub in tests. */
    readonly site = process.env.UPDATE_URL ?? '',
    readonly current = version,
  ) {
    // The installer of the version that runs now is not needed any more.
    if (existsSync(folder)) for (const name of readdirSync(folder)) if (!isNewer(/^Lomodo_(\d+\.\d+\.\d+)_/.exec(name)?.[1] ?? '0.0.0', current)) rmSync(join(folder, name), { force: true });
  }

  /** A little after the start, and then once a day. */
  watch(wanted: () => boolean) {
    const look = () => { if (wanted()) void this.check(true); };
    this.#timers = [setTimeout(look, 10_000), setInterval(look, DAY)];
    this.#timers.forEach((timer) => timer.unref());
  }
  close() {
    this.#timers.forEach(clearTimeout);
    this.#control?.abort();
  }

  /** 'quietly' is for the check that nobody asked for: without the internet it says nothing. */
  async check(quietly = false) {
    if (['checking', 'downloading', 'verifying', 'ready'].includes(this.news.state)) return;
    const before = this.news;
    this.#tell({ state: 'checking' });
    try {
      const answer = await fetch(this.site || NEWEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': identity.name }, signal: AbortSignal.timeout(20_000) })
        .catch(() => { throw new Error('Cannot reach GitHub. Check your internet connection.'); });
      if (!answer.ok) throw new Error(`GitHub answered with status ${answer.status}. Try again later.`);
      const offer = this.#read((await answer.json()) as Listed);
      this.#offer = offer;
      this.#tell(offer ? { state: 'found', version: offer.version, page: offer.page, total: offer.bytes } : { state: 'current' });
    } catch (error) {
      this.#tell(quietly ? before : { state: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** The installer in the newest release, if it is newer and can be checked. */
  #read({ html_url = '', assets = [] }: Listed): Offer | null {
    for (const { name, size, digest, browser_download_url: address } of assets) {
      const found = NAME.exec(name)?.[1];
      if (!found || !isNewer(found, this.current)) continue;
      const sha256 = /^sha256:([0-9a-f]{64})$/.exec(digest ?? '')?.[1];
      if (!sha256 || (!this.site && !address.startsWith(FILES))) throw new Error('The new version cannot be checked, so it is not offered. Get it from its page on GitHub.');
      return { version: found, page: html_url, url: new URL(address), bytes: size, sha256 };
    }
    return null;
  }

  async download() {
    const offer = this.#offer;
    if (!offer || ['downloading', 'verifying', 'ready'].includes(this.news.state)) return;
    const control = new AbortController();
    this.#control = control;
    const { bytes, sha256, url } = offer;
    const base = { version: offer.version, page: offer.page, total: bytes };
    const target = this.#target(offer);
    let done = 0;
    let last = 0;
    this.#tell({ ...base, state: 'downloading', done });
    try {
      mkdirSync(this.folder, { recursive: true });
      const { bavail, bsize } = statfsSync(this.folder);
      // The pieces are joined into a second file.
      if (bavail * bsize < bytes * 2.2) throw new Error(`The update needs ${gigabytes(bytes * 2.2)} GB of free disk space for a moment.`);
      if (!existsSync(target) || statSync(target).size !== bytes) {
        await fetchFile({ url, target, bytes, sha256, site: 'GitHub', connections: 6, signal: control.signal, checking: () => this.#tell({ ...base, state: 'verifying' }),
          progress: (more) => { done += more; if (Date.now() - last > 400) { last = Date.now(); this.#tell({ ...base, state: 'downloading', done }); } } });
      }
      this.#tell({ ...base, state: 'ready' });
    } catch (error) {
      // Stopped by the person: the pieces stay, so the next try goes on there.
      this.#tell(control.signal.aborted ? { ...base, state: 'found' } : { ...base, state: 'failed', error: error instanceof Error ? error.message : String(error) });
    } finally { this.#control = null; }
  }
  stop() { this.#control?.abort(); }

  /** Closes the app and starts the installer, which opens the app again. */
  async start() {
    const offer = this.#offer;
    if (!offer || this.news.state !== 'ready') return;
    if (!this.install) throw new Error('Lomodo runs in a terminal now. Quit it there, open the app and install the update.');
    const target = this.#target(offer);
    const base = { version: offer.version, page: offer.page, total: offer.bytes };
    this.#tell({ ...base, state: 'verifying' });
    // It may have been changed since the download.
    if ((await sha256Of(target).catch(() => '')) !== offer.sha256) {
      rmSync(target, { force: true });
      return this.#tell({ ...base, state: 'failed', error: 'The installer was changed or damaged, so it was deleted. Download it again.' });
    }
    this.install(target);
  }

  #target(offer: Offer) { return join(this.folder, `Lomodo_${offer.version}_x64-setup.exe`); }
  #tell(news: Update) { this.news = news; this.changed(); }
}
