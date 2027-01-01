import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createWriteStream, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { constants, cpus, freemem, setPriority, totalmem } from 'node:os';
import { join, relative } from 'node:path';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import type { ApiRequest, Decisions, Embeddings, EngineProgram, LogLine, Settings, Status } from '../../src/lib/backend/types.ts';
import { engineLines, isChatter, layersIn } from '../log.ts';
import { WORKING_ROOM, fitOf, memoryGb } from '../../src/lib/format.ts';
import { RESERVE, roomFor } from '../../src/lib/room.ts';
import { program } from '../api/decode.ts';
import { type Gateway, why } from '../api/gateway.ts';
import { LAST_TOKEN, RANK, type LocalModel } from '../models/library.ts';
import { WHISPER } from './builds.ts';
import { commonFolder } from '../models/tiny.ts';
import { SAMPLE, samplePicture } from './sample.ts';
import { freePort } from './port.ts';
import { VoiceEngine } from './voice.ts';
import { languageOf, spoken } from '../api/spoken.ts';
import { inOneStep, runs } from '../models/supported.ts';

const run = promisify(execFile);
/** Settings the engine only reads when it starts. */
const launchKeys = ['context', 'thinkTokens', 'runOn'] as const;

/** With less free RAM than this for three seconds, the model is unloaded before Windows starts to hang. */
const DANGER = 512 * 1024 ** 2;
/** Longest text for an embedding model, in tokens. More takes much memory, and long texts are found less well. */
const LONGEST_TEXT = 8192;
/** The same for decision models that read everything in one step. d1 cuts what is longer. */
const LONGEST_CASE = 16_384;

/** Runs one engine process for the model in use: llama.cpp, or whisper.cpp for its own models. Loading another model always unloads the first. */
export class Engine {
  status: Status = {
    state: 'stopped', modelId: null, resting: null, address: '', device: '', memoryUsed: 0, memoryTotal: 0, ramUsed: 0, ramTotal: totalmem(), gpuLoad: 0, cpuLoad: 0, engine: '', voices: [], levels: [], stale: false, context: 0,
  };
  #child: ChildProcess | null = null;
  /** Where the layers of the model are: on the graphics card, and all. Whisper says nothing about it. */
  #layers: [number, number] | undefined;
  #onCpu = false;
  #launched: Settings | null = null;
  #turn = 0;
  #measuring: Promise<void> | null = null;
  /** Starting and ending an engine happen one after another, so two can never run at once. */
  #line: Promise<unknown> = Promise.resolve();
  #low = 0;
  /** The model that is being loaded, for others that want the same one. */
  #coming: { id: string; done: Promise<void> } | null = null;
  /** After an emergency no request may load a model for a minute, or the PC would run full again. */
  #restUntil = 0;
  #closed = false;
  /** A model that stays although nobody uses it. */
  keeps: (id: string) => boolean = () => false;
  /** Why the model in use may not leave for this one now. Empty when it may. */
  held: (id?: string) => string = () => '';
  /** Replaced in tests. */
  freeMemory = freemem;
  #cpu = cpuTimes();
  /** Answers being written now. */
  active = 0;
  readonly #pidFile: string;

  /** Hears each line that the engine writes. */
  said: (text: string, level: LogLine['level']) => void = () => {};

  /** Reads texts aloud, beside the model in use. */
  readonly voice: VoiceEngine;

  constructor(readonly root: () => string, dataFolder: string, readonly logFile: string, readonly settings: () => Settings, readonly gateway: Gateway, readonly changed: () => void) {
    this.#pidFile = join(dataFolder, 'engine.pid');
    this.voice = new VoiceEngine({
      command: () => this.#command, env: () => this.#env(),
      freeCard: async () => { await this.measure(); return this.status.state === 'loading' || this.settings().runOn === 'cpu' ? 0 : Math.max(0, this.status.memoryTotal - this.status.memoryUsed); },
      said: (text, level) => this.said(text, level), changed: () => this.changed(), idle: () => this.settings().idleMinutes * 60_000 || Infinity,
    }, dataFolder);
    this.#set({ address: this.address() });
  }

  /** Known only after the engine is installed. */
  get #command(): string[] {
    return process.env.ENGINE_COMMAND ? JSON.parse(process.env.ENGINE_COMMAND) : [join(this.root(), 'llama', 'llama-server.exe')];
  }

  /** It finds the files that calculate in the folder it is started in. */
  get #whisper(): { command: string[]; folder?: string } {
    return process.env.ENGINE_COMMAND ? { command: this.#command } : { command: [join(this.root(), 'whisper', 'whisper-server.exe')], folder: join(this.root(), 'llama') };
  }

  address() {
    return `http://127.0.0.1:${this.settings().port}`;
  }

  async start() {
    const engine = await run(this.#command[0]!, [...this.#command.slice(1), '--version'], { env: this.#env(), windowsHide: true }).then(
      ({ stdout, stderr }) => {
        const found = /version: (\S+) \(build (\d+)/.exec(stdout + stderr);
        return found ? `llama.cpp ${found[1]} (b${found[2]}), whisper.cpp ${WHISPER.version}` : '';
      }, () => '');
    if (this.#closed) return;
    this.#set({ engine });
    // Other apps get an answer from the start. A busy port is reported when a model is loaded.
    const { port, network } = this.settings();
    await this.gateway.listen(port, network).catch(() => {});
    this.#set({});
    await this.measure();
  }

  /** Shows how far the engine download is. */
  report(setup: Status['setup']) {
    this.#set({ setup });
  }

  /** Load and memory of the whole PC, by every program. */
  measure(): Promise<void> {
    return (this.#measuring ??= this.#measure().finally(() => (this.#measuring = null)));
  }

  async #measure() {
    const now = cpuTimes();
    const passed = now.total - this.#cpu.total;
    const change: Partial<Status> = { ramUsed: totalmem() - this.freeMemory() };
    if (passed > 0) change.cpuLoad = Math.round(100 * (1 - (now.idle - this.#cpu.idle) / passed));
    this.#cpu = now;
    try {
      const { stdout } = process.env.GPU_INFO ? { stdout: process.env.GPU_INFO } : await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true });
      const [name = '', total, used, load, heat] = stdout.trim().split('\n')[0]!.split(', ');
      const next = { device: name.replace(/^NVIDIA (GeForce )?/, '').replace(/ Laptop GPU$/, ''), memoryTotal: Number(total) * 1024 ** 2, memoryUsed: Number(used) * 1024 ** 2, gpuLoad: Number(load) || 0, gpuHeat: Math.round(Number(heat)) || undefined };
      Object.assign(change, next);
    } catch { /* No NVIDIA card or driver: the GPU display stays hidden. */ }
    this.#set(change);
  }

  /** The programs that run now. */
  programs(models: Pick<LocalModel, 'id' | 'name' | 'whisper' | 'tiny'>[]): Omit<EngineProgram, 'card' | 'ram'>[] {
    const find = (id: string | null) => models.find((m) => m.id === id);
    const [main, voice] = [this.#child?.pid, this.voice.pid];
    return [
      ...(main ? [{ pid: main, program: find(this.status.modelId)?.tiny ? 'tiny' as const : find(this.status.modelId)?.whisper ? 'whisper' as const : 'llama' as const, name: find(this.status.modelId)?.name ?? '', use: 'model' as const }] : []),
      ...(voice ? [{ pid: voice, program: 'llama' as const, name: find(this.voice.status.modelId)?.name ?? '', use: 'voice' as const }] : []),
    ];
  }

  /** Called every second. Protects the PC when RAM runs out, whichever program used it. */
  async guard() {
    const { idleMinutes } = this.settings();
    const { turns, busy, target } = this.gateway;
    if (busy || this.active) turns.last = Date.now();
    else if (target && idleMinutes && Date.now() - turns.last > idleMinutes * 60_000 && !this.keeps(target.id)) return this.#rest(target.id);
    const low = this.freeMemory() < DANGER;
    await this.voice.guard(low);
    this.#low = this.#child && low ? this.#low + 1 : 0;
    if (this.#low < 3) return;
    this.#low = 0;
    this.#restUntil = Date.now() + 60_000;
    await this.stop('The model was unloaded, because this PC was almost out of memory. Close other programs, then load it again.');
  }

  /** Unloads a model that nobody uses. It is remembered, and the next one who needs it wakes it. */
  async #rest(id: string) {
    ++this.#turn;
    await this.#inLine(() => this.#end(id));
  }

  /** Unloads this model and makes another one the chosen one, which comes with the next message. */
  async leave(id: string, next: string | null) {
    // One that is still on its way is stopped there, and not loaded to the end first.
    if (this.gateway.target?.id !== id && this.#coming?.id !== id) return;
    ++this.#turn;
    await this.#inLine(() => this.#end(next));
  }

  /** For a request of another app. Joins a load that has begun, and never cuts one off. */
  async bring(model: LocalModel) {
    while (this.#coming && this.#coming.id !== model.id) await this.#coming.done.catch(() => {});
    if (this.#coming) return this.#coming.done;
    if (this.gateway.target?.id === model.id) return;
    if (Date.now() < this.#restUntil) throw new Error('This PC was almost out of memory a moment ago, so no model is loaded for a minute.');
    await this.load(model);
  }

  /** Makes a model the chosen one before it is loaded. */
  rest(id: string) {
    if (this.gateway.target || this.#coming) return;
    this.gateway.resting = id;
    this.#set({ resting: id });
  }

  async load(model: LocalModel) {
    const held = this.gateway.target?.id !== model.id && this.held(model.id);
    if (held) throw new Error(held);
    const coming = { id: model.id, done: this.#load(model) };
    this.#coming = coming;
    try { await coming.done; } finally { if (this.#coming === coming) this.#coming = null; }
  }

  async #load(model: LocalModel) {
    const { memoryTotal, ramTotal, setup } = this.status;
    if (setup) throw new Error('The engine isn’t installed yet.');
    if (model.reads) throw new Error(`${model.name} only reads texts aloud. It starts by itself on the page Text to speech, beside the model in use.`);
    if (model.kind && !runs(model.kind)) throw new Error(`${model.name} is made for another program and can’t run here.`);
    if (model.pooling === RANK) throw new Error(`${model.name} only sorts search results, which this app can’t use yet.`);
    const { runOn } = this.settings();
    // Known before anything changes, so the model in use stays loaded.
    if (runOn === 'gpu' && !memoryTotal) throw new Error('This PC has no graphics card that Lomodo can use. Choose Automatic under Settings, Running a model.');
    if (fitOf(model.bytes, memoryTotal, ramTotal, roomFor(model, this.settings().context)) === 'none') throw new Error(`${model.name} needs more memory than this PC has.${this.#shorter(model, (room) => fitOf(model.bytes, memoryTotal, ramTotal, room) !== 'none')}`);
    const turn = ++this.#turn;
    const started = await this.#inLine(async () => {
      // A resting model stays the chosen one until the next one loads.
      await this.#end(this.gateway.resting);
      if (turn !== this.#turn) return null;
      // The model in use comes first.
      if (this.voice.status.place === 'gpu' && runOn !== 'cpu') { await this.voice.leaveCard(); await this.measure(); }
      return this.#launch(model, turn, runOn === 'cpu');
    });
    if (!started) return;
    await this.#ready(model, turn, started).catch(async (error) => {
      if (!(error as { again?: boolean }).again || turn !== this.#turn) throw error;
      // The graphics card refused, for example because another program filled it. The processor always works.
      const second = await this.#inLine(async () => (turn === this.#turn ? this.#launch(model, turn, true) : null));
      if (!second) return;
      await this.#ready(model, turn, second);
      if (turn === this.#turn && !model.whisper) this.#set({ onlyCpu: true });
    });
  }

  #inLine<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#line.then(work);
    this.#line = next.catch(() => {});
    return next;
  }

  /** Bytes that do not fit in the free memory of the graphics card. */
  #besideCard(model: LocalModel, room: number, onCpu: boolean) { return Math.max(0, model.bytes + room - (onCpu ? 0 : Math.max(0, this.status.memoryTotal - this.status.memoryUsed))); }
  /** What does not fit in the free GPU memory goes to RAM, and must leave room for Windows. */
  #checkRoom(model: LocalModel, onCpu: boolean) {
    const free = this.freeMemory();
    const inRam = (room: number) => this.#besideCard(model, room, onCpu);
    const need = inRam(roomFor(model, this.settings().context));
    if (need && need + RESERVE > free) {
      throw new Error(`Not enough free memory for ${model.name}. It needs about ${memoryGb(need + RESERVE)} GB of free RAM, and ${memoryGb(free)} GB is free. Close other programs, or choose a smaller model.${this.#shorter(model, (room) => { const less = inRam(room); return !less || less + RESERVE <= free; })}`);
    }
  }
  /** Says so when only the length of the context is too much. */
  #shorter(model: LocalModel, fits: (room: number) => boolean): string {
    const { context } = this.settings();
    const works = [32768, 16384, 8192, 4096].find((n) => n < context && fits(roomFor(model, n)));
    return works ? ` With a context length of ${works / 1024}K tokens in Settings it fits.` : '';
  }

  /** Whisper goes to the graphics card as a whole, or not at all. */
  #whisperArgs(model: LocalModel, inner: { url: string; key: string }, onCpu: boolean) {
    return ['-m', openable(model.file, this.#whisper.folder), '--host', '127.0.0.1', '--port', new URL(inner.url).port, '--request-path', `/${inner.key}`,
      '-l', 'auto', '-nlp', '-t', String(Math.max(1, Math.min(8, Math.floor(cpus().length / 2)))), ...(onCpu ? ['-ng'] : [])];
  }

  /** TinyASR runs in the helper of the app. It finds the other packs beside this one by itself. */
  #tinyArgs(model: LocalModel, inner: { url: string; key: string }) {
    const common = commonFolder();
    if (!common || !program()) throw new Error('The part of Lomodo that runs TinyASR is missing. Install Lomodo again.');
    return ['--hear', new URL(inner.url).port, inner.key, common, model.file];
  }

  async #launch(model: LocalModel, turn: number, onCpu = false) {
    const settings = this.settings();
    this.#launched = settings;
    this.gateway.resting = null;
    this.#set({ state: 'loading', modelId: model.id, resting: null, address: this.address(), error: undefined, stale: false, onlyCpu: false, runs: undefined });
    try {
      this.#checkRoom(model, onCpu || !!model.tiny);
      await this.gateway.listen(settings.port, settings.network);
      this.gateway.release({ code: 'model_loading', message: `${model.name} is still loading. Try again in a moment.` });
      return await this.#begin(model, turn, settings, onCpu);
    } catch (error) {
      // Whatever goes wrong up to here ends the loading, with its reason. Otherwise the page would show it as loading for ever.
      const child = this.#child;
      this.#child = null;
      child?.kill();
      this.#launched = null;
      this.gateway.release(why((error as Error).message));
      this.#set({ state: 'failed', modelId: null, error: (error as Error).message });
      throw error;
    }
  }

  /** Starts the program that fits the model. */
  async #begin(model: LocalModel, turn: number, settings: Settings, onCpu: boolean) {
    // The engine is private: only the gateway and this app know its port and key.
    const inner = { url: `http://127.0.0.1:${await freePort()}`, key: randomBytes(24).toString('hex') };
    if (turn !== this.#turn) return null;
    const cpuOnly = onCpu || model.bytes + WORKING_ROOM > this.status.memoryTotal - this.status.memoryUsed;
    if (model.tiny) return this.#run({ command: [program()] }, this.#tinyArgs(model, inner), { ...inner, url: `${inner.url}/${inner.key}` }, false, true);
    if (model.whisper) {
      const args = this.#whisperArgs(model, inner, cpuOnly);
      // It has no key, so its address holds one.
      return this.#run(this.#whisper, args, { ...inner, url: `${inner.url}/${inner.key}` }, !cpuOnly && settings.runOn !== 'gpu', cpuOnly);
    }
    const args = ['-m', model.file, ...(model.visionFile ? ['--mmproj', model.visionFile] : []), '--alias', model.short,
      '--host', '127.0.0.1', '--port', new URL(inner.url).port,
      '--cors-origins', 'localhost'];
    // Measured on a 4 GB card (tests/real/options.mjs): 70% faster than the engine's own 1 GB margin.
    args.push('--fit-target', '256');
    // Only then it says how many layers are on the graphics card.
    args.push('-lv', '4');
    if (model.embeds) {
      const longest = Math.min(model.contextMax || LONGEST_TEXT, settings.context, LONGEST_TEXT);
      // Models that read left to right take a long text in steps, and need memory for each text.
      // The others must read a text in one step. They need no such memory, so four at once are twice as fast.
      if (model.pooling === LAST_TOKEN) args.push('--embeddings', '-c', String(longest), '--parallel', '1');
      else args.push('--embeddings', '-c', String(longest * 4), '-b', String(longest), '-ub', String(longest), '--parallel', '4');
    } else if (inOneStep(model.decision)) {
      const longest = String(Math.min(model.contextMax || LONGEST_CASE, settings.context, LONGEST_CASE));
      args.push('-c', longest, '-b', longest, '-ub', longest, '--parallel', '1');
    } else args.push('-c', String(settings.context), '--parallel', '1');
    // The engine asks for this with Qwen. Without it, text in small images is misread.
    // After a crash of the graphics driver the engine must not touch it at all.
    if (onCpu) args.push('--device', 'none');
    if (model.visionFile && /^qwen/i.test(model.kind)) args.push('--image-min-tokens', '1024');
    // Some models can think without end about a simple question.
    // Models that speak and cannot think need it off, or live voice starts its turns wrongly (docs of llama.cpp and Liquid AI).
    if (!model.chats && !model.transcribes) { /* It writes no answers. */ }
    else if (model.audioOut && !model.thinking) args.push('--reasoning', 'off');
    else if (settings.thinkTokens) args.push('--reasoning-budget', String(settings.thinkTokens));
    // Guesses the next words from what is in the chat already, and the model only checks them. The answers stay the same.
    // Measured with Gemma 4 E2B and LFM3 Omni 2B: 1 to 3% slower for new text, 22% faster for a corrected one, up to 80% for changed code.
    if (model.chats) args.push('--spec-type', 'ngram-simple');
    // Earlier chats go on faster when the engine remembers them. By itself it would take up to 8 GB for that.
    if (model.chats) args.push('--cache-ram', '1024');
    return this.#run({ command: this.#command }, args, inner, onCpu || settings.runOn === 'gpu' || !this.status.memoryTotal ? false : 'crash', onCpu);
  }

  /** With 'again', a failure at the start is not the end, because there is another way. */
  #run({ command, folder }: { command: string[]; folder?: string }, args: string[], inner: { url: string; key: string }, again: boolean | 'crash', onCpu = false) {
    // The key travels in the environment, because other programs can read a command line.
    const child = spawn(command[0]!, [...command.slice(1), ...args], { env: { ...this.#env(), LLAMA_API_KEY: inner.key, ...(onCpu ? { CUDA_VISIBLE_DEVICES: '-1' } : {}) }, cwd: folder, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.#child = child;
    if (child.pid) {
      writeFileSync(this.#pidFile, String(child.pid));
      // Windows and the programs in use go first, so the PC stays responsive during long answers.
      try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It already ended. */ }
    }
    const log: string[] = [];
    const file = createWriteStream(this.logFile);
    this.#layers = undefined;
    this.#onCpu = onCpu || !this.status.memoryTotal;
    const say = engineLines((text, level) => this.said(text, level), (line) => { this.#layers = layersIn(line) ?? this.#layers; });
    const keep = (data: Buffer) => { file.write(data); say(data.toString()); log.push(...data.toString().split(/\r?\n/).filter((line) => line && !isChatter(line))); log.splice(0, log.length - 60); };
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    const ended = new Promise<never>((_, reject) => {
      const fail = (reason: string, code: number | null = null) => {
        if (this.#child === child) {
          this.#child = null;
          rmSync(this.#pidFile, { force: true });
          if (this.status.state === 'loading' && (again === true || (again === 'crash' && crashed(code, log)))) return reject(Object.assign(new Error(reason), { again: true }));
          this.#launched = null;
          this.gateway.release(why(reason));
          this.#set({ state: 'failed', modelId: null, voices: [], levels: [], error: reason });
        }
        reject(new Error(reason));
      };
      child.once('error', (error) => fail(`The engine could not start: ${error.message}`));
      child.once('exit', (code) => { file.end(); fail(explain(log), code); });
    });
    ended.catch(() => {});
    return { inner, ended };
  }

  async #ready(model: LocalModel, turn: number, { inner, ended }: { inner: { url: string; key: string }; ended: Promise<never> }) {
    const ready = (async () => {
      while (turn === this.#turn) {
        const response = await fetch(`${inner.url}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
        if (response?.ok) return;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    })();
    // Unloading during a load ends this engine on purpose, so it is not an error.
    await Promise.race([ready, ended]).catch((error) => { if (turn === this.#turn) throw error; });
    if (turn !== this.#turn) return;
    const props = model.chats || model.audioOut
      ? await fetch(`${inner.url}/props`, { headers: { Authorization: `Bearer ${inner.key}` } }).then((r) => r.json()).catch(() => ({}))
      : {};
    if (turn !== this.#turn) return;
    const voices: string[] = model.audioOut && Array.isArray(props.voices) ? props.voices.map((v: string | { id: string }) => (typeof v === 'string' ? v : v.id)) : [];
    const levels: unknown = props.chat_template_caps?.reasoning_effort_levels;
    this.gateway.target = { ...inner, id: model.id, voices, hears: model.audioIn, speaks: model.audioOut, embeds: model.embeds, decides: model.decides, chats: model.chats, whisper: model.whisper, tiny: model.tiny };
    this.gateway.turns.last = Date.now();
    const asked = this.#launched?.context ?? 0;
    const [there, all] = this.#layers ?? [1, 1];
    const runs: Status['runs'] = { on: this.#onCpu || !there ? 'cpu' : there < all ? 'both' : 'cuda', ...(this.#layers ? { layers: this.#layers } : {}) };
    // The person wants all of it on the card. A part of it beside the card is much slower, and they would not know why.
    if (this.#launched?.runOn === 'gpu' && runs!.on !== 'cuda' && !model.tiny) {
      const reason = `${model.name} does not fit whole on the graphics card${this.#layers ? `: ${there} of its ${all} layers do` : ''}. Choose Automatic, a shorter context or a smaller model.`;
      await this.stop(reason);
      throw new Error(reason);
    }
    this.#set({ state: 'running', runs, voices, levels: Array.isArray(levels) ? levels.map(String) : [], context: Math.min(asked, model.contextMax || asked) });
    this.#freeCopy();
    await this.measure();
  }
  /**
   * The engine reads the file through RAM, and Windows leaves all of it there, also what the graphics card has now.
   * What the processor needs for its layers comes back by itself.
   */
  #freeCopy() {
    const file = !this.#onCpu && this.#layers && this.#child?.pid ? program() : '';
    if (file) spawn(file, ['--trim', String(this.#child!.pid)], { windowsHide: true, stdio: 'ignore' }).once('error', () => {});
  }

  /** With a reason, the app shows why the model is gone. */
  async stop(reason?: string) {
    const turn = ++this.#turn;
    await this.#inLine(() => this.#end());
    if (!reason || turn !== this.#turn) return;
    this.gateway.release(why(reason));
    this.#set({ state: 'failed', error: reason });
  }

  async #end(resting: string | null = null) {
    const child = this.#child;
    this.#child = null;
    this.gateway.release();
    this.gateway.resting = resting;
    if (child && child.exitCode === null) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    }
    rmSync(this.#pidFile, { force: true });
    this.#launched = null;
    // What is known about a resting model stays true.
    this.#set({ state: 'stopped', modelId: null, resting, ...(resting ? {} : { voices: [], levels: [] }), stale: false, error: undefined, address: this.address() });
    // A reading that began earlier still counts the old model.
    await this.#measuring;
    await this.measure();
  }

  close() {
    this.#closed = true;
    this.#child?.kill();
    this.voice.close();
    void this.gateway.close();
  }

  /** Moves the public API first, so a busy port is refused before anything is saved. */
  async moveApi({ port, network }: Settings) {
    await this.gateway.listen(port, network);
    this.#set({});
  }

  /** Other apps are refused, and learn why. */
  pause(on: boolean) {
    this.gateway.paused = on;
    this.#set({ paused: on });
  }

  settingsChanged() {
    const now = this.settings();
    this.#set({ address: this.address(), stale: this.#launched !== null && launchKeys.some((k) => this.#launched![k] !== now[k]) });
  }

  async #wake() {
    if (!this.gateway.target && this.gateway.resting) await this.gateway.wake();
  }

  /** Typed questions for the app itself. */
  async decide(body: Record<string, unknown>): Promise<Decisions> {
    await this.#wake();
    if (!this.gateway.target) throw new Error('Load a model first.');
    this.active++;
    const began = performance.now();
    try {
      const { answers, usage } = (await (await this.gateway.decide(body)).json()) as { answers: Decisions['answers']; usage: { input_tokens: number } };
      return { answers, tokens: usage.input_tokens, ms: performance.now() - began };
    } finally {
      this.active--;
    }
  }

  async chat(body: string, signal: AbortSignal) {
    await this.#wake();
    const inner = this.gateway.target;
    if (!inner) throw new Error('Load a model first.');
    return fetch(`${inner.url}/v1/chat/completions`, {
      method: 'POST', body, signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inner.key}` },
    });
  }

  /** Speech for the app itself, with the voice chosen in the settings. */
  /** 'live' is raw sound that comes while it is made, 16 bits and one channel. */
  async speak(input: string, signal: AbortSignal, { voice = this.settings().voice, live = false } = {}) {
    await this.#wake();
    const inner = this.gateway.target;
    if (!inner) throw new Error('Load a model first.');
    const lang = languageOf(input);
    return fetch(`${inner.url}/v1/audio/speech`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inner.key}` },
      body: JSON.stringify({ input: spoken(input), ...(lang ? { lang } : {}), ...(inner.voices.includes(voice) ? { voice } : {}), ...(live ? { response_format: 'pcm', stream_format: 'audio' } : {}) }),
    });
  }

  /** Speech to text for the app itself. */
  async transcribe(sound: Buffer<ArrayBuffer>, signal: AbortSignal, language = ''): Promise<string> {
    await this.#wake();
    if (!this.gateway.target?.hears) throw new Error('Load a model that hears speech first.');
    const form = new FormData();
    form.append('file', new Blob([sound], { type: 'audio/wav' }), 'speech.wav');
    if (language) form.append('language', language);
    return ((await (await this.gateway.transcribe(form, signal)).json()) as { text: string }).text;
  }

  /** Numbers for the app itself. */
  async embed(texts: string[]): Promise<Embeddings> {
    await this.#wake();
    if (!this.gateway.target) throw new Error('Load a model first.');
    this.active++;
    const began = performance.now();
    try {
      const answer = await this.gateway.embed({ input: texts });
      const { data, usage } = (await answer.json()) as { data: { embedding: number[] }[]; usage: { prompt_tokens: number } };
      return { vectors: data.map((d) => d.embedding), tokens: usage.prompt_tokens, ms: performance.now() - began };
    } finally {
      this.active--;
    }
  }

  /** The same request another app would send. */
  async tryApi({ method, path, body }: ApiRequest, signal = AbortSignal.timeout(180_000)): Promise<Response> {
    if (!/^\/v1\/[\w/.%-]+$/.test(path)) throw new Error('This isn’t an address of the API.');
    const headers: Record<string, string> = { Authorization: `Bearer ${this.settings().key}` };
    const parsed = () => { try { return JSON.parse(body ?? '{}'); } catch { throw new Error('The request isn’t valid JSON.'); } };
    if (path === '/v1/realtime') return talk(this.address().replace('http', 'ws') + path, headers, parsed().events, signal);
    let send: string | FormData | undefined = body;
    if (path === '/v1/audio/transcriptions' || (path === '/v1/files' && method === 'POST')) {
      send = new FormData();
      const { file, ...fields } = parsed();
      for (const [name, value] of Object.entries(fields)) send.append(name, String(value));
      // The reader's own recording, or a short sample.
      const own = typeof file === 'string' ? /^data:([\w./+-]+)[^,]*,(.*)$/s.exec(file) : null;
      send.append('file', new Blob([own ? Buffer.from(own[2]!, 'base64') : SAMPLE], { type: own?.[1] ?? 'audio/wav' }), 'speech.wav');
    } else if (path === '/v1/skills' && method === 'POST') {
      send = new FormData();
      send.append('files[]', new File(['---\nname: sample-skill\ndescription: Answers as a haiku. Use it to see how skills work.\n---\n\nAnswer every question with one haiku and nothing else.\n'], 'sample-skill/SKILL.md', { type: 'text/markdown' }));
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      // As for live voice, the reader sees a short word in place of the recording.
      send = body.replace(/"(data:audio\/wav;base64,)?SAMPLE"/g, (_, start = '') => `"${start}${SAMPLE.toString('base64')}"`).replace('"data:image/png;base64,PICTURE"', () => `"data:image/png;base64,${samplePicture().toString('base64')}"`);
    }
    return fetch(this.address() + path, { method, headers, body: send, signal })
      .catch((error: Error) => { throw signal.aborted ? error : new Error('The API didn’t answer. Another program may be using its port.'); });
  }

  #env() {
    return { ...process.env, PATH: `${join(this.root(), 'llama')};${join(this.root(), 'cudart')};${process.env.PATH ?? process.env.Path}` };
  }

  #set(change: Partial<Status>) {
    this.status = { ...this.status, ...change, serves: this.gateway.serves };
    this.changed();
  }

  /** Ends an engine that a crashed session left running. Before the first load, or it would end that one. */
  async clearLeftover() {
    for (const file of [this.#pidFile, this.voice.pidFile]) {
      if (!existsSync(file)) continue;
      const pid = Number(readFileSync(file, 'utf8'));
      rmSync(file, { force: true });
      const { stdout } = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']).catch(() => ({ stdout: '' }));
      if (!pid || !/(llama|whisper)-server\.exe/i.test(stdout)) continue;
      try { process.kill(pid); } catch { /* It closed by itself in the meantime. */ }
    }
  }
}

/** One turn over the WebSocket of live voice, as a stream of the events that come back. */
function talk(url: string, headers: Record<string, string>, events: unknown, signal: AbortSignal): Response {
  if (!Array.isArray(events)) throw new Error("Live voice needs a list of 'events' to send.");
  const socket = new WebSocket(url, { headers } as never);
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      let open = true;
      const end = () => { if (!open) return; open = false; stream.close(); socket.close(); };
      const put = (data: string) => { if (open) stream.enqueue(Buffer.from(`data: ${data}\n\n`)); };
      signal.addEventListener('abort', end, { once: true });
      socket.onopen = () => {
        // The reader sees SAMPLE in place of a long recording. The sound begins after the 44 bytes of the WAV header.
        for (const event of events) socket.send(JSON.stringify(event).replace('"audio":"SAMPLE"', () => `"audio":"${SAMPLE.toString('base64', 44)}"`));
      };
      socket.onmessage = ({ data }) => { put(String(data)); if (['response.done', 'error'].includes(JSON.parse(String(data)).type)) end(); };
      socket.onerror = () => { put('{"type":"error","error":{"message":"The connection was refused or lost."}}'); end(); };
      socket.onclose = end;
    },
    cancel() { socket.close(); },
  });
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

function cpuTimes() {
  const all = cpus().map((c) => c.times);
  const sum = (pick: (t: (typeof all)[number]) => number) => all.reduce((n, t) => n + pick(t), 0);
  return { idle: sum((t) => t.idle), total: sum((t) => t.user + t.nice + t.sys + t.idle + t.irq) };
}

/**
 * whisper.cpp cannot open a path with letters that the old Windows character set of this PC lacks, such as a user name in Chinese.
 * Seen from the folder it runs in, the path usually has none of them.
 */
export const openable = (file: string, folder = '') => (folder && /[^\x20-\x7e]/.test(file) ? relative(folder, file) : file);

/** Codes of Windows for a program that crashed, or the last words of the graphics driver. */
export const crashed = (code: number | null, log: string[]) => (code ?? 0) >= 0xc0000000 || (code ?? 0) < 0 || (Boolean(code) && /ggml[-_]cuda|CUDA error|nvml/i.test(log.slice(-8).join('\n')));

export function explain(log: string[]): string {
  const all = log.join('\n');
  if (/out of memory|failed to allocate|unable to allocate/i.test(all)) return 'There was not enough memory. Choose a smaller model or a shorter context length.';
  const last = log.filter((line) => /error|failed/i.test(line)).at(-1) ?? log.at(-1);
  return `The engine stopped. ${last ?? 'It gave no reason.'}`;
}
