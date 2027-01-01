import type { ImageAsk, LogLine, Made, Making } from '../../src/lib/backend/types.ts';
import { pictureWish } from '../api/images.ts';
import type { Library } from '../models/library.ts';
import type { Gallery } from './gallery.ts';
import { Maker } from './maker.ts';
import type { Card } from './place.ts';
import { type PictureModel, type PictureWish, pictureEngine } from './pictures.ts';
import type { PictureProgram } from './program.ts';
import type { Bytes, Shelf } from './shelf.ts';

/** Everything about images behind the page and the API: the models, the program, one picture after the other, and the library. */
interface Deps {
  gallery: Gallery; program: PictureProgram; /** For cards of NVIDIA, with the folder of the CUDA files it needs. That is empty when they are not there. */ cuda?: { program: PictureProgram; runtime(): string }; shelf: Shelf; library: Library;
  /** The folder for the key and the number of the process. */
  data: string;
  card(): Promise<{ name: string; total: number; used: number } | null>;
  inUse(): { card: number; ram: number } | null;
  rest(signal: AbortSignal): Promise<void>;
  wish(): 'auto' | 'gpu' | 'cpu';
  said(text: string, level: LogLine['level']): void;
  changed(): void;
}

export class Atelier {
  readonly maker: Maker;
  /** The program is on its way. */
  coming: { done: number; total: number } | null = null;

  constructor(readonly deps: Deps) {
    this.maker = new Maker({ cards: async (plain) => { const cards = await deps.program.cards(deps.card); return plain || !this.#fast() ? cards : throughCuda(cards); }, inUse: deps.inUse, rest: deps.rest, wish: deps.wish, said: deps.said, changed: deps.changed }, `${deps.data}/media.pid`);
  }
  /** CUDA is there, unpacked, and not switched off. */
  #fast() { const { cuda } = this.deps; return !!cuda && cuda.program.ready && cuda.runtime() !== ''; }
  get now(): Making | null { return this.maker.now; }
  models() { return this.deps.gallery.list().filter((m) => !m.missing); }

  /** The model of a request. Without a name, or with one of OpenAI, it is the first that can be used. */
  model(wanted?: string): PictureModel | null {
    // The one in the memory is the fastest.
    const first = this.maker.loaded || this.models()[0]?.id;
    return wanted ? this.deps.gallery.model(wanted) : first ? this.deps.gallery.model(first) : null;
  }

  /** Makes pictures, and puts them into the library with what went in. */
  async make(model: PictureModel, wish: PictureWish, by: 'app' | 'api', signal: AbortSignal, seen: (progress: Partial<Making>) => void = () => {}): Promise<{ made: Made; files: Bytes[] }> {
    await this.deps.program.prepare(signal, (done, total) => { this.coming = { done, total }; this.deps.changed(); }).finally(() => { this.coming = null; this.deps.changed(); });
    const { cuda } = this.deps;
    // It came with the installer. When it cannot be unpacked, Vulkan is still there.
    if (cuda?.runtime() && cuda.program.here) await cuda.program.prepare(signal, () => {}).catch((error: Error) => { signal.throwIfAborted(); this.deps.said(`The engine for images with CUDA: ${error.message}`, 'warn'); });
    const engine = pictureEngine((fast) => (fast ? cuda!.program : this.deps.program).server(), this.deps.data, () => cuda?.runtime() ?? '');
    const { files, settings, ms, place } = await this.maker.make({ ...engine, run: (inner, one, asked, until, tell) => engine.run(inner, one, asked, until, (progress) => { seen(progress); tell(progress); }) }, model, wish, signal);
    const made = this.deps.shelf.add({ kind: 'image', prompt: wish.prompt, model: model.name, settings, by, ms }, files, [...wish.images, ...(wish.mask ? [wish.mask] : [])].map((data) => ({ type: typeOfPicture(data), data })));
    this.deps.said(`${files.length === 1 ? 'An image' : `${files.length} images`} with ${model.name}, ${(ms / 1000).toFixed(1)} s, ${place.card?.id.startsWith('CUDA') ? 'graphics card with CUDA' : place.on === 'gpu' ? 'graphics card with Vulkan' : 'processor'}`, 'info');
    return { made, files };
  }
  /** For the page. */
  async ask({ model: id, images = [], ...body }: ImageAsk, signal: AbortSignal): Promise<Made> {
    const model = this.model(id);
    if (!model) throw new Error('This model is no longer on this PC.');
    return (await this.make(model, pictureWish(model, body, images.map((address) => Buffer.from(address.slice(address.indexOf(',') + 1), 'base64'))), 'app', signal)).made;
  }

  async download(repo: string, path: string) {
    const { modelId, files } = await this.deps.gallery.order(repo, path);
    this.deps.library.downloadSet({ id: `${repo}/${path}`, name: repo.split('/')[1]!.replace(/[-_]GGUF$/i, ''), repo, file: path, modelId }, files, () => void this.deps.gallery.look());
  }
  /** Another model is about to load. Waits for the image that is being made, and gives the memory back. */
  async giveRoom() {
    while (!this.maker.asksForRoom && !(await this.maker.leave())) await new Promise((done) => setTimeout(done, 250));
  }
  close() { this.maker.close(); }
}
/** The first card of NVIDIA by its name for CUDA. CUDA counts the fastest first, and the names here come in the order of Vulkan, so it is only sure with one. */
export const throughCuda = (cards: Card[]): Card[] => (cards.filter((c) => /nvidia/i.test(c.name)).length === 1 ? cards.map((c) => (/nvidia/i.test(c.name) ? { ...c, id: 'CUDA0' } : c)) : cards);
export const typeOfPicture = (data: Uint8Array) => (data[0] === 0x89 ? 'image/png' : data[0] === 0xff ? 'image/jpeg' : 'image/webp');
