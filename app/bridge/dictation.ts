import { type ChildProcess, spawn } from 'node:child_process';
import { brandOf } from '../src/lib/accent.ts';
import type { Settings } from '../src/lib/backend/types.ts';
import { strings } from '../src/lib/strings.ts';
import { wavBytes } from '../src/lib/wav.ts';
import { program } from './api/decode.ts';
import type { LocalModel } from './models/library.ts';

const RATE = 16_000;
/** After the last dictation, the model that was there before is the chosen one again. */
const REST = 60_000;
const text = strings.dictation;

export interface Desk {
  settings(): Settings;
  models(): LocalModel[];
  /** The model in the memory, or the one that rests. */
  current(): string | null;
  /** An answer is being written, or a call goes on. */
  busy(): boolean;
  load(id: string): Promise<void>;
  /** Takes the model out of the memory. The other one comes back with the next message. */
  leave(id: string, next: string | null): Promise<void>;
  transcribe(wav: Uint8Array, language: string): Promise<string>;
}

/** The chosen model, or a small Whisper, or any that writes down speech. */
export function writerFor(models: LocalModel[], wanted: string): LocalModel | undefined {
  const able = models.filter((m) => m.transcribes);
  return able.find((m) => m.id === wanted) ?? ['base', 'small', 'tiny'].map((size) => able.find((m) => m.whisper && m.short.startsWith(`whisper-${size}`))).find(Boolean) ?? able[0];
}

/** What Whisper makes of silence and noise: only a remark in brackets, or a note. */
export const wordsOf = (heard: string) => heard.replace(/[[(（♪*][^\])）♪*]*[\])）♪*]|♪/g, ' ').replace(/\s+/g, ' ').trim();

/** Two keys are held, somebody speaks, and the words appear in the program in front (core/cli/src/dictate.rs). */
export class Dictation {
  #child: ChildProcess | null = null;
  #before: string | null = null;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #coming: Promise<LocalModel> | null = null;
  #closed = false;

  constructor(readonly desk: Desk, readonly command: () => string[] = () => [program(), '--dictate']) {}

  /** After each change of the settings. Nothing runs while it is switched off. */
  follow() {
    const { dictation, dictationKeys, accent, iconAccent } = this.desk.settings();
    if (!dictation || this.#closed) return this.#stop();
    this.#child ??= this.#start();
    this.#say(`keys ${dictationKeys}`);
    this.#say(`colour ${brandOf(iconAccent || accent)}`);
    this.#say(`note ${text.letGo}`);
  }
  close() { this.#closed = true; clearTimeout(this.#rest); this.#stop(); }

  #stop() { const child = this.#child; this.#child = null; child?.kill(); }
  #say(line: string) { if (this.#child?.stdin?.writable) this.#child.stdin.write(`${line.replace(/[\r\n]+/g, ' ')}\n`); }
  #show(main: string, more = '') { this.#say(`show ${main}${more ? `\t${more}` : ''}`); }

  #start(): ChildProcess {
    const [file = '', ...args] = this.command();
    const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    const began = Date.now();
    child.once('close', () => {
      if (this.#child !== child) return;
      this.#child = null;
      // Once more after a crash, but not again and again.
      if (Date.now() - began > 10_000) this.follow();
    });
    let got = Buffer.alloc(0);
    let wanted = 0;
    child.stdout.on('data', (part: Buffer) => {
      got = Buffer.concat([got, part]);
      for (;;) {
        if (wanted) {
          if (got.length < wanted) return;
          const sound = got.subarray(0, wanted);
          got = got.subarray(wanted);
          wanted = 0;
          void this.#write(sound);
          continue;
        }
        const end = got.indexOf('\n');
        if (end < 0) return;
        const line = got.toString('utf8', 0, end).trim();
        got = got.subarray(end + 1);
        if (line.startsWith('sound ')) wanted = Number(line.slice(6));
        else this.#hear(line);
      }
    });
    return child;
  }

  #hear(line: string) {
    // The model comes while the person speaks, so that nobody has to wait for it afterwards.
    if (line === 'begin') this.#ready().catch(() => {});
    else if (line === 'silent') this.#show(text.nothing, text.checkMicrophone);
    else if (line === 'refused') this.#show(text.refused, text.refusedWhy);
    else if (line.startsWith('microphone')) this.#show(text.noMicrophone, text.checkMicrophone);
  }

  /** The model for this in the memory, and no other. */
  #ready(): Promise<LocalModel> {
    clearTimeout(this.#rest);
    return (this.#coming ??= (async () => {
      const model = writerFor(this.desk.models(), this.desk.settings().dictationModel);
      if (!model) throw new Error(text.noModel);
      // An answer is finished first.
      for (let left = 300; this.desk.busy() && left; left--) await new Promise((done) => setTimeout(done, 200));
      const now = this.desk.current();
      if (now !== model.id) this.#before = now;
      await this.desk.load(model.id);
      return model;
    })().finally(() => { this.#coming = null; }));
  }

  async #write(sound: Buffer) {
    this.#show(text.writing);
    try {
      await this.#ready();
      const samples = Float32Array.from({ length: sound.length >> 1 }, (_, i) => sound.readInt16LE(2 * i) / 32768);
      const words = wordsOf(await this.desk.transcribe(new Uint8Array(wavBytes(samples, RATE)), this.desk.settings().dictationLanguage));
      if (words) this.#say(`type ${words}`); else this.#show(text.nothing, text.speakUp);
    } catch (error) {
      this.#show(text.failed, error instanceof Error ? error.message : String(error));
    } finally {
      clearTimeout(this.#rest);
      this.#rest = setTimeout(() => void this.#leave(), REST).unref();
    }
  }

  async #leave() {
    const model = writerFor(this.desk.models(), this.desk.settings().dictationModel);
    const before = this.#before;
    this.#before = null;
    // Only when nobody uses it for something else meanwhile.
    if (model && !this.desk.busy() && this.desk.current() === model.id && before) await this.desk.leave(model.id, before).catch(() => {});
  }
}
