import type { Download, ImageLoaded, ImageModel, Model, Status } from './backend/types.ts';
import { placeNow } from './room.ts';
import { strings } from './strings.ts';

/** What a message is about: green is the graphics card, amber the processor, red an error. */
export type Tone = 'plain' | 'gpu' | 'cpu' | 'error';
export interface Toast { id: number; text: string; tone: Tone; /** A newer message about the same thing takes its place. */ about: string }

const SHORT = 3500;
const LONG = 8000;
/** Switching models ends the first one before the next begins. Only what is left after this moment is told. */
const SETTLES = 400;

/** Short messages about what has just happened. They go away by themselves, but not while somebody points at them. */
export class Toasts {
  list = $state<Toast[]>([]);
  #timers = new Map<number, ReturnType<typeof setTimeout>>();
  #last = 0;
  #held = false;

  tell(text: string, tone: Tone = 'plain', about = text) {
    this.list.filter((one) => one.about === about).forEach((one) => this.drop(one.id));
    const toast = { id: ++this.#last, text, tone, about };
    this.list.push(toast);
    // More than three would cover the page. The oldest has been there longest.
    while (this.list.length > 3) this.drop(this.list[0]!.id);
    if (!this.#held) this.#wait(toast);
  }
  drop(id: number) {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
    this.list = this.list.filter((one) => one.id !== id);
  }
  /** While the mouse or the keyboard is on them, none goes away. */
  hold(on: boolean) {
    if (this.#held === on) return;
    this.#held = on;
    if (on) { this.#timers.forEach((timer) => clearTimeout(timer)); this.#timers.clear(); } else this.list.forEach((one) => this.#wait(one));
  }
  close() { this.#timers.forEach((timer) => clearTimeout(timer)); this.#timers.clear(); clearTimeout(this.#settling); this.list = []; }
  #wait({ id, tone }: Toast) { this.#timers.set(id, setTimeout(() => this.drop(id), tone === 'error' || tone === 'cpu' ? LONG : SHORT)); }

  /** The model that is loaded, as far as it was told. Undefined until the app knows it. */
  #there: { id: string; name: string } | null | undefined;
  #place: ReturnType<typeof placeNow> = null;
  #settling: ReturnType<typeof setTimeout> | undefined;
  /** The model that was last said to be slow, and why. It is not said again each time it wakes up. */
  #slow = '';
  /** An image is being made, and may need the room of the model. */
  drawing = false;
  /** Tells when a model came or went, whoever asked for it: a person, an agent, another app, or the clock. */
  model(before: Status | null, now: Status, models: Model[], context: number, /** The person wants the processor. */ chosen = false) {
    if (before && now.voice?.place === 'cpu' && before.voice?.place !== 'cpu' && now.memoryTotal && !chosen) this.tell(strings.toasts.voiceOnCpu(models.find((m) => m.id === now.voice!.modelId)?.name ?? strings.nav.speech), 'cpu', 'voice');
    const nameOf = (id: string) => models.find((m) => m.id === id)?.name ?? '';
    if (this.#there === undefined) {
      const id = now.state === 'running' ? now.modelId : now.resting;
      this.#there = id ? { id, name: nameOf(id) } : null;
      return;
    }
    if (before?.state === now.state && before.modelId === now.modelId && before.resting === now.resting) return;
    clearTimeout(this.#settling);
    const text = strings.toasts;
    // When the page opened, the names of the models were not known yet.
    const there = this.#there && { ...this.#there, name: this.#there.name || nameOf(this.#there.id) };
    if (now.state === 'loading' && now.modelId && before) {
      const next = models.find((m) => m.id === now.modelId);
      this.#place = next ? placeNow(next, before, context, models.find((m) => m.id === before.modelId) ?? null) : null;
    } else if (now.state === 'running' && now.modelId) {
      const [id, name] = [now.modelId, nameOf(now.modelId)];
      this.#there = { id, name };
      if (!name) return;
      // What the engine says counts more than what was expected. TinyASR is made for the processor.
      const on = models.find((m) => m.id === id)?.tiny ? 'tiny' : now.runs?.on;
      const slow = on === 'both' || on === 'cpu' ? `${id} ${on}` : '';
      const news = slow !== '' && slow !== this.#slow;
      this.#slow = slow;
      // A model that wakes up was never away for the person. Only that it is slow now is news.
      if (there?.id === id && !news) return;
      if (slow && !chosen) {
        const [there = 0, all = 0] = now.runs?.layers ?? [];
        return this.tell(on === 'both' ? text.partly(name, there, all) : now.memoryTotal ? text.notOnCard(name) : text.noCard(name), 'cpu', 'model');
      }
      const place = on === 'tiny' ? null : now.onlyCpu || on === 'cpu' ? 'none' : on === 'cuda' ? 'gpu' : this.#place;
      const left = there?.name ? ` ${text.unloaded(there.name)}` : '';
      this.tell((place === 'gpu' ? text.onCard(name) : place === 'split' ? text.shared(name) : place === 'none' ? text.onCpu(name) : text.loaded(name)) + left, place === 'gpu' ? 'gpu' : place === 'split' || place === 'none' ? 'cpu' : 'plain', 'model');
    } else if (now.state === 'stopped' && now.resting) {
      if (there?.name && before?.state === 'running') this.tell((this.drawing ? text.madeRoom : text.rests)(there.name), 'plain', 'model');
    } else if (now.state === 'stopped' && there) {
      this.#settling = setTimeout(() => { this.#there = null; if (there.name) this.tell(text.unloaded(there.name), 'plain', 'model'); }, SETTLES);
    } else if (now.state === 'failed') this.#there = null;
  }

  /** The image model that is loaded, as far as it was told. Undefined until the app knows it. */
  #image: { id: string; name: string } | null | undefined;
  /** The same for the model that makes images. */
  image(now: ImageLoaded | null, models: ImageModel[], /** The person wants the processor. */ chosen = false) {
    const there = this.#image;
    if (there !== undefined && there?.id === now?.id) return;
    const nameOf = (id: string) => models.find((m) => m.id === id)?.name ?? '';
    this.#image = now && { id: now.id, name: nameOf(now.id) };
    if (there === undefined) return;
    const text = strings.toasts;
    const left = there ? text.unloaded(there.name || nameOf(there.id)) : '';
    // That the processor does it although nobody chose that is said in words of its own.
    if (now && (now.on === 'gpu' || chosen)) this.tell([(now.on === 'gpu' ? text.onCard : text.onCpu)(this.#image!.name), left].filter(Boolean).join(' '), now.on === 'gpu' ? 'gpu' : 'cpu', 'image');
    else if (!now) this.tell(left, 'plain', 'image');
  }

  /** Tells when a download is over. Its page shows the rest. */
  downloads(before: Download[], now: Download[], seen: boolean) {
    for (const one of now) {
      const state = before.find((d) => d.id === one.id)?.state;
      if (!state || state === one.state) continue;
      if (one.state === 'done') this.tell(strings.toasts.downloaded(one.name), 'plain', one.id);
      // There it stands beside the file already.
      else if (one.state === 'failed' && !seen) this.tell(strings.toasts.notDownloaded(one.name, one.error ?? ''), 'error', one.id);
    }
  }
}
