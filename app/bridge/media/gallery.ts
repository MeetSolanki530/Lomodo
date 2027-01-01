import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ImageModel, ImageRepo, ImageRepoFile } from '../../src/lib/backend/types.ts';
import { FAMILIES, type Family, familyOf, forAll, recipeOf } from '../../src/lib/pictures.ts';
import { onDisk, onSite, partNames } from './heads.ts';
import type { PictureModel } from './pictures.ts';

/** Inside the folder for models. What lies here is for images, and no chat model. */
export const IMAGES = 'Images';
/** Text encoders and decoders, which several models share. */
const PARTS = 'parts';
const FILE = /\.(?:gguf|safetensors)$/i;
/** A smaller file is a part or a patch, and no model for images. */
const LEAST = Number(process.env.PICTURES_LEAST) || 400 * 1000 ** 2;
/** As many pages are looked into for a search. */
const LOOKS = 14;
export interface Wanted { url: URL; target: string; bytes: number; sha256: string }
interface Tree { path: string; size?: number; lfs?: { oid: string; size: number } }
interface Page { id: string; downloads?: number; tags?: string[]; lastModified?: string; gated?: boolean | string }
interface Found { stamp: string; family: Family | null }

/** The image models on this PC, and those on Hugging Face that run here. */
export class Gallery {
  readonly #known = new Map<string, Found>();
  readonly #sites = new Map<string, Promise<Family | null>>();
  #looking: Promise<void> | null = null;

  constructor(readonly models: () => string, readonly changed: () => void, readonly hub = process.env.HF_URL ?? 'https://huggingface.co') {}

  get folder() { return join(this.models(), IMAGES); }
  #partner(file: string) { return join(this.folder, PARTS, basename(file)); }
  #files(): { id: string; file: string; bytes: number; stamp: string }[] {
    if (!existsSync(this.folder)) return [];
    return (readdirSync(this.folder, { recursive: true, encoding: 'utf8' })).map((n) => n.replaceAll('\\', '/')).filter((n) => FILE.test(n) && !n.startsWith(`${PARTS}/`)).flatMap((n) => {
      const file = join(this.folder, n);
      try { const { size, mtimeMs, isFile } = { ...statSync(file), isFile: statSync(file).isFile() }; return isFile && size >= LEAST ? [{ id: `${IMAGES}/${n}`, file, bytes: size, stamp: `${size}:${mtimeMs}` }] : []; } catch { return []; }
    });
  }

  /** Looks into files that are new, also those that somebody put there by hand. */
  look(): Promise<void> {
    return (this.#looking ??= (async () => {
      let news = false;
      const files = this.#files();
      for (const { file, stamp } of files) {
        if (this.#known.get(file)?.stamp === stamp) continue;
        this.#known.set(file, { stamp, family: await partNames(onDisk(file)).then(familyOf, () => null) });
        news = true;
      }
      for (const file of this.#known.keys()) if (!files.some((f) => f.file === file)) { this.#known.delete(file); news = true; }
      if (news) this.changed();
    })().finally(() => { this.#looking = null; }));
  }

  /** What is still missing of a model, such as its text encoder. */
  #missing(family: Family) { return family.partners.filter((p) => { const file = this.#partner(p.file); return !existsSync(file) || statSync(file).size !== p.bytes; }); }
  list(): ImageModel[] {
    return this.#files().flatMap(({ id, file, bytes, stamp }) => {
      const known = this.#known.get(file);
      if (known?.stamp !== stamp || !known.family) return [];
      const { family } = known;
      const missing = this.#missing(family);
      const name = basename(file).replace(FILE, '');
      return [{ id, name, short: name.toLowerCase().replace(/[^a-z0-9.]+/g, '-'), family: family.name, bytes: bytes + family.partners.reduce((n, p) => n + p.bytes, 0), missing: missing.reduce((n, p) => n + p.bytes, 0), recipe: recipeOf(family, name) }];
    });
  }
  /** As the engine gets it. */
  model(wanted: string): PictureModel | null {
    const one = this.list().find((m) => m.id === wanted || m.short === wanted.toLowerCase());
    const at = one && this.#files().find((f) => f.id === one.id);
    const family = at && this.#known.get(at.file)?.family;
    if (!one || !at || !family) return null;
    if (one.missing) throw new Error(`${one.name} isn’t complete. Download it again, and the missing parts come too.`);
    return { id: one.id, name: one.name, short: one.short, kind: 'image', recipe: one.recipe, parts: [at.bytes, ...family.partners.map((p) => p.bytes)], slots: { [family.slot]: at.file, ...Object.fromEntries(family.partners.map((p) => [p.slot, this.#partner(p.file)])) } };
  }
  remove(id: string) {
    const at = this.#files().find((f) => f.id === id);
    if (!at) return;
    const family = this.#known.get(at.file)?.family;
    rmSync(at.file, { force: true });
    this.#known.delete(at.file);
    // Its parts go too when no other model needs them.
    const needed = new Set(this.#files().flatMap((f) => this.#known.get(f.file)?.family?.partners.map((p) => p.file) ?? []));
    for (const { file } of family?.partners ?? []) if (!needed.has(file)) rmSync(this.#partner(file), { force: true });
    this.changed();
  }

  async #json(path: string): Promise<unknown> {
    const answer = await fetch(new URL(path, this.hub), { signal: AbortSignal.timeout(25_000) }).catch(() => { throw new Error('Hugging Face can’t be reached. Check the internet connection.'); });
    if (!answer.ok) throw new Error(answer.status === 404 ? 'This page isn’t on Hugging Face.' : `Hugging Face isn’t working right now (error ${answer.status}). Try again later.`);
    return answer.json();
  }
  #url(repo: string, path: string) { return new URL(`/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`, this.hub); }
  #familyAt(repo: string, path: string) {
    const url = this.#url(repo, path);
    let found = this.#sites.get(url.href);
    if (!found) {
      found = partNames(onSite(url)).then(familyOf);
      this.#sites.set(url.href, found);
      found.catch(() => this.#sites.delete(url.href));
    }
    return found;
  }

  /** The files of a page that run here. */
  async files(repo: string): Promise<ImageRepoFile[]> {
    if (!/^\w[\w.-]*\/\w[\w.-]*$/.test(repo)) throw new Error('This isn’t a page of Hugging Face.');
    const all = ((await this.#json(`/api/models/${repo}/tree/main`)) as Tree[]).filter((f) => FILE.test(f.path) && f.lfs && f.lfs.size >= LEAST && !/lora|text_encoder|(?:^|[-_.])(?:vae|clip|t5)/i.test(f.path)).sort((a, b) => a.lfs!.size - b.lfs!.size).slice(0, 40);
    // All sizes of a page are mostly the same model. Other names are looked at one by one.
    const kinds = new Map<string, Promise<Family | null>>();
    const plain = (path: string) => path.replace(/[-_.](?:UD-)?(?:I?Q\d\w*|BF16|F16|F32|fp16|fp8\w*)(?=\.|$)/gi, '');
    for (const f of all) if (!kinds.has(plain(f.path)) && kinds.size < 6) kinds.set(plain(f.path), this.#familyAt(repo, f.path).catch(() => null));
    const found = await Promise.all(all.map(async (f) => ({ f, family: await kinds.get(plain(f.path)) ?? null })));
    return found.flatMap(({ f, family }) => (family ? [{ path: f.path, bytes: f.lfs!.size, sha256: f.lfs!.oid, family: family.name, extra: this.#missing(family).reduce((n, p) => n + p.bytes, 0), licences: [...new Set(family.partners.map((p) => p.licence))] }] : []));
  }

  /** Pages with image models of every kind that runs here. */
  async search(query: string): Promise<ImageRepo[]> {
    const words = query.trim();
    const lists = await Promise.all(/* A word such as turbo finds many models of other kinds first. So it is also asked together with each kind that runs here. */ (words ? [...FAMILIES.map((f) => `${f.search} ${words}`), words] : FAMILIES.map((f) => f.search)).flatMap((search) => ['gguf', 'safetensors'].map((filter) =>
      this.#json(`/api/models?${new URLSearchParams([['search', search], ['filter', filter], ['sort', 'downloads'], ['limit', '20'], ...(filter === 'safetensors' ? [['pipeline_tag', 'text-to-image']] : []), ...['downloads', 'tags', 'lastModified', 'gated'].map((f) => ['expand[]', f])] as string[][])}`) as Promise<Page[]>)));
    const pages = [...new Map(lists.flat().map((p) => [p.id, p])).values()].filter((p) => !p.gated && forAll(p.id, p.tags) && !/lora|controlnet|adapter/i.test(p.id)).sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0)).slice(0, LOOKS);
    const looked = await Promise.all(pages.map(async (p) => ({ p, files: await this.files(p.id).catch(() => []) })));
    return looked.filter(({ files }) => files.length).map(({ p, files }) => ({ id: p.id, name: p.id.split('/')[1]!, publisher: p.id.split('/')[0]!, downloads: p.downloads ?? 0, family: files[0]!.family, licence: p.tags?.find((t) => t.startsWith('license:'))?.slice(8) ?? '', smallest: files[0]!.bytes + files[0]!.extra }));
  }

  /** The file with everything that it still needs. */
  async order(repo: string, path: string): Promise<{ modelId: string; files: Wanted[] }> {
    const file = (await this.files(repo)).find((f) => f.path === path);
    const family = file && FAMILIES.find((f) => f.name === file.family);
    if (!file || !family) throw new Error('This file can’t run here, or is no longer on Hugging Face.');
    const folder = join(this.folder, repo.split('/')[1]!);
    for (const one of [folder, join(this.folder, PARTS)]) mkdirSync(one, { recursive: true });
    return {
      modelId: `${IMAGES}/${repo.split('/')[1]}/${basename(path)}`,
      files: [...this.#missing(family).map((p) => ({ url: this.#url(p.repo, p.file), target: this.#partner(p.file), bytes: p.bytes, sha256: p.sha256 })), { url: this.#url(repo, path), target: join(folder, basename(path)), bytes: file.bytes, sha256: file.sha256 }],
    };
  }
}
