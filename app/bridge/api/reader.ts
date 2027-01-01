import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import type { WindowsVoice } from '../../src/lib/backend/types.ts';
import { program } from './decode.ts';

const run = promisify(execFile);
/** Longer than the silence that ends a call. */
const LONGEST = 300_000;
/** Without the marks and pictures of a written text, which some voices read out. */
const plain = (text: string) => text.replace(/[*_`#]|\p{Extended_Pictographic}|\uFE0F/gu, '');

/** The voices of Windows. They read answers aloud for models without a voice of their own (core/cli/src/voice.rs). */
export class Reader {
  #child: ChildProcess | null = null;
  #voice = '';
  /** One text after the other. */
  #line: Promise<unknown> = Promise.resolve();
  #rest: ReturnType<typeof setTimeout> | undefined;

  /** The one chosen in Windows comes first. Empty when Windows has none. */
  async voices(): Promise<WindowsVoice[]> {
    // Without the helper of the app there are none, which the page then says.
    if (!program()) return [];
    const { stdout } = await run(program(), ['--voices'], { windowsHide: true, timeout: 10_000 }).catch(() => ({ stdout: '' }));
    return stdout.split(/\r?\n/).filter(Boolean).map((line) => { const [name, language] = line.split('\t'); return { name: name!, language: language ?? '' }; });
  }

  /** A WAV file of a short text. */
  say(text: string, voice: string): Promise<Buffer> {
    const next = this.#line.then(() => this.#say(plain(text), voice));
    this.#line = next.catch(() => {});
    return next;
  }

  close() {
    clearTimeout(this.#rest);
    this.#child?.kill();
    this.#child = null;
  }

  #say(text: string, voice: string): Promise<Buffer> {
    if (this.#voice !== voice) this.close();
    if (!this.#child) {
      this.#voice = voice;
      const child = spawn(program(), ['--speak', voice], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
      child.on('error', () => {});
      child.stdin.on('error', () => {});
      this.#child = child;
    }
    const child = this.#child;
    clearTimeout(this.#rest);
    return new Promise<Buffer>((resolve, reject) => {
      let got = Buffer.alloc(0);
      const finish = (sound?: Buffer) => {
        clearTimeout(late);
        child.stdout!.off('data', read);
        child.off('close', gone).off('error', gone);
        if (sound) { this.#rest = setTimeout(() => this.close(), LONGEST).unref(); return resolve(sound); }
        if (this.#child === child) this.close();
        reject(new Error('Windows could not read this aloud.'));
      };
      const gone = () => finish();
      const read = (part: Buffer) => {
        got = Buffer.concat([got, part]);
        if (got.length >= 4 && got.length >= 4 + got.readUInt32LE()) finish(got.subarray(4, 4 + got.readUInt32LE()));
      };
      const late = setTimeout(gone, 15_000);
      child.stdout!.on('data', read);
      child.once('close', gone).once('error', gone);
      const bytes = Buffer.from(text);
      const length = Buffer.alloc(4);
      length.writeUInt32LE(bytes.length);
      child.stdin!.write(Buffer.concat([length, bytes]));
    });
  }
}
