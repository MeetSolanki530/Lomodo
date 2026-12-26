import { existsSync, mkdirSync, readdirSync, rmSync, rmdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { Download, Model, Repo, RepoFile, RepoFiles } from '../../src/lib/backend/types.ts';
import { fetchFile } from './fetch.ts';
import { readGguf, readRemoteGguf } from './gguf.ts';
import { memoryBook, type NameBook, shortName, tidy } from './names.ts';
import { DECISION_TAG, type Kind, TASKS, alsoWrites, decides, decisionOf, helperRuns, isForeign, isPart, kindOf, runs } from './supported.ts';

export interface LocalModel extends Model { file: string; visionFile: string | null; kind: string; pooling: number; decision: string; added: number }
/** How a model turns a text into one list of numbers, as llama.cpp counts it. Chat models do not say. */
export const LAST_TOKEN = 3;
export const RANK = 4;

const isVision = (name: string) => /mmproj/i.test(name);
const isPiece = (name: string) => /-\d{5}-of-\d{5}\.gguf$/i.test(name);
export const quantOf = (name: string) =>
  /(?:^|[-._])((?:UD-)?(?:I?Q\d+(?:_[A-Z0-9]+)*|BF16|F16|F32))(?=\.gguf$)/i.exec(name)?.[1]?.toUpperCase() ?? '';
type Facts = Record<string, unknown>;
/** How a page is listed on Hugging Face. */
interface Listed { id: string; downloads?: number; pipeline_tag?: string; tags?: string[]; gguf?: { architecture?: string }; siblings?: { rfilename: string }[] }

const has = (facts: Facts, tag: string) => Array.isArray(facts['general.tags']) && facts['general.tags'].includes(tag);
function poolingOf(facts: Facts): number {
  const kind = facts['general.architecture'];
  // Old rerankers do not name their pooling, but read text in both directions, which no chat model does.
  return Number(facts[`${kind}.pooling_type`] ?? (facts[`${kind}.attention.causal`] === false ? RANK : 0));
}
/** Chats, makes embeddings, writes down speech or decides, with the engine of this app. */
const canUse = (facts: Facts) => {
  const decision = decisionOf(facts);
  // The engine loads other kinds too, but then answers nothing.
  return runs(String(facts['general.architecture'])) && (decision ? decides(decision) : poolingOf(facts) !== RANK && !has(facts, 'text-to-speech'));
};
/** What the second file adds to a model. */
const abilities = (helper: Facts) => ({
  audioIn: helper['clip.has_audio_encoder'] === true, audioOut: helper['clip.has_gen_audio_encoder'] === true,
  // Older helper files only read images and do not say so.
  vision: (helper['clip.has_vision_encoder'] ?? helper['clip.has_audio_encoder'] !== true) === true,
});
const isTranscriber = (all: Facts[], { audioIn, audioOut }: { audioIn: boolean; audioOut: boolean }) => audioIn && !audioOut && all.some((f) => has(f, 'automatic-speech-recognition'));
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Library {
  #known = new Map<string, { stamp: string; model: LocalModel }>();
  readonly #remote = new Map<string, Promise<Facts>>();
  #downloads = new Map<string, Download & { control: AbortController }>();

  constructor(
    readonly folder: () => string,
    readonly changed: (what: 'models' | 'downloads') => void,
    readonly hub = process.env.HF_URL ?? 'https://huggingface.co',
    readonly connections = 6,
    readonly book: NameBook = memoryBook(),
  ) {}

  /** Finished model files in the model folder. */
  models(): LocalModel[] {
    const root = this.folder();
    if (!existsSync(root)) return [];
    const names = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((n) => n.toLowerCase().endsWith('.gguf'));
    const models: LocalModel[] = [];
    for (const name of names) {
      const file = join(root, name);
      // A .base file marks a download that is still being joined.
      if (isVision(basename(name)) || isPiece(name) || existsSync(`${file}.base`)) continue;
      const vision = names.find((n) => dirname(n) === dirname(name) && isVision(basename(n)) && !existsSync(`${join(root, n)}.base`));
      const { size, mtimeMs } = statSync(file);
      const stamp = `${size}:${mtimeMs}:${vision}`;
      const known = this.#known.get(file);
      if (known?.stamp === stamp) { models.push(known.model); continue; }
      try {
        const facts = readGguf(file);
        const kind = facts['general.architecture'];
        const helper = vision ? readGguf(join(root, vision)) : {};
        const decision = decisionOf(facts);
        const pooling = decision ? 0 : poolingOf(facts);
        const embeds = pooling > 0 && pooling < RANK;
        const { audioIn, audioOut, vision: sees } = vision ? abilities(helper) : { audioIn: false, audioOut: false, vision: false };
        const transcribes = !decision && isTranscriber([facts, helper], { audioIn, audioOut });
        const chats = !embeds && !transcribes && (!decision || alsoWrites(decision));
        const model: LocalModel = {
          id: name.split(sep).join('/'), short: '', chats, transcribes, decides: decision !== '', decision, added: Math.floor(mtimeMs / 1000), file, visionFile: vision ? join(root, vision) : null, kind: String(kind ?? ''), pooling, embeds,
          name: String(facts['general.name'] ?? basename(name, '.gguf')),
          bytes: size + (vision ? statSync(join(root, vision)).size : 0),
          quant: quantOf(name), contextMax: Number(facts[`${kind}.context_length`] ?? 0),
          audioIn, audioOut,
          vision: sees,
          // The LFM3 models that speak share a template with those that think, but always answer directly.
          thinking: chats && String(facts['tokenizer.chat_template'] ?? '').includes('enable_thinking') && !(kind === 'lfm3' && audioOut),
          licence: String(facts['general.license'] ?? ''),
        };
        this.#known.set(file, { stamp, model });
        models.push(model);
      } catch (error) {
        console.warn(`Skipped ${name}: ${message(error)}`);
      }
    }
    models.sort((a, b) => a.name.localeCompare(b.name));
    const shorts = this.book.names();
    for (const model of models) {
      if (!shorts[model.id]) this.book.setName(model.id, (shorts[model.id] = shortName(model.id, model.quant, Object.values(shorts))));
      model.short = shorts[model.id]!;
    }
    return models;
  }

  /** An empty name brings back the automatic one. */
  rename(id: string, wanted: string) {
    const model = this.find(id);
    const others = this.models().filter((m) => m.id !== id);
    const short = tidy(wanted) || shortName(id, model.quant, others.map((m) => m.short));
    const taken = others.find((m) => m.short === short);
    if (taken) throw new Error(`${taken.name} already has the name '${short}'.`);
    this.book.setName(id, short);
    this.changed('models');
  }

  find(id: string): LocalModel {
    const model = this.models().find((m) => m.id === id);
    if (!model) throw new Error('This model file is no longer in the model folder.');
    return model;
  }

  remove(id: string) {
    const model = this.find(id);
    const folder = dirname(model.file);
    const shared = this.models().some((m) => m.id !== id && dirname(m.file) === folder);
    rmSync(model.file);
    this.book.removeName(id);
    if (model.visionFile && !shared) rmSync(model.visionFile);
    if (relative(this.folder(), folder) && !readdirSync(folder).length) rmdirSync(folder);
    this.changed('models');
  }

  /** The most downloaded models that the engine can run. Hugging Face also lists GGUF files made for other programs. */
  async search(query: string, kind?: Kind): Promise<Repo[]> {
    const lists = await Promise.all((kind && TASKS[kind].length ? TASKS[kind] : ['']).map(async (task) => {
      const url = new URL('/api/models', this.hub);
      url.search = new URLSearchParams([['filter', 'gguf'], ['search', query.trim()], ['sort', 'downloads'], ['limit', kind === 'speech' ? '100' : kind ? '60' : '40'], ...(task ? [['pipeline_tag', task]] : []), ...(kind === 'decisions' ? [['filter', DECISION_TAG]] : []),
        ...['gguf', 'siblings', 'downloads', 'pipeline_tag', 'tags'].map((field) => ['expand[]', field])] as string[][]).toString();
      return (await this.#json(url)) as Listed[];
    }));
    // Files with random weights, which engine developers use for their own tests.
    const useful = lists.flat().filter(({ id }) => /testing/i.test(query) || !/-for-testing\b/i.test(id));
    const found = useful.sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0));
    const suitable = await Promise.all(found.map((repo) => this.#suits(repo).catch(() => false)));
    return found.filter((_, i) => suitable[i]).slice(0, 25).map(({ id, downloads = 0, pipeline_tag, tags }) => {
      const label = tags?.includes(DECISION_TAG) ? 'decisions' : kindOf(pipeline_tag);
      return { id, downloads, publisher: id.split('/')[0] ?? '', name: (id.split('/')[1] ?? id).replace(/[-_]GGUF$/i, ''), ...(label ? { kind: label } : {}) };
    });
  }

  async #suits({ id, gguf, siblings = [], pipeline_tag: task, tags = [] }: Listed): Promise<boolean> {
    if (isForeign(task)) return false;
    const files = siblings.map((f) => f.rfilename).filter((n) => n.toLowerCase().endsWith('.gguf') && !isPiece(n));
    const main = files.filter((n) => !isVision(n));
    const helper = files.find(isVision);
    if (!main.length) return false;
    const speech = kindOf(task) === 'speech' && !tags.includes(DECISION_TAG);
    if (speech && !helper) return false;
    const kind = gguf?.architecture;
    // The site describes one file of the page, which can be a helper or a draft file. Then the main file is read.
    if (kind && !runs(kind) && !isPart(kind)) return false;
    const decision = tags.includes(DECISION_TAG);
    if (!kind || isPart(kind) || !task || decision) {
      // The kind of decision model is near the start.
      const facts = await this.#facts(id, main.find((n) => !/mtp|draft|dflash|assistant/i.test(n)) ?? main[0]!, decision ? 32 : undefined);
      if (!canUse(facts) || (!helper && has(facts, 'automatic-speech-recognition'))) return false;
    }
    return !speech || helperRuns(await this.#facts(id, helper!));
  }

  /** What a file on the site says about itself. Remembered, because it does not change while the app is open. */
  #facts(repo: string, path: string, kilobytes = 256): Promise<Record<string, unknown>> {
    const url = this.#fileUrl(repo, path);
    const name = `${kilobytes} ${url.href}`;
    const known = this.#remote.get(name);
    if (known) return known;
    const facts = readRemoteGguf(url, kilobytes);
    this.#remote.set(name, facts);
    facts.catch(() => this.#remote.delete(name));
    return facts;
  }

  #fileUrl(repo: string, path: string) {
    return new URL(`/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`, this.hub);
  }

  /** The files of a page that the engine can run. */
  async repoFiles(repo: string): Promise<RepoFiles> {
    if (!/^\w[\w.-]*\/\w[\w.-]*$/.test(repo)) throw new Error('This is not a Hugging Face model name.');
    const tree = (await this.#json(new URL(`/api/models/${repo}/tree/main`, this.hub))) as { path: string; size: number; lfs?: { oid: string } }[];
    const all: RepoFile[] = tree
      .filter((f) => f.path.toLowerCase().endsWith('.gguf') && f.lfs && !isPiece(f.path))
      .map((f) => ({ path: f.path, quant: quantOf(f.path) || basename(f.path, '.gguf'), bytes: f.size, sha256: f.lfs!.oid }))
      .sort((a, b) => a.bytes - b.bytes);
    // Files that differ only in compression are the same model, so one of each is read.
    const stem = (path: string) => path.slice(0, path.length - '.gguf'.length - quantOf(path).length);
    const main = all.filter((f) => !isVision(f.path));
    const stems = new Map(main.toReversed().map((f) => [stem(f.path), f.path]));
    let problem: unknown;
    const facts = new Map(await Promise.all([...stems].map(async ([name, path]) => [name, await this.#facts(repo, path).catch((error) => { problem = error; return {} as Facts; })] as const)));
    const files = main.filter((f) => canUse(facts.get(stem(f.path))!));
    // One odd file does not hide the others.
    if (!files.length && problem) throw problem;
    const eyes = all.filter((f) => isVision(f.path));
    // The 8-bit helper reads images and sound nearly as well as the full one, at half the size.
    const best = eyes.find((f) => f.quant === 'Q8_0') ?? eyes[0];
    const seen = best && files.length ? await this.#facts(repo, best.path) : {};
    const helper = best && helperRuns(seen) ? { ...best, ...abilities(seen) } : null;
    const transcribes = files.length > 0 && isTranscriber([...facts.values(), seen], helper ?? { audioIn: true, audioOut: false });
    return { files: transcribes && !helper ? [] : files, helper, transcribes };
  }

  downloads(): Download[] {
    return [...this.#downloads.values()].map(({ control: _, ...download }) => download);
  }

  async download(repo: string, path: string, withHelper: boolean) {
    const id = `${repo}/${path}`;
    const running = this.#downloads.get(id);
    if (running && running.state !== 'failed' && running.state !== 'done') return;
    const { files, helper, transcribes } = await this.repoFiles(repo);
    const file = files.find((f) => f.path === path);
    if (!file) throw new Error('This file cannot run here, or is no longer on Hugging Face.');
    const wanted = (withHelper || transcribes) && helper ? [helper, file] : [file];
    const entry = {
      id, name: `${repo.split('/')[1]?.replace(/[-_]GGUF$/i, '')} ${file.quant}`, repo, file: path, withHelper,
      modelId: `${repo.split('/')[1]}/${basename(path)}`, done: 0, speed: 0,
      total: wanted.reduce((sum, f) => sum + f.bytes, 0), state: 'downloading' as Download['state'], control: new AbortController(),
    };
    this.#downloads.set(id, entry);
    this.changed('downloads');
    // Runs in the background. Progress and errors arrive as events.
    void this.#fetchAll(repo, wanted, entry).then(
      () => { entry.state = 'done'; this.changed('models'); this.changed('downloads'); },
      (error) => {
        if (entry.control.signal.aborted) { if (this.#downloads.get(id) === entry) this.#downloads.delete(id); }
        else this.#downloads.set(id, { ...entry, state: 'failed', error: message(error) } as typeof entry);
        this.changed('downloads');
      },
    );
  }

  cancel(id: string) {
    const entry = this.#downloads.get(id);
    entry?.control.abort();
    if (entry?.state === 'failed' || entry?.state === 'done') { this.#downloads.delete(id); this.changed('downloads'); }
  }

  close() {
    this.#downloads.forEach((d) => d.control.abort());
  }

  async #fetchAll(repo: string, files: RepoFile[], entry: Download & { control: AbortController }) {
    const folder = join(this.folder(), repo.split('/')[1]!);
    mkdirSync(folder, { recursive: true });
    let last = 0;
    let from = Date.now();
    let arrived = 0;
    const progress = (bytes: number, resumed = false) => {
      entry.done += bytes;
      if (!resumed) arrived += bytes;
      const now = Date.now();
      // Averaged over about ten seconds, so the time left does not jump.
      if (now - from > 1000) {
        const current = Math.max(0, (arrived * 1000) / (now - from));
        entry.speed = entry.speed ? entry.speed * 0.85 + current * 0.15 : current;
        from = now;
        arrived = 0;
      }
      if (now - last > 400) { last = now; this.changed('downloads'); }
    };
    for (const file of files) {
      const target = join(folder, basename(file.path));
      if (existsSync(target) && !existsSync(`${target}.base`) && statSync(target).size === file.bytes) { progress(file.bytes, true); continue; }
      const url = this.#fileUrl(repo, file.path);
      await fetchFile({ url, target, bytes: file.bytes, sha256: file.sha256, site: 'Hugging Face', connections: this.connections, signal: entry.control.signal, progress,
        checking: () => { entry.state = 'checking'; this.changed('downloads'); } });
      entry.state = 'downloading';
    }
  }

  async #json(url: URL) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error('Cannot reach Hugging Face. Check your internet connection.'); });
    if (!response.ok) throw new Error(`Hugging Face answered with status ${response.status}.`);
    return response.json();
  }
}
