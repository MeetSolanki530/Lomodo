import { randomBytes } from 'node:crypto';
import { freemem, totalmem } from 'node:os';
import type { ImageLoaded, LogLine, MadeKind, Making } from '../../src/lib/backend/types.ts';
import { freePort } from '../engine/port.ts';
import { type Card, type Need, type Place, type Wish, placeFor } from './place.ts';
import { type Launch, Side } from './process.ts';
import type { Bytes } from './shelf.ts';

/** Makes images: one thing at a time, after a look at the memory, and never at the cost of the PC. */
export interface Inner { url: string; host: string; port: number; key: string }
export interface Model { id: string; name: string; kind: MadeKind; /** Bytes of each file. */ parts: number[] }
export interface Result { files: Bytes[]; /** What was really used, such as the seed. */ settings: Record<string, string | number | boolean> }
/** What Lomodo has to know about an engine. Another one is another object of this kind. */
export interface Engine<M extends Model, R> {
  need(model: M, request: R): Need;
  launch(model: M, place: Place, inner: Inner): Launch;
  /** Ends early when the signal does, and then also ends the work in the engine. */
  run(inner: Inner, model: M, request: R, signal: AbortSignal, tell: (progress: Partial<Making>) => void): Promise<Result>;
}
interface Deps {
  /** With 'plain', the card of NVIDIA is used through Vulkan too. */
  cards(plain: boolean): Promise<Card[]>;
  /** What the model in use holds on the card and in the RAM. Null when none is loaded. */
  inUse(): { card: number; ram: number } | null;
  /** The model in use leaves the memory, and comes back when it is needed. */
  rest(signal: AbortSignal): Promise<void>;
  wish(): Wish;
  said(text: string, level: LogLine['level']): void;
  changed(): void;
  /** Replaced in tests. */
  ram?(): { free: number; total: number };
}
const MB = 1024 ** 2;
/** The work ends before Windows gets short. Between the two limits nothing new begins. */
const DANGER = 600 * MB;
/** The memory goes back after this time without work. */
const IDLE = 120_000;
/** CUDA is the faster way to a card of NVIDIA, and Vulkan the one that always works. */
const isCuda = (place: Pick<Place, 'card'>) => place.card?.id.startsWith('CUDA') ?? false;
/** The engine lives, but it could not do this one. It often does not say why, also when the card was full. */
export class JobFailed extends Error {}
/** The engine did not even start on the card. */
class NoStart extends Error {
  constructor(message: string, readonly place: Place) { super(message); }
}
/**
 * An address of this PC that nobody can guess. The engine with CUDA knows no key and lets every page of a browser talk to it,
 * so it must not be found: 16 million addresses with 64,000 ports each.
 */
const hidden = () => `127.${[...randomBytes(3)].map((b) => 1 + (b % 254)).join('.')}`;
const FULL = /out of memory|not enough memory|alloc|device lost/i;
/** So many wait. More would only make everybody wait longer. */
const WAITING = 8;
export class Busy extends Error {}

export class Maker {
  now: Making | null = null;
  readonly #side: Side;
  #inner: Inner = { url: '', host: '', port: 0, key: '' };
  /** What runs in the engine: the model and its place. */
  #loaded = '';
  #line: Promise<unknown> = Promise.resolve();
  #waiting = 0;
  #last = 0;
  #control: AbortController | null = null;
  #why = '';

  constructor(readonly deps: Deps, pidFile: string) {
    this.#side = new Side(pidFile, deps.said, () => { this.#loaded = ''; deps.changed(); });
  }
  get busy() { return this.#waiting > 0; }
  get pid() { return this.#side.pid; }
  /** The model in the memory. Empty when there is none. */
  get loaded() { return this.#loaded && this.#side.runs ? this.#model : ''; }
  get memory(): ImageLoaded | null { return this.loaded ? { id: this.loaded, on: this.#held.card ? 'gpu' : 'cpu' } : null; }
  /** It runs through CUDA now. */
  get fast() { return this.#held.card.startsWith('CUDA'); }
  #model = '';
  /** Models that did not start with CUDA. After two it is the PC and not the model, and then it is not tried again until the app starts anew. */
  #noCuda = new Set<string>();
  #withoutCuda(id: string) { return this.#noCuda.has(id) || this.#noCuda.size > 1; }
  /** Waits for the model in use to finish what it does. A model that loads meanwhile must not wait for this, or both would wait for ever. */
  asksForRoom = false;
  #ram() { return this.deps.ram?.() ?? { free: freemem(), total: totalmem() }; }
  #tell(change: Partial<Making> | null) { this.now = change && { ...(this.now ?? { state: 'waiting', kind: 'image', modelId: '', on: null, done: null, of: null, began: Date.now() }), ...change }; this.deps.changed(); }

  async make<M extends Model, R>(engine: Engine<M, R>, model: M, request: R, signal: AbortSignal): Promise<Result & { ms: number; place: Place }> {
    if (this.#waiting >= WAITING) throw new Busy(`${WAITING} others are waiting already. Try again later.`);
    this.#waiting++;
    const turn = this.#line.then(() => this.#one(engine, model, request, signal));
    this.#line = turn.catch(() => {});
    try { return await turn; } finally { this.#waiting--; this.#last = Date.now(); }
  }

  async #one<M extends Model, R>(engine: Engine<M, R>, model: M, request: R, outer: AbortSignal) {
    outer.throwIfAborted();
    const control = new AbortController();
    this.#control = control;
    this.#why = '';
    const signal = AbortSignal.any([outer, control.signal]);
    const began = Date.now();
    this.now = null;
    this.#tell({ state: 'loading', kind: model.kind, modelId: model.id, began });
    let noCard = false;
    let plain = this.#withoutCuda(model.id);
    try {
      for (let tries = 0; ; tries++) {
        let place: Place;
        try { place = await this.#prepare(engine, model, request, signal, noCard, plain); } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof NoStart)) throw error;
          if (isCuda(error.place)) {
            // It will not start with this model the next time either.
            this.#noCuda.add(model.id);
            plain = true;
            this.deps.said(`${model.name} does not start with CUDA, so Vulkan makes the image. ${error.message}`, 'warn');
          } else {
            if (this.deps.wish() === 'gpu') throw error;
            noCard = true;
            this.deps.said(`${model.name} does not start on the graphics card, so the processor makes the image. ${error.message}`, 'warn');
          }
          tries--;
          continue;
        }
        this.#tell({ state: 'working', on: place.on, done: null, of: null });
        try { return { ...await engine.run(this.#inner, model, request, signal, (progress) => this.#tell(progress)), ms: Date.now() - began, place }; } catch (error) {
          signal.throwIfAborted();
          // It crashed, and not the request was wrong. Once more, from a clean start. A card that still cannot do it gives the work to the processor.
          const failed = error instanceof JobFailed;
          const full = FULL.test((error as Error).message) || (failed && FULL.test(this.#side.last));
          const ended = error instanceof TypeError ? await this.#side.ended() : !this.#side.runs;
          // 'fetch failed' tells nobody anything.
          if ((full || ended || failed) && isCuda(place)) {
            plain = true;
            tries = -1;
            this.deps.said('The image did not work with CUDA, so Vulkan makes it.', 'warn');
            await this.#side.stop();
            this.#loaded = '';
            continue;
          }
          // 'fetch failed' tells nobody anything.
          const told = ended && error instanceof TypeError ? new Error('The engine for images stopped again and again. Try a smaller size or another model. The log says more.', { cause: error }) : error;
          if (tries > 1 || !(full || ended) || (tries === 1 && place.on === 'cpu')) throw told;
          noCard = place.on === 'gpu' && (full || tries === 1);
          if (noCard && this.deps.wish() === 'gpu') throw told;
          this.deps.said(noCard ? 'The graphics card could not make this image, so the processor does it.' : 'The engine for images stopped and is started again.', 'warn');
          await this.#side.stop();
          this.#loaded = '';
        }
      }
    } catch (error) {
      if (this.#why) throw new Error(this.#why, { cause: error });
      throw error;
    } finally { if (this.#control === control) this.#control = null; this.#tell(null); }
  }

  async #prepare<M extends Model, R>(engine: Engine<M, R>, model: M, request: R, signal: AbortSignal, noCard = false, plain = false): Promise<Place> {
    const need = engine.need(model, request);
    // What is loaded already counts as free, because it is this very model.
    if (this.#loaded && !this.#loaded.startsWith(`${model.id} `)) { await this.#side.stop(); this.#loaded = ''; }
    const held = this.#loaded ? this.#held : null;
    const cards = (noCard ? [] : await this.deps.cards(plain)).map((c) => (held?.card === c.id ? { ...c, free: Math.min(c.total, c.free + held.bytes) } : c));
    signal.throwIfAborted();
    const ram = this.#ram();
    const inUse = this.deps.inUse();
    const place = placeFor(need, { cards, ram: held ? { ...ram, free: ram.free + held.ram } : ram, ...(inUse ? { inUse } : {}) }, this.deps.wish(), model.name);
    if (place.rests) { this.asksForRoom = true; await this.deps.rest(signal).finally(() => { this.asksForRoom = false; }); }
    signal.throwIfAborted();
    const name = `${model.id} ${place.on} ${place.card?.id ?? ''}`;
    if (this.#loaded === name && this.#side.runs) return place;
    const host = isCuda(place) ? hidden() : '127.0.0.1';
    const port = await freePort();
    this.#inner = { host, port, key: randomBytes(24).toString('hex'), url: `http://${host}:${port}` };
    await this.#side.start(engine.launch(model, place, this.#inner), signal).catch((error: Error) => { throw place.card && !signal.aborted ? new NoStart(error.message, place) : error; });
    const whole = need.parts.reduce((a, b) => a + b, 0);
    [this.#loaded, this.#model] = [name, model.id];
    this.#held = { card: place.card?.id ?? '', bytes: place.card ? Math.min(whole, place.most.card) : 0, ram: place.holds };
    return place;
  }
  #held = { card: '', bytes: 0, ram: 0 };

  /** Stops what is being made now. */
  cancel() { this.#control?.abort(); }

  /** Called every second. */
  async guard() {
    if (this.#control && this.#ram().free < DANGER) {
      this.#why = 'The RAM of this PC was nearly full, so it was stopped. Close other programs, or choose a smaller model or size.';
      this.deps.said(this.#why, 'error');
      this.#control.abort();
      await this.#side.stop();
      this.#loaded = '';
    }
    if (!this.busy && this.#side.runs && Date.now() - this.#last > IDLE) await this.leave();
  }

  /** The model in use wants the memory. What is being made now is finished first by whoever asks, or 'false' comes back. */
  async leave(): Promise<boolean> {
    if (this.busy) return false;
    await this.#side.stop();
    this.#loaded = '';
    this.deps.changed();
    return true;
  }
  close() { this.#control?.abort(); this.#side.close(); }
}
