import { type ChildProcess, spawn } from 'node:child_process';
import { brandOf } from '../src/lib/accent.ts';
import type { Settings } from '../src/lib/backend/types.ts';
import { capOn } from '../src/lib/season/days.ts';
import { writerFor } from '../src/lib/heard.ts';
import { strings } from '../src/lib/strings.ts';
import { wavBytes } from '../src/lib/wav.ts';
import { program } from './api/decode.ts';
import { Follow, RATE } from './follow.ts';
import type { LocalModel } from './models/library.ts';

const text = strings.dictation;

export interface Desk {
  settings(): Settings;
  models(): LocalModel[];
  /** The model in the memory, or the one that rests. */
  current(): string | null;
  /** The model that can be asked right now. */
  loaded(): string | null;
  /** An answer is being written, or a call goes on. */
  busy(): boolean;
  load(id: string): Promise<void>;
  /** Takes the model out of the memory. The other one comes back with the next message. */
  leave(id: string, next: string | null): Promise<void>;
  transcribe(wav: Uint8Array, language: string, before: string): Promise<string>;
}

export { writerFor };

/** There is no model that writes down speech. */
class Missing extends Error {}

/** Somebody holds two keys and speaks, and the words go to the program in front (core/cli/src/dictate.rs). After a short press they are written while one speaks. */
export class Dictation {
  #child: ChildProcess | null = null;
  #before: string | null = null;
  #coming: Promise<LocalModel> | null = null;
  #closed = false;
  /** Counts up when it is switched off. What began before is no longer wanted. */
  #round = 0;
  /** The model is on its way out of the memory. */
  #leaving: Promise<void> = Promise.resolve();
  #told = '';
  /** The speech model that was wanted at the last look at the settings. */
  #chosen = '';
  /** What is being said now. */
  #follow: Follow | null = null;
  /** The keys are up and it goes on, so words can be typed at once. */
  #free = false;
  /** Words that were settled before the keys went up. */
  #kept = '';

  constructor(readonly desk: Desk, readonly command: () => string[] = () => [program(), '--dictate']) {}

  /** The model may not leave the memory now, because somebody is speaking. */
  get speaking() { return this.#follow !== null; }
  /** While this is switched on, its model stays, however long nobody uses it. */
  keeps(id: string) { return this.#child !== null && this.#writer()?.id === id; }
  #writer() { const { dictationModel, dictationLanguage } = this.desk.settings(); return writerFor(this.desk.models(), dictationModel, dictationLanguage); }

  /** After each change of the engine: listening only begins when the model is ready. */
  tell() {
    if (!this.#child) return;
    const writer = this.#writer();
    const line = writer && this.desk.loaded() === writer.id ? 'ready' : `loading ${writer ? `${text.loading}\t${writer.name}` : ''}`;
    if (line !== this.#told) this.#say(line);
    this.#told = line;
  }

  /** After each change of the settings. Nothing runs while it is switched off. */
  follow() {
    // The app may close while it is still starting. Then there are no settings any more.
    if (this.#closed) return;
    const { dictation, dictationKeys, accent, iconAccent, season } = this.desk.settings();
    if (!dictation) return this.#off();
    const fresh = !this.#child;
    this.#child ??= this.#start();
    this.#say(`keys ${dictationKeys}`);
    this.#say(`colour ${brandOf(accent)} ${brandOf(iconAccent || accent)}${capOn(season) ? ' cap' : ''}`);
    this.#say(`buttons ${text.pause}\t${text.goOn}\t${text.end}\t${text.cancel}\t${text.close}`);
    this.#say(`note ${text.letGo}`);
    this.#say(`place ${text.noPlace}\t${text.noPlaceMore}`);
    this.tell();
    // Before the first word, so that nobody waits for it. Not after each other setting, or it would push out a chat model.
    const chosen = this.#writer()?.id ?? '';
    if (chosen && (fresh || chosen !== this.#chosen)) this.#ready().catch(() => {});
    this.#chosen = chosen;
  }
  close() { this.#closed = true; this.#stop(); }

  /** Only now its model leaves the memory, and the one from before is the chosen one again. */
  #off() {
    if (!this.#child) return;
    this.#stop();
    const model = this.#writer();
    const before = this.#before;
    this.#before = null;
    // Whoever switches it on again right away begins anew, and does not wait for what was stopped here.
    this.#coming = null;
    this.#round++;
    if (model && !this.#closed) this.#leaving = this.desk.leave(model.id, before).catch(() => {});
  }

  #stop() { const child = this.#child; [this.#child, this.#follow, this.#told] = [null, null, '']; child?.kill(); }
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
      [this.#child, this.#follow, this.#told] = [null, null, ''];
      // Once more after a crash, but not again and again.
      if (Date.now() - began > 10_000) this.follow();
    });
    let got = Buffer.alloc(0);
    let wanted = 0;
    let last = false;
    child.stdout.on('data', (part: Buffer) => {
      got = Buffer.concat([got, part]);
      for (;;) {
        if (wanted) {
          if (got.length < wanted) return;
          const sound = got.subarray(0, wanted);
          got = got.subarray(wanted);
          wanted = 0;
          this.#add(sound, last);
          if (last) void this.#finish();
          continue;
        }
        const end = got.indexOf('\n');
        if (end < 0) return;
        const line = got.toString('utf8', 0, end).trim();
        got = got.subarray(end + 1);
        const part = /^(part|sound) (\d+)$/.exec(line);
        if (!part) { this.#hear(line); continue; }
        [wanted, last] = [Number(part[2]), part[1] === 'sound'];
        // Nothing new since the part before.
        if (last && !wanted) void this.#finish();
      }
    });
    return child;
  }

  #hear(line: string) {
    if (line === 'begin') this.#begin();
    else if (line === 'wanted') this.#ready().catch((error) => this.#fail(error));
    else if (line === 'free') { this.#free = true; if (this.#follow) this.#follow.live = true; if (this.#kept) this.#say(`type ${this.#kept}`); this.#kept = ''; }
    else if (line === 'cancel') this.#follow = null;
    else if (line === 'silent') { this.#follow = null; this.#show(text.nothing, text.checkMicrophone); }
    else if (line === 'refused') this.#show(text.refused, text.refusedWhy);
    else if (line.startsWith('microphone')) { this.#follow = null; this.#show(text.noMicrophone, text.checkMicrophone); }
  }

  /** The model for this in the memory, and no other. */
  async #ready(): Promise<LocalModel> {
    const model = await this.#bring();
    // Another one was chosen while it was loading.
    return this.#child && this.#writer() && this.#writer()!.id !== model.id ? this.#ready() : model;
  }
  #bring(): Promise<LocalModel> {
    if (this.#coming) return this.#coming;
    const round = this.#round;
    const off = () => { if (round !== this.#round) throw new Error(text.switchedOff); };
    const coming: Promise<LocalModel> = (async () => {
      const model = this.#writer();
      if (!model) throw new Missing(text.getModel);
      // Switched off and on again at once: until it is out, it would still look as if it were there.
      await this.#leaving;
      off();
      // An answer is finished first.
      for (let left = 300; this.desk.busy() && this.desk.loaded() !== model.id && left; left--) { await new Promise((done) => setTimeout(done, 200)); off(); }
      if (this.desk.busy() && this.desk.loaded() !== model.id) throw new Error(text.busy);
      const now = this.desk.current();
      // A speech model that was chosen before is not what the person chats with.
      if (now && now !== model.id && !this.desk.models().find((m) => m.id === now)?.transcribes) this.#before = now;
      if (this.desk.loaded() !== model.id) await this.desk.load(model.id);
      off();
      this.tell();
      return model;
    })().finally(() => { if (this.#coming === coming) this.#coming = null; });
    return (this.#coming = coming);
  }

  #fail(error: unknown) { this.#show(error instanceof Missing ? text.noModel : text.failed, error instanceof Error ? error.message : String(error)); }

  #begin() {
    [this.#free, this.#kept] = [false, ''];
    const ready = this.#ready();
    ready.catch(() => {});
    const follow: Follow = new Follow(async (sound, before) => {
      const model = await ready;
      return this.desk.transcribe(new Uint8Array(wavBytes(sound, RATE)), this.desk.settings().dictationLanguage, model.whisper ? before : '');
    }, (settled) => {
      if (this.#follow !== follow) return;
      if (!this.#free) this.#kept = [this.#kept, settled].filter(Boolean).join(' ');
      else if (settled) this.#say(`type ${settled}`);
    });
    this.#follow = follow;
  }
  #add(sound: Buffer, last: boolean) { this.#follow?.add(Float32Array.from({ length: sound.length >> 1 }, (_, i) => sound.readInt16LE(2 * i) / 32768), last); }

  async #finish() {
    const follow = this.#follow;
    if (!follow) return;
    this.#show(text.writing);
    try {
      const all = await follow.finish();
      if (this.#follow !== follow) return;
      if (!all) this.#show(text.nothing, text.speakUp);
      // While it was free, the last words were typed as they came.
      else if (!this.#free) this.#say(`type ${all}`);
      else this.#say('hide');
    } catch (error) {
      this.#fail(error);
    } finally {
      if (this.#follow === follow) this.#follow = null;
    }
  }
}
