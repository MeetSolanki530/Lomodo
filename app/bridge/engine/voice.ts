import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { constants, cpus, freemem, setPriority } from 'node:os';
import { join } from 'node:path';
import { memoryGb } from '../../src/lib/format.ts';
import { RESERVE } from '../../src/lib/room.ts';
import { kindOfVoice, piecesOf } from '../../src/lib/voices.ts';
import type { LogLine } from '../../src/lib/backend/types.ts';
import { engineLines } from '../log.ts';
import type { LocalModel } from '../models/library.ts';
import { spoken } from '../api/spoken.ts';
import { freePort } from './port.ts';
import { MAN, WOMAN } from './speakers.ts';

const MB = 1024 ** 2;
/** Measured with Kokoro 82M on 2026-12-31: 1.58 GB on the graphics card, whatever the length, and 1.33 GB of RAM on the processor. */
const ON_CARD = 1300 * MB;
const IN_RAM = 1000 * MB;
/** On top of that comes the model, with some room to work. */
const sized = (model: Pick<LocalModel, 'bytes'>) => model.bytes * 1.6;
/** The memory goes back soon, because the model starts again in two to four seconds. */
const IDLE = 120_000;
export const VOICE_RATE = 24_000;

export interface VoiceState { state: 'off' | 'starting' | 'on'; modelId: string | null; /** Where it runs. */ place: 'gpu' | 'cpu' | null }
interface Deps {
  command(): string[];
  env(): NodeJS.ProcessEnv;
  /** Free memory of the graphics card, asked now. 0 without one. */
  freeCard(): Promise<number>;
  said(text: string, level: LogLine['level']): void;
  changed(): void;
  /** Milliseconds without use after which a model leaves the memory, as the person chose. */
  idle(): number;
}

/** The same sound with as many samples each second as all others have. */
export function atRate(sound: Buffer, rate: number): Buffer {
  if (rate === VOICE_RATE) return sound;
  const from = Math.floor(sound.length / 2);
  const count = Math.floor((from * VOICE_RATE) / rate);
  const next = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) {
    const at = (i * rate) / VOICE_RATE;
    const first = Math.floor(at);
    const a = sound.readInt16LE(first * 2);
    const b = sound.readInt16LE(Math.min(first + 1, from - 1) * 2);
    next.writeInt16LE(Math.round(a + (b - a) * (at - first)), i * 2);
  }
  return next;
}

/**
 * Reads texts aloud with a small model of its own. It is a second process beside the model in use, so chats and calls go on as they are.
 * They also come first: when a model needs the graphics card, the voice leaves it and goes on with the processor.
 */
export class VoiceEngine {
  status: VoiceState = { state: 'off', modelId: null, place: null };
  #child: ChildProcess | null = null;
  #inner = { url: '', key: '' };
  #starting: Promise<void> | null = null;
  #busy = 0;
  /** Loaded by hand, so it stays as long as other models do. */
  #kept = false;
  #last = 0;
  /** Another model is on its way to the graphics card, or is there. Asked again the next time it starts. */
  #offCard = false;
  readonly pidFile: string;
  /** Replaced in tests. */
  freeMemory = freemem;

  constructor(readonly deps: Deps, folder: string) { this.pidFile = join(folder, 'voice.pid'); }

  get busy() { return this.#busy > 0; }

  #set(status: VoiceState) { this.status = status; this.deps.changed(); }

  /** Sound for a text, piece by piece: 16 bits, one channel, 24 kHz. */
  async *speak(model: LocalModel, { text, voice, speed = 1 }: { text: string; voice: string; speed?: number }, signal: AbortSignal): AsyncGenerator<Buffer> {
    const { most } = kindOfVoice(model.voice ?? '');
    const pieces = piecesOf(text, most);
    if (!pieces.length) throw new Error('There is nothing to read in this text.');
    this.#busy++;
    try {
      for (const piece of pieces) {
        for (let tries = 0; ; tries++) {
          await this.#ready(model);
          const child = this.#child;
          try { yield await this.#say(model, piece, voice, speed, signal); break; } catch (error) {
            signal.throwIfAborted();
            // It had to leave the graphics card in the middle of a sentence, or crashed there. This piece begins again.
            if (tries > 1 || (this.#child === child && child?.exitCode === null)) throw error;
            this.#offCard = true;
          }
        }
        this.#last = Date.now();
      }
    } finally { this.#busy--; this.#last = Date.now(); }
  }

  async #say(model: LocalModel, piece: string, voice: string, speed: number, signal: AbortSignal): Promise<Buffer> {
    const { url, key } = this.#inner;
    const { sample, speakers } = kindOfVoice(model.voice ?? '');
    // Some have only one voice and no name for it. Others follow a sample.
    const who = sample ? { speaker_ref_b64: voice === 'man' ? MAN : WOMAN } : speakers.length > 1 ? { voice } : {};
    const answer = await fetch(`${url}/v1/audio/speech`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ input: spoken(piece), ...who, response_format: 'pcm', ...(speed === 1 ? {} : { speed }) }) });
    if (!answer.ok) throw new Error((await answer.json().catch(() => null))?.error?.message ?? `The voice answered with status ${answer.status}.`);
    const sound = Buffer.from(await answer.arrayBuffer());
    return atRate(sound, Number(/rate=(\d+)/.exec(answer.headers.get('content-type') ?? '')?.[1]) || VOICE_RATE);
  }

  async #ready(model: LocalModel) {
    while (this.#starting) await this.#starting.catch(() => {});
    if (this.#child && this.#child.exitCode === null && this.status.modelId === model.id) return;
    this.#starting = this.#start(model).finally(() => { this.#starting = null; });
    await this.#starting;
  }

  async #start(model: LocalModel) {
    await this.stop();
    const card = this.#offCard ? 0 : await this.deps.freeCard();
    const onCard = card >= ON_CARD + sized(model);
    const free = this.freeMemory();
    const needed = (onCard ? 600 * MB : IN_RAM + sized(model)) + RESERVE;
    if (free < needed) throw new Error(`Not enough free memory for ${model.name}. It needs about ${memoryGb(needed)} GB of free RAM, and ${memoryGb(free)} GB is free. Close other programs, or unload the model in use.`);
    this.#set({ state: 'starting', modelId: model.id, place: onCard ? 'gpu' : 'cpu' });
    try { await this.#launch(model, onCard); } catch (error) {
      await this.stop();
      if (!onCard) throw error;
      // Another program may have filled the card in this moment. The processor always works.
      this.#set({ state: 'starting', modelId: model.id, place: 'cpu' });
      try { await this.#launch(model, false); } catch (second) { await this.stop(); throw second; }
    }
  }

  async #launch(model: LocalModel, onCard: boolean) {
    const inner = { url: `http://127.0.0.1:${await freePort()}`, key: randomBytes(24).toString('hex') };
    const [program = '', ...before] = this.deps.command();
    const threads = Math.max(1, Math.min(6, Math.floor(cpus().length / 2)));
    const child = spawn(program, [...before, '-m', model.file, '--mmproj', model.visionFile!, '--alias', model.short, '--host', '127.0.0.1', '--port', new URL(inner.url).port, '--cors-origins', 'localhost', '--parallel', '1', '-t', String(threads),
      ...(onCard ? [] : ['--device', 'none', '--no-mmproj-offload'])],
    { env: { ...this.deps.env(), LLAMA_API_KEY: inner.key, ...(onCard ? {} : { CUDA_VISIBLE_DEVICES: '-1' }) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.#child = child;
    this.#inner = inner;
    if (child.pid) {
      writeFileSync(this.pidFile, String(child.pid));
      try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It already ended. */ }
    }
    let last = '';
    const say = engineLines((text, level) => this.deps.said(text, level));
    const keep = (data: Buffer) => { last = data.toString().trim().split('\n').at(-1) ?? last; say(data.toString()); };
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    const gone = new Promise<never>((_, reject) => {
      child.once('error', (error) => reject(new Error(`The voice couldn’t start: ${error.message}`)));
      child.once('exit', () => { if (this.#child === child) { this.#child = null; rmSync(this.pidFile, { force: true }); this.#set({ state: 'off', modelId: null, place: null }); } reject(new Error(`The voice stopped. ${last}`)); });
    });
    gone.catch(() => {});
    const ready = (async () => {
      for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 100))) if ((await fetch(`${inner.url}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null))?.ok) return;
      throw new Error('The voice didn’t start within a minute. Try again, or choose a smaller model.');
    })();
    await Promise.race([ready, gone]);
    this.#last = Date.now();
    this.#set({ state: 'on', modelId: model.id, place: onCard ? 'gpu' : 'cpu' });
  }

  /** Loads it before there is something to read. */
  async load(model: LocalModel) {
    this.#busy++;
    try { await this.#ready(model); this.#kept = true; } finally { this.#busy--; this.#last = Date.now(); }
  }

  /** The model in use is about to load. It gets the graphics card, and a text that is being read goes on with the processor. */
  async leaveCard() {
    if (this.#starting) await this.#starting.catch(() => {});
    if (this.status.place !== 'gpu') return;
    this.#offCard = true;
    await this.stop();
  }

  /** Called every second. */
  async guard(low: boolean) {
    if (this.#busy || this.#starting || !this.#child) return;
    if (low || Date.now() - this.#last > (this.#kept ? this.deps.idle() : IDLE)) await this.stop();
  }

  async stop() {
    const child = this.#child;
    this.#child = null;
    this.#kept = false;
    if (child && child.exitCode === null) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    }
    rmSync(this.pidFile, { force: true });
    // The next start looks at the card again.
    if (!this.#busy) this.#offCard = false;
    if (this.status.state !== 'off') this.#set({ state: 'off', modelId: null, place: null });
  }
  get pid() { return this.#child?.pid ?? null; }
  close() { this.#child?.kill(); this.#child = null; }
}
