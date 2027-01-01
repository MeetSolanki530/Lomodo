import type { App } from './app.svelte.ts';
import type { ImageAsk, ImageLoaded, ImageModel, Made, Making } from './backend/types.ts';
import { strings } from './strings.ts';

/** Shapes of a picture, as width to height. */
export const SHAPES = { square: 1, landscape: 3 / 2, portrait: 2 / 3, wide: 16 / 9, tall: 9 / 16 } as const;
export type Shape = keyof typeof SHAPES | 'own';
/** Width and height of a shape, with about as many pixels as the model likes best. */
export function sizeOf(shape: keyof typeof SHAPES, { width, height, multiple }: ImageModel['recipe']): [number, number] {
  const wide = Math.sqrt(width * height * SHAPES[shape]);
  const round = (n: number) => Math.round(n / multiple) * multiple;
  return [round(wide), round(wide / SHAPES[shape])];
}
const KEPT = 'images';

/** The page Images. What is made goes on while other pages are open. */
export class Drawing {
  prompt = $state('');
  not = $state('');
  /** The id of a model. */
  from = $state('');
  shape = $state<Shape>('square');
  own = $state<{ width: number | null; height: number | null }>({ width: 1024, height: 1024 });
  count = $state(1);
  /** Empty fields are as the makers of the model recommend it. */
  steps = $state<number | null>(null);
  guidance = $state<number | null>(null);
  seed = $state<number | null>(null);
  /** A picture to start from, as a data address, and how far it may change. */
  start = $state.raw<{ name: string; address: string } | null>(null);
  strength = $state(0.75);
  busy = $state(false);
  problem = $state('');
  made = $state.raw<Made | null>(null);
  /** The list of models on Hugging Face is open. */
  finding = $state(false);
  /** What the service says about the work, also for another app that asked. */
  making = $state.raw<Making | null>(null);
  coming = $state.raw<{ done: number; total: number } | null>(null);
  /** The model in the memory. It stays there for a while after an image. */
  loaded = $state.raw<ImageLoaded | null>(null);

  constructor(readonly app: App) {
    try { this.from = String(JSON.parse(localStorage.getItem(KEPT) ?? '{}').from ?? ''); } catch { /* The first one. */ }
  }
  models = $derived.by(() => this.app.imageModels.filter((m) => !m.missing));
  model = $derived(this.models.find((m) => m.id === this.from) ?? this.models[0] ?? null);
  size = $derived.by((): [number, number] => (!this.model ? [0, 0] : this.shape === 'own' ? [this.own.width ?? 0, this.own.height ?? 0] : sizeOf(this.shape, this.model.recipe)));
  /** Known before it begins. */
  wrong = $derived.by(() => {
    const text = strings.images.wrong;
    const within = (n: number | null, least: number, most: number) => n === null || (n >= least && n <= most);
    if (this.shape === 'own' && (!this.size.every((n) => n >= 64 && n <= 3840) || this.size[0] * this.size[1] > 3840 * 2160)) return text.size;
    if (!within(this.steps, 1, 100) || (this.steps !== null && !Number.isInteger(this.steps))) return text.steps;
    if (!within(this.guidance, 0, 30)) return text.guidance;
    if (!within(this.seed, 0, 2 ** 31 - 1) || (this.seed !== null && !Number.isInteger(this.seed))) return text.seed;
    return '';
  });

  unload() { void this.app.attempt(() => this.app.backend.unloadImageModel()); }
  choose(id: string) { this.from = id; localStorage.setItem(KEPT, JSON.stringify({ from: id })); }
  /** As it is sent, also through the API. */
  ask = $derived.by((): Omit<ImageAsk, 'model'> => ({
    prompt: this.prompt.trim(), ...(this.size[0] ? { size: this.size.join('x') } : {}), ...(this.count > 1 ? { n: this.count } : {}), ...(this.not.trim() ? { negative_prompt: this.not.trim() } : {}),
    ...(this.steps !== null ? { steps: this.steps } : {}), ...(this.guidance !== null ? { guidance: this.guidance } : {}), ...(this.seed !== null ? { seed: this.seed } : {}), ...(this.start && !this.model?.recipe.edits ? { strength: this.strength } : {}),
  }));

  async go() {
    const { model } = this;
    if (!model || !this.prompt.trim() || this.busy || this.wrong) return;
    [this.busy, this.problem, this.finding] = [true, '', false];
    try { const made = await this.app.backend.makeImage({ model: model.id, ...this.ask, ...(this.start ? { images: [this.start.address] } : {}) }); if (made) this.made = made; } catch (error) {
      this.problem = error instanceof Error ? error.message : String(error);
    } finally { this.busy = false; }
  }
  stop() { void this.app.attempt(() => this.app.backend.stopImage()); }

  async take(file: File | undefined) {
    if (!file) return;
    await this.app.attempt(async () => {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error(strings.images.wrong.file);
      const address = await new Promise<string>((done, failed) => { const reader = new FileReader(); reader.onload = () => done(String(reader.result)); reader.onerror = () => failed(new Error(strings.images.wrong.file)); reader.readAsDataURL(file); });
      this.start = { name: file.name, address };
    });
  }
  /** Fills in what an image of the library was made with. */
  again(made: Made) {
    const { settings } = made;
    const model = this.models.find((m) => m.name === made.model);
    /** What is usual for the model stays empty, as if nobody had set it. */
    const number = (name: string) => (typeof settings[name] === 'number' && settings[name] !== (model?.recipe as Record<string, unknown> | undefined)?.[name] ? settings[name] as number : null);
    const [width = 1024, height = 1024] = String(settings.size ?? '').split('x').map(Number);
    if (model) this.choose(model.id);
    [this.prompt, this.not, this.steps, this.guidance, this.seed, this.shape, this.own, this.count, this.start] = [made.prompt, String(settings.negative_prompt ?? ''), number('steps'), number('guidance'), number('seed'), 'own', { width, height }, made.files.length, null];
    this.finding = false;
    this.app.visit('images');
  }
}
