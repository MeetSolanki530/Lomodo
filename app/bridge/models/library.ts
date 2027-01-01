import { existsSync, mkdirSync, readdirSync, rmSync, rmdirSync, statSync, statfsSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { Download, Model, PastDownload, Repo, RepoFile, RepoFiles } from '../../src/lib/backend/types.ts';
import { gigabytes, roughBytes } from '../../src/lib/format.ts';
import { fetchFile } from './fetch.ts';
import { readGguf, readRemoteGguf } from './gguf.ts';
import { memoryBook, type NameBook, shortName, tidy } from './names.ts';
import { DECISION_TAG, type Kind, TASKS, alsoWrites, decides, decisionOf, helperRuns, isForeign, isPart, kindOf, maySpeak, runs, voiceOf } from './supported.ts';
import { TINY_PAGE, isPack, isPackFile, languagesOf, packName } from './tiny.ts';
import { WHISPER_PAGE, isOffered, isWhisperFile, quantOfWhisper, versionOf, whisperName } from './whisper.ts';

export interface LocalModel extends Model { file: string; visionFile: string | null; kind: string; pooling: number; decision: string; added: number }
/** How a model turns a text into one list of numbers, as llama.cpp counts it. Chat models do not say. */
export const LAST_TOKEN = 3;
export const RANK = 4;

const isVision = (name: string) => /mmproj/i.test(name);
/** A patch for another model. It cannot run by itself. */
const isPatch = (name: string) => /(^|[-_.])lora([-_.]|$)/i.test(name);
const isPiece = (name: string) => /-\d{5}-of-\d{5}\.gguf$/i.test(name);
export const quantOf = (name: string) =>
  /(?:^|[-._])((?:UD-)?(?:I?Q\d+(?:_[A-Z0-9]+)*|BF16|F16|F32))(?=\.gguf$)/i.exec(name)?.[1]?.toUpperCase() ?? '';
/** Kilobytes that are read of each search result. More took ten seconds on a slow connection, and said the same. */
const GLANCE = 32;
type Facts = Record<string, unknown>;
/** How a page is listed on Hugging Face. */
interface Listed { id: string; downloads?: number; lastModified?: string; pipeline_tag?: string; tags?: string[]; gguf?: { architecture?: string; total?: number }; siblings?: { rfilename: string }[] }

const has = (facts: Facts, tag: string) => Array.isArray(facts['general.tags']) && facts['general.tags'].includes(tag);
/** Every so many layers one sees the whole conversation. For files that do not say it, as llama.cpp knows it. */
const WHOLE: Record<string, number> = { gemma2: 2, gemma3: 6, gemma3n: 5, cohere2: 4, 'gpt-oss': 2, exaone4: 4 };
/** Tokens that the engine reads in one step. */
const STEP = 512;
/** The memory of a conversation, as the engine sets it up: two numbers of 16 bits for each layer, head and token. */
export function talkOf(facts: Facts): { fixed: number; each: number } | null {
  const kind = String(facts['general.architecture']);
  const at = (name: string, layer: number) => { const v = facts[`${kind}.${name}`]; return Number(Array.isArray(v) ? v[layer] : v); };
  const layers = at('block_count', 0);
  if (!layers || facts[`${kind}.attention.causal`] === false) return null;
  const window = at('attention.sliding_window', 0) || 0;
  const pattern = facts[`${kind}.attention.sliding_window_pattern`];
  const every = typeof pattern === 'number' ? pattern : WHOLE[kind] ?? 4;
  // The last layers of some models use the memory of others.
  const own = layers - (at('attention.shared_kv_layers', 0) || 0);
  // Every fourth layer or so keeps the whole conversation. The others keep a state of one size, however long it gets.
  const interval = at('full_attention_interval', 0) || 0;
  const state = 4 * (at('ssm.state_size', 0) || 0) ** 2 * (at('ssm.group_count', 0) || 1);
  let [fixed, each] = [0, 0];
  for (let i = 0; i < own; i++) {
    if (interval > 1 && (i + 1) % interval !== 0) { fixed += state; continue; }
    const heads = at('attention.head_count_kv', i);
    const count = Number.isNaN(heads) ? at('attention.head_count', i) : heads;
    if (!count) continue;
    const near = window > 0 && (Array.isArray(pattern) ? Boolean(pattern[i]) : (i + 1) % every !== 0);
    const usual = at('embedding_length', i) / at('attention.head_count', i);
    const wide = (name: string) => (near && at(`attention.${name}_length_swa`, i)) || at(`attention.${name}_length`, i) || usual;
    const bytes = 2 * count * (wide('key') + wide('value'));
    if (!Number.isFinite(bytes)) return null;
    // Counted in steps of 256 tokens.
    if (near) fixed += bytes * Math.ceil((window + STEP) / 256) * 256;
    else each += bytes;
  }
  return { fixed, each };
}

function poolingOf(facts: Facts): number {
  const kind = facts['general.architecture'];
  // Old rerankers do not name their pooling, but read text in both directions, which no chat model does.
  return Number(facts[`${kind}.pooling_type`] ?? (facts[`${kind}.attention.causal`] === false ? RANK : 0));
}
/** Chats, makes embeddings, writes down speech or decides, with the engine of this app. */
const canUse = (facts: Facts) => {
  const decision = decisionOf(facts);
  // The engine loads other kinds too, but then answers nothing.
  return facts['general.type'] !== 'adapter' && runs(String(facts['general.architecture'])) && (decision ? decides(decision) : poolingOf(facts) !== RANK && !has(facts, 'text-to-speech'));
};
/** What the second file adds to a model. */
const abilities = (helper: Facts) => ({
  audioIn: helper['clip.has_audio_encoder'] === true, audioOut: helper['clip.has_gen_audio_encoder'] === true,
  // Older helper files only read images and do not say so.
  vision: (helper['clip.has_vision_encoder'] ?? helper['clip.has_audio_encoder'] !== true) === true,
});
/** Most files say it. Some only have it in their name. */
const isTranscriber = (all: Facts[], file: string, { audioIn, audioOut }: { audioIn: boolean; audioOut: boolean }) =>
  audioIn && !audioOut && (/(^|[-_. ])(asr|transcribe)([-_. ]|$)/i.test(basename(file)) || all.some((f) => has(f, 'automatic-speech-recognition')));
/** What the short name is made from. The files of whisper.cpp do not say what they are. */
const nameOf = (model: LocalModel) => (model.tiny ? `tinyasr-${languagesOf(model.id).join('-')}` : model.whisper ? `whisper-${versionOf(model.id).replace(/^whisper-?/i, '')}` : model.id);
const whisperModel = (name: string, file: string, bytes: number, changed: number): LocalModel => ({
  id: name.split(sep).join('/'), short: '', whisper: true, name: whisperName(name), file, bytes, quant: quantOfWhisper(name), added: Math.floor(changed / 1000),
  chats: false, transcribes: true, reads: false, embeds: false, decides: false, decision: '', vision: false, visionFile: null, audioIn: true, audioOut: false, thinking: false, kind: '', pooling: 0, contextMax: 0, licence: 'mit',
});
const tinyModel = (name: string, file: string, bytes: number, changed: number): LocalModel => ({ ...whisperModel(name, file, bytes, changed), tiny: true, name: `TinyASR ${packName(name)}`, quant: 'INT4', licence: 'apache-2.0', languages: languagesOf(name) });
const message = (error: unknown) => ((error as NodeJS.ErrnoException)?.code === 'ENOSPC' ? 'The disk is full. Make room, then download again. It goes on where it stopped.' : error instanceof Error ? error.message : String(error));

/** Bytes that a program may still use on the drive of this folder. Without an answer there is no reason to stop. */
export function spaceIn(folder: string): number {
  try { const { bavail, bsize } = statfsSync(folder); return bavail * bsize; } catch { return Infinity; }
}

/** From the page, or from a name such as 35B. The larger counts, because some pages describe a small extra file. */
export function parametersOf({ id, gguf }: Pick<Listed, 'id' | 'gguf'>): number | undefined {
  const [, count, unit] = /[-_](\d+(?:\.\d+)?)([BM])(?=[-_.]|$)/i.exec(id.split('/')[1] ?? '') ?? [];
  const named = count ? Number(count) * (unit!.toUpperCase() === 'B' ? 1e9 : 1e6) : undefined;
  return Math.max(gguf?.total ?? 0, named ?? 0) || undefined;
}

export class Library {
  #known = new Map<string, { stamp: string; model: LocalModel }>();
  readonly #remote = new Map<string, Promise<Facts>>();
  #downloads = new Map<string, Download & { control: AbortController }>();
  /** Downloads that wait for an answer of Hugging Face before they begin. */
  readonly #asking = new Set<string>();

  constructor(
    readonly folder: () => string,
    readonly changed: (what: 'models' | 'downloads') => void,
    readonly hub = process.env.HF_URL ?? 'https://huggingface.co',
    readonly connections = 6,
    readonly book: NameBook = memoryBook(),
    readonly space = spaceIn,
  ) {}

  /** Finished model files in the model folder. */
  models(): LocalModel[] {
    const root = this.folder();
    if (!existsSync(root)) return [];
    // Models for images are kept by media/gallery.ts.
    const names = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((n) => /\.(gguf|bin|tzf\.gz)$/i.test(n) && !/^Images[\\/]/.test(n));
    const models: LocalModel[] = [];
    for (const name of names) {
      const file = join(root, name);
      // A .base file marks a download that is still being joined.
      if (isVision(basename(name)) || isPiece(name) || existsSync(`${file}.base`)) continue;
      const tiny = name.toLowerCase().endsWith('.gz');
      const packed = tiny || name.toLowerCase().endsWith('.bin');
      const vision = packed ? undefined : names.find((n) => dirname(n) === dirname(name) && isVision(basename(n)) && n.toLowerCase().endsWith('.gguf') && !existsSync(`${join(root, n)}.base`));
      const { size, mtimeMs } = statSync(file);
      const stamp = `${size}:${mtimeMs}:${vision}`;
      const known = this.#known.get(file);
      if (known?.stamp === stamp) { models.push(known.model); continue; }
      try {
        if (packed) {
          // Many programs name their files .bin, so those that are no model say nothing.
          if (!(tiny ? isPackFile(file) : isWhisperFile(file))) continue;
          const model = (tiny ? tinyModel : whisperModel)(name, file, size, mtimeMs);
          this.#known.set(file, { stamp, model });
          models.push(model);
          continue;
        }
        const facts = readGguf(file);
        const kind = facts['general.architecture'];
        const helper = vision ? readGguf(join(root, vision)) : {};
        const decision = decisionOf(facts);
        const pooling = decision ? 0 : poolingOf(facts);
        const embeds = pooling > 0 && pooling < RANK;
        // Without its second file it has no voice, and no other use.
        const voice = voiceOf(String(kind), helper);
        const reads = voice !== null;
        if (!reads && isPart(String(kind))) continue;
        const { audioIn, audioOut, vision: sees } = vision ? abilities(helper) : { audioIn: false, audioOut: false, vision: false };
        const transcribes = !decision && isTranscriber([facts, helper], name, { audioIn, audioOut });
        const chats = !embeds && !transcribes && !reads && (!decision || alsoWrites(decision));
        const model: LocalModel = {
          id: name.split(sep).join('/'), short: '', whisper: false, chats, transcribes, reads, ...(voice ? { voice } : {}), decides: decision !== '', decision, added: Math.floor(mtimeMs / 1000), file, visionFile: vision ? join(root, vision) : null, kind: String(kind ?? ''), pooling, embeds,
          name: String(facts['general.name'] ?? basename(name, '.gguf')),
          bytes: size + (vision ? statSync(join(root, vision)).size : 0),
          quant: quantOf(name), contextMax: Number(facts[`${kind}.context_length`] ?? 0),
          ...(embeds || reads || (decision && !chats) ? {} : { talk: talkOf(facts) ?? undefined }),
          audioIn, audioOut,
          vision: sees,
          // The LFM3 models that speak share a template with those that think, but always answer directly.
          thinking: chats && String(facts['tokenizer.chat_template'] ?? '').includes('enable_thinking') && !(kind === 'lfm3' && audioOut),
          licence: String(facts['general.license'] ?? ''),
          ...(Array.isArray(facts['general.languages']) ? { languages: facts['general.languages'].map(String).slice(0, 60) } : {}),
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
      if (!shorts[model.id]) this.book.setName(model.id, (shorts[model.id] = shortName(nameOf(model), model.quant, Object.values(shorts))));
      model.short = shorts[model.id]!;
    }
    return models;
  }

  /** An empty name brings back the automatic one. */
  rename(id: string, wanted: string) {
    const model = this.find(id);
    const others = this.models().filter((m) => m.id !== id);
    if (wanted.trim() && !tidy(wanted)) throw new Error('Other apps need a name with letters a to z or digits.');
    const short = tidy(wanted) || shortName(nameOf(model), model.quant, others.map((m) => m.short));
    const taken = others.find((m) => m.short === short);
    if (taken) throw new Error(`${taken.name} already has the name '${short}'.`);
    this.book.setName(id, short);
    this.changed('models');
  }

  find(id: string): LocalModel {
    const model = this.models().find((m) => m.id === id);
    if (!model) throw new Error('This model file is no longer in the model folder. Download it again under Find models.');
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

  /** Models that the engine can run. Hugging Face also lists GGUF files made for other programs. 'room' tells whether so many bytes fit this PC. */
  async search(query: string, kind?: Kind, { sort = 'downloads', room }: { sort?: 'downloads' | 'updated'; room?: (bytes: number) => boolean } = {}): Promise<Repo[]> {
    const lists = await Promise.all((kind && TASKS[kind].length ? TASKS[kind] : ['']).map(async (task) => {
      const url = new URL('/api/models', this.hub);
      url.search = new URLSearchParams([['filter', 'gguf'], ['search', query.trim()], ['sort', sort === 'updated' ? 'lastModified' : 'downloads'], ['limit', kind === 'voices' ? '1000' : kind === 'speech' || room ? '100' : kind ? '60' : '40'], ...(task ? [['pipeline_tag', task]] : []), ...(kind === 'decisions' ? [['filter', DECISION_TAG]] : []),
        ...['gguf', 'siblings', 'downloads', 'lastModified', 'pipeline_tag', 'tags'].map((field) => ['expand[]', field])] as string[][]).toString();
      return (await this.#json(url)) as Listed[];
    }));
    // Files with random weights, which engine developers use for their own tests.
    const useful = lists.flat().filter(({ id }) => /testing/i.test(query) || !/-for-testing\b/i.test(id))
      // The most popular voices are for other programs. They would fill the list before the first one that runs here.
      .filter((repo) => repo.pipeline_tag !== TASKS.voices[0] || (maySpeak(repo.gguf?.architecture) && repo.siblings?.some((f) => isVision(f.rfilename))));
    const rank = (repo: Listed) => (sort === 'updated' ? Date.parse(repo.lastModified ?? '') || 0 : (repo.downloads ?? 0));
    // Looking into files takes time, so only as many as can be shown.
    const found = useful.filter((repo) => !room || room(roughBytes(parametersOf(repo) ?? 0))).sort((a, b) => rank(b) - rank(a)).slice(0, 60);
    // Its files have another format, so the site does not list it with the others.
    const whisper = !kind || kind === 'speech' ? (await Promise.all([this.#whisper(query, kind), this.#tiny(query, kind)])).flat() : [];
    const suitable = await Promise.all(found.map((repo) => this.#suits(repo).catch(() => false)));
    return [...whisper, ...found.filter((_, i) => suitable[i]).slice(0, 40).map((repo) => {
      const { id, downloads = 0, pipeline_tag, tags, lastModified } = repo;
      const parameters = parametersOf(repo);
      const label = tags?.includes(DECISION_TAG) ? 'decisions' : kindOf(pipeline_tag);
      return { id, downloads, publisher: id.split('/')[0] ?? '', name: (id.split('/')[1] ?? id).replace(/[-_]GGUF$/i, ''), ...(label ? { kind: label } : {}), ...(parameters ? { parameters } : {}), ...(lastModified ? { updated: Date.parse(lastModified) } : {}) };
    })];
  }

  /** The page of Whisper, when the search is about it. */
  async #whisper(query: string, kind?: Kind): Promise<Repo[]> {
    const wanted = query.trim().toLowerCase();
    const fits = wanted ? `openai whisper ${WHISPER_PAGE}`.includes(wanted) || /\bwhisper\b/.test(wanted) : kind === 'speech';
    if (!fits) return [];
    const page = await this.#json(new URL(`/api/models/${WHISPER_PAGE}`, this.hub)).catch(() => null) as Listed | null;
    return page ? [{ id: WHISPER_PAGE, name: 'Whisper', publisher: 'OpenAI, whisper.cpp', downloads: page.downloads ?? 0, kind: 'speech', parameters: 37_800_000, ...(page.lastModified ? { updated: Date.parse(page.lastModified) } : {}) }] : [];
  }

  /** The page of TinyASR, in the same way. */
  async #tiny(query: string, kind?: Kind): Promise<Repo[]> {
    const wanted = query.trim().toLowerCase();
    if (wanted ? !`telegram tinyasr tiny asr ${TINY_PAGE}`.toLowerCase().includes(wanted) : kind !== 'speech') return [];
    const page = await this.#json(new URL(`/api/models/${TINY_PAGE}`, this.hub)).catch(() => null) as Listed | null;
    return page ? [{ id: TINY_PAGE, name: 'TinyASR', publisher: 'Telegram', downloads: page.downloads ?? 0, kind: 'speech', parameters: 63_000_000, ...(page.lastModified ? { updated: Date.parse(page.lastModified) } : {}) }] : [];
  }

  async #suits({ id, gguf, siblings = [], pipeline_tag: task, tags = [] }: Listed): Promise<boolean> {
    if (task === TASKS.voices[0]) {
      // Many programs have files of the same kind that only they can read, so both are looked into.
      const [main, sound] = [siblings.find((f) => /^[^/]+\.gguf$/.test(f.rfilename) && !isVision(f.rfilename)), siblings.find((f) => /^[^/]+\.gguf$/.test(f.rfilename) && isVision(f.rfilename))];
      return Boolean(gguf?.architecture && main && sound) && voiceOf(gguf!.architecture!, await this.#facts(id, sound!.rfilename, GLANCE)) !== null;
    }
    if (isForeign(task)) return false;
    const files = siblings.map((f) => f.rfilename).filter((n) => n.toLowerCase().endsWith('.gguf') && !n.includes('/') && !isPiece(n));
    const main = files.filter((n) => !isVision(n) && !isPatch(n));
    const helper = files.find(isVision);
    if (!main.length) return false;
    const speech = kindOf(task) === 'speech' && !tags.includes(DECISION_TAG);
    if (speech && !helper) return false;
    const kind = gguf?.architecture;
    // The site describes one file of the page, which can be a helper or a draft file. Then the main file is read.
    if (kind && !runs(kind) && !isPart(kind)) return false;
    const decision = tags.includes(DECISION_TAG);
    if (!kind || isPart(kind) || !task || decision) {
      const facts = await this.#facts(id, main.find((n) => !/mtp|draft|dflash|assistant/i.test(n)) ?? main[0]!, GLANCE);
      if (!canUse(facts) || (!helper && has(facts, 'automatic-speech-recognition'))) return false;
    }
    if (!speech) return true;
    const ears = await this.#facts(id, helper!, GLANCE);
    return helperRuns(ears) && abilities(ears).audioIn;
  }

  /** What a file on the site says about itself. Remembered, because it does not change while the app is open. */
  #facts(repo: string, path: string, kilobytes = 256): Promise<Record<string, unknown>> {
    const url = this.#fileUrl(repo, path);
    const name = `${kilobytes} ${url.href}`;
    const known = this.#remote.get(name);
    if (known) return known;
    // One lost connection must not hide a model.
    const facts = readRemoteGguf(url, kilobytes).catch(() => readRemoteGguf(url, kilobytes));
    this.#remote.set(name, facts);
    facts.catch(() => this.#remote.delete(name));
    return facts;
  }

  #fileUrl(repo: string, path: string) {
    return new URL(`/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`, this.hub);
  }

  /** The files of a page that the engine can run. */
  async repoFiles(repo: string): Promise<RepoFiles> {
    if (!/^\w[\w.-]*\/\w[\w.-]*$/.test(repo)) throw new Error('This isn’t a Hugging Face model name.');
    const [tree, page] = await Promise.all([
      this.#json(new URL(`/api/models/${repo}/tree/main${repo === TINY_PAGE ? '/models' : ''}`, this.hub)) as Promise<{ path: string; size: number; lfs?: { oid: string } }[]>,
      this.#json(new URL(`/api/models/${repo}`, this.hub)).catch(() => null) as Promise<Listed | null>,
    ]);
    if (repo === WHISPER_PAGE) {
      const files = tree.filter((f) => f.lfs && isOffered(f.path)).map((f) => ({ path: f.path, quant: versionOf(f.path), bytes: f.size, sha256: f.lfs!.oid }));
      return { files: files.sort((a, b) => a.bytes - b.bytes), helper: null, transcribes: true, reads: false };
    }
    if (repo === TINY_PAGE) {
      const files = tree.filter((f) => f.lfs && isPack(f.path)).map((f) => ({ path: f.path, quant: packName(f.path), bytes: f.size, sha256: f.lfs!.oid }));
      return { files: files.sort((a, b) => a.quant.localeCompare(b.quant)), helper: null, transcribes: true, reads: false, tiny: true };
    }
    const all: RepoFile[] = tree
      .filter((f) => f.path.toLowerCase().endsWith('.gguf') && f.lfs && !isPiece(f.path))
      .map((f) => ({ path: f.path, quant: quantOf(f.path) || basename(f.path, '.gguf'), bytes: f.size, sha256: f.lfs!.oid }))
      .sort((a, b) => a.bytes - b.bytes);
    const voiced = all.filter((f) => !isVision(f.path));
    const sound = all.find((f) => isVision(f.path));
    if (sound && voiced.length && page?.pipeline_tag === TASKS.voices[0]) {
      const reads = voiceOf(page!.gguf?.architecture ?? '', await this.#facts(repo, sound.path)) !== null;
      return { files: reads ? voiced : [], helper: reads ? { ...sound, vision: false, audioIn: false, audioOut: true } : null, transcribes: false, reads };
    }
    // Files that differ only in compression are the same model, so one of each is read.
    const stem = (path: string) => path.slice(0, path.length - '.gguf'.length - quantOf(path).length);
    const main = all.filter((f) => !isVision(f.path) && !isPatch(f.path));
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
    const can = helper ?? { audioIn: true, audioOut: false };
    const isSpeech = kindOf(page?.pipeline_tag) === 'speech' && !page?.tags?.includes(DECISION_TAG);
    // Without its second file such a model hears nothing, so the two always go together.
    const transcribes = files.length > 0 && (isTranscriber([...facts.values(), seen], files[0]!.path, can) || (isSpeech && can.audioIn && !can.audioOut));
    return { files: (transcribes || isSpeech) && !helper?.audioIn ? [] : files, helper, transcribes, reads: false };
  }

  downloads(): Download[] {
    return [...this.#downloads.values()].map(({ control: _, ...download }) => download);
  }

  async download(repo: string, path: string, withHelper: boolean) {
    const id = `${repo}/${path}`;
    const running = this.#downloads.get(id);
    if ((running && running.state !== 'failed' && running.state !== 'done') || this.#asking.has(id)) return;
    // Hugging Face is asked first. Another press in the meantime must not begin the same download again.
    this.#asking.add(id);
    const { files, helper, transcribes, reads } = await this.repoFiles(repo).finally(() => this.#asking.delete(id));
    const file = files.find((f) => f.path === path);
    if (!file) throw new Error('This file can’t run here, or is no longer on Hugging Face.');
    const wanted = (withHelper || transcribes || reads) && helper ? [helper, file] : [file];
    const entry = {
      id, name: `${repo === WHISPER_PAGE ? 'Whisper' : repo.split('/')[1]?.replace(/[-_]GGUF$/i, '')} ${file.quant}`, repo, file: path, withHelper,
      modelId: `${repo.split('/')[1]}/${basename(path)}`, done: 0, speed: 0,
      total: wanted.reduce((sum, f) => sum + f.bytes, 0), state: 'downloading' as Download['state'], control: new AbortController(),
    };
    this.#downloads.set(id, entry);
    this.changed('downloads');
    // Runs in the background. Progress and errors arrive as events.
    void this.#fetchAll(repo, wanted, entry).then(
      () => { entry.state = 'done'; this.#ended(entry, 'done'); this.changed('models'); this.changed('downloads'); },
      (error) => {
        this.#ended(entry, entry.control.signal.aborted ? 'cancelled' : 'failed', message(error));
        if (entry.control.signal.aborted) { if (this.#downloads.get(id) === entry) this.#downloads.delete(id); }
        else this.#downloads.set(id, { ...entry, state: 'failed', error: message(error) } as typeof entry);
        this.changed('downloads');
      },
    );
  }

  /** Written down for the page of the downloads. When the app closes, a download only pauses. */
  /** Several files from anywhere as one download, such as a model for images with its text encoder. */
  downloadSet({ id, name, repo, file, modelId }: Pick<Download, 'id' | 'name' | 'repo' | 'file' | 'modelId'>, files: { url: URL; target: string; bytes: number; sha256: string }[], done: () => void) {
    const running = this.#downloads.get(id);
    if (running && running.state !== 'failed' && running.state !== 'done') return;
    const entry = { id, name, repo, file, withHelper: false, modelId, done: 0, speed: 0, total: files.reduce((sum, f) => sum + f.bytes, 0), state: 'downloading' as Download['state'], control: new AbortController() };
    this.#downloads.set(id, entry);
    this.changed('downloads');
    void this.#fetchSet(files, entry).then(
      () => { entry.state = 'done'; this.#ended(entry, 'done'); done(); this.changed('downloads'); },
      (error) => {
        this.#ended(entry, entry.control.signal.aborted ? 'cancelled' : 'failed', message(error));
        if (entry.control.signal.aborted) { if (this.#downloads.get(id) === entry) this.#downloads.delete(id); }
        else this.#downloads.set(id, { ...entry, state: 'failed', error: message(error) } as typeof entry);
        this.changed('downloads');
      },
    );
  }

  #ended({ name, repo, file, withHelper, modelId, total }: Download, state: PastDownload['state'], error = '') {
    if (this.#closing) return;
    this.book.addDownload?.({ name, repo, file, withHelper, modelId, bytes: total, state, at: Date.now(), ...(state === 'failed' ? { error } : {}) });
  }
  #closing = false;

  cancel(id: string) {
    const entry = this.#downloads.get(id);
    entry?.control.abort();
    if (entry?.state === 'failed' || entry?.state === 'done') { this.#downloads.delete(id); this.changed('downloads'); }
  }

  close() {
    this.#closing = true;
    this.#downloads.forEach((d) => d.control.abort());
  }

  #fetchAll(repo: string, files: RepoFile[], entry: Download & { control: AbortController }) {
    const folder = join(this.folder(), repo.split('/')[1]!);
    mkdirSync(folder, { recursive: true });
    return this.#fetchSet(files.map((f) => ({ url: this.#fileUrl(repo, f.path), target: join(folder, basename(f.path)), bytes: f.bytes, sha256: f.sha256 })), entry);
  }
  async #fetchSet(files: { url: URL; target: string; bytes: number; sha256: string }[], entry: Download & { control: AbortController }) {
    const folder = dirname(files[0]!.target);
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
    // The pieces of a file are joined at the end, which takes its size a second time.
    const here = (target: string) => readdirSync(dirname(target)).filter((n) => n.startsWith(`${basename(target)}.part`)).reduce((sum, n) => sum + statSync(join(dirname(target), n)).size, 0);
    const missing = files.filter((f) => !existsSync(f.target));
    const need = missing.reduce((sum, f) => sum + f.bytes - here(f.target), 0) + Math.max(0, ...missing.map((f) => f.bytes));
    const free = this.space(folder);
    if (need > free) throw new Error(`There isn’t enough room on ${folder.slice(0, 2)}. The download needs ${gigabytes(need)} GB for a moment, and ${gigabytes(free)} GB is free. Make room, or choose a smaller size.`);
    for (const { url, target, ...file } of files) {
      if (existsSync(target) && !existsSync(`${target}.base`) && statSync(target).size === file.bytes) { progress(file.bytes, true); continue; }
      await fetchFile({ url, target, bytes: file.bytes, sha256: file.sha256, site: 'Hugging Face', connections: this.connections, signal: entry.control.signal, progress,
        checking: () => { entry.state = 'checking'; this.changed('downloads'); } });
      entry.state = 'downloading';
    }
  }

  async #json(url: URL) {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(unreachable);
    if (!response.ok) throw new Error(`Hugging Face isn’t working right now (error ${response.status}). Try again later.`);
    // The answer itself can be slow or break off too.
    return response.json().catch(unreachable);
  }
}

function unreachable(error: Error): never {
  throw new Error(error.name === 'TimeoutError' ? 'Hugging Face took too long to answer. Try again.' : 'Can’t reach Hugging Face. Check your internet connection.');
}
