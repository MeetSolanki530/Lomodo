import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createWriteStream, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { constants, cpus, freemem, setPriority, totalmem } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import type { Embeddings, Endpoint, Settings, Status } from '../src/lib/backend/types.ts';
import { WORKING_ROOM, fitOf, memoryGb } from '../src/lib/format.ts';
import type { Gateway, Reason } from './gateway.ts';
import { LAST_TOKEN, RANK, type LocalModel } from './library.ts';
import { SAMPLE } from './sample.ts';
import { languageOf, spoken } from './spoken.ts';
import { runs } from './supported.ts';

const run = promisify(execFile);
/** Settings the engine only reads when it starts. */
const launchKeys = ['context', 'idleMinutes', 'thinkTokens'] as const;

/** RAM that stays free for Windows and other programs when a model is loaded. */
const RESERVE = 1024 ** 3;
/** With less free RAM than this for three seconds, the model is unloaded before Windows starts to hang. */
const DANGER = 512 * 1024 ** 2;
/** Longest text for an embedding model, in tokens. More takes much memory, and long texts are found less well. */
const LONGEST_TEXT = 8192;

/** Runs one llama-server process for the model in use. Loading another model always unloads the first. */
export class Engine {
  status: Status = {
    state: 'stopped', modelId: null, address: '', device: '', memoryUsed: 0, memoryTotal: 0, ramUsed: 0, ramTotal: totalmem(), gpuLoad: 0, cpuLoad: 0, engine: '', voices: [], stale: false,
  };
  #child: ChildProcess | null = null;
  #launched: Settings | null = null;
  #turn = 0;
  #measuring: Promise<void> | null = null;
  /** Starting and ending an engine happen one after another, so two can never run at once. */
  #line: Promise<unknown> = Promise.resolve();
  #low = 0;
  #closed = false;
  /** Replaced in tests. */
  freeMemory = freemem;
  #cpu = cpuTimes();
  /** Answers being written now. */
  active = 0;
  readonly #pidFile: string;

  constructor(readonly root: () => string, dataFolder: string, readonly logFile: string, readonly settings: () => Settings, readonly gateway: Gateway, readonly changed: () => void) {
    this.#pidFile = join(dataFolder, 'engine.pid');
    this.#set({ address: this.address() });
  }

  /** Known only after the engine is installed. */
  get #command(): string[] {
    return process.env.ENGINE_COMMAND ? JSON.parse(process.env.ENGINE_COMMAND) : [join(this.root(), 'llama', 'llama-server.exe')];
  }

  address() {
    return `http://127.0.0.1:${this.settings().port}`;
  }

  async start() {
    await this.#clearLeftover();
    const engine = await run(this.#command[0]!, [...this.#command.slice(1), '--version'], { env: this.#env(), windowsHide: true }).then(
      ({ stdout, stderr }) => {
        const found = /version: (\S+) \(build (\d+)/.exec(stdout + stderr);
        return found ? `llama.cpp ${found[1]} (b${found[2]})` : '';
      }, () => '');
    if (this.#closed) return;
    this.#set({ engine });
    // Other apps get an answer from the start. A busy port is reported when a model is loaded.
    const { port, network } = this.settings();
    await this.gateway.listen(port, network).catch(() => {});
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
      const { stdout } = process.env.GPU_INFO ? { stdout: process.env.GPU_INFO } : await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,utilization.gpu', '--format=csv,noheader,nounits'], { windowsHide: true });
      const [name = '', total, used, load] = stdout.trim().split('\n')[0]!.split(', ');
      const next = { device: name.replace(/^NVIDIA (GeForce )?/, '').replace(/ Laptop GPU$/, ''), memoryTotal: Number(total) * 1024 ** 2, memoryUsed: Number(used) * 1024 ** 2, gpuLoad: Number(load) || 0 };
      Object.assign(change, next);
    } catch { /* No NVIDIA card or driver: the GPU display stays hidden. */ }
    this.#set(change);
  }

  /** Called every second. Protects the PC when RAM runs out, whichever program used it. */
  async guard() {
    this.#low = this.#child && this.freeMemory() < DANGER ? this.#low + 1 : 0;
    if (this.#low < 3) return;
    this.#low = 0;
    await this.stop('The model was unloaded, because this PC was almost out of memory. Close other programs, then load it again.');
  }

  async load(model: LocalModel) {
    const { memoryTotal, ramTotal, setup } = this.status;
    if (setup) throw new Error('The engine is not installed yet.');
    if (model.kind && !runs(model.kind)) throw new Error(`${model.name} is made for another program and cannot run here.`);
    if (model.pooling === RANK) throw new Error(`${model.name} only sorts search results, which this app cannot use yet.`);
    // Known before anything changes, so the model in use stays loaded.
    if (fitOf(model.bytes, memoryTotal, ramTotal) === 'none') throw new Error(`${model.name} needs more memory than this PC has.`);
    const turn = ++this.#turn;
    const started = await this.#inLine(async () => {
      await this.#end();
      return turn === this.#turn ? this.#launch(model, turn) : null;
    });
    if (started) await this.#ready(model, turn, started);
  }

  #inLine<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#line.then(work);
    this.#line = next.catch(() => {});
    return next;
  }

  /** What does not fit in the free GPU memory goes to RAM, and must leave room for Windows. */
  #checkRoom(model: LocalModel) {
    const gpuFree = Math.max(0, this.status.memoryTotal - this.status.memoryUsed);
    const inRam = Math.max(0, model.bytes + WORKING_ROOM - gpuFree);
    const free = this.freeMemory();
    if (inRam && inRam + RESERVE > free) {
      throw new Error(`Not enough free memory for ${model.name}. It needs about ${memoryGb(inRam + RESERVE)} GB of free RAM, and ${memoryGb(free)} GB is free. Close other programs, or choose a smaller model.`);
    }
  }

  async #launch(model: LocalModel, turn: number) {
    const settings = this.settings();
    this.#launched = settings;
    this.#set({ state: 'loading', modelId: model.id, address: this.address(), error: undefined, stale: false });
    try {
      this.#checkRoom(model);
      await this.gateway.listen(settings.port, settings.network);
      this.gateway.release({ code: 'model_loading', message: `${model.name} is still loading. Try again in a moment.` });
    } catch (error) {
      this.#launched = null;
      this.gateway.release(why((error as Error).message));
      this.#set({ state: 'failed', modelId: null, error: (error as Error).message });
      throw error;
    }
    // The engine is private: only the gateway and this app know its port and key.
    const inner = { url: `http://127.0.0.1:${await freePort()}`, key: randomBytes(24).toString('hex') };
    if (turn !== this.#turn) return null;
    const args = ['-m', model.file, ...(model.visionFile ? ['--mmproj', model.visionFile] : []), '--alias', model.short,
      '--host', '127.0.0.1', '--port', new URL(inner.url).port,
      '--cors-origins', 'localhost', ...(settings.idleMinutes ? ['--sleep-idle-seconds', String(settings.idleMinutes * 60)] : [])];
    // Measured on a 4 GB card (step0/results/options.json): 70% faster than the engine's own 1 GB margin.
    args.push('--fit-target', '256');
    if (model.embeds) {
      const longest = Math.min(model.contextMax || LONGEST_TEXT, settings.context, LONGEST_TEXT);
      // Models that read left to right take a long text in steps, and need memory for each text.
      // The others must read a text in one step. They need no such memory, so four at once are twice as fast.
      if (model.pooling === LAST_TOKEN) args.push('--embeddings', '-c', String(longest), '--parallel', '1');
      else args.push('--embeddings', '-c', String(longest * 4), '-b', String(longest), '-ub', String(longest), '--parallel', '4');
    } else args.push('-c', String(settings.context), '--parallel', '1');
    // The engine asks for this with Qwen. Without it, text in small images is misread.
    if (model.visionFile && /^qwen/i.test(model.kind)) args.push('--image-min-tokens', '1024');
    // Some models can think without end about a simple question.
    // Models that speak and cannot think need it off, or live voice starts its turns wrongly (docs of llama.cpp and Liquid AI).
    if (model.embeds) { /* It writes no answers. */ }
    else if (model.audioOut && !model.thinking) args.push('--reasoning', 'off');
    else if (settings.thinkTokens) args.push('--reasoning-budget', String(settings.thinkTokens));
    // The key travels in the environment, because other programs can read a command line.
    const child = spawn(this.#command[0]!, [...this.#command.slice(1), ...args], { env: { ...this.#env(), LLAMA_API_KEY: inner.key }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.#child = child;
    if (child.pid) {
      writeFileSync(this.#pidFile, String(child.pid));
      // Windows and the programs in use go first, so the PC stays responsive during long answers.
      try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* It already ended. */ }
    }
    const log: string[] = [];
    const file = createWriteStream(this.logFile);
    const keep = (data: Buffer) => { file.write(data); log.push(...data.toString().split(/\r?\n/).filter(Boolean)); log.splice(0, log.length - 60); };
    child.stdout!.on('data', keep);
    child.stderr!.on('data', keep);
    const ended = new Promise<never>((_, reject) => {
      const fail = (reason: string) => {
        if (this.#child === child) {
          this.#child = null;
          this.#launched = null;
          this.gateway.release(why(reason));
          rmSync(this.#pidFile, { force: true });
          this.#set({ state: 'failed', modelId: null, voices: [], error: reason });
        }
        reject(new Error(reason));
      };
      child.once('error', (error) => fail(`The engine could not start: ${error.message}`));
      child.once('exit', () => { file.end(); fail(explain(log)); });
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
    const props = model.audioOut
      ? await fetch(`${inner.url}/props`, { headers: { Authorization: `Bearer ${inner.key}` } }).then((r) => r.json()).catch(() => ({}))
      : {};
    if (turn !== this.#turn) return;
    const voices: string[] = Array.isArray(props.voices) ? props.voices.map((v: string | { id: string }) => (typeof v === 'string' ? v : v.id)) : [];
    this.gateway.target = { ...inner, id: model.id, voices, hears: model.audioIn, speaks: model.audioOut, embeds: model.embeds };
    this.#set({ state: 'running', voices });
    await this.measure();
  }

  /** With a reason, the app shows why the model is gone. */
  async stop(reason?: string) {
    const turn = ++this.#turn;
    await this.#inLine(() => this.#end());
    if (!reason || turn !== this.#turn) return;
    this.gateway.release(why(reason));
    this.#set({ state: 'failed', error: reason });
  }

  async #end() {
    const child = this.#child;
    this.#child = null;
    this.gateway.release();
    if (child && child.exitCode === null) {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await gone;
    }
    rmSync(this.#pidFile, { force: true });
    this.#launched = null;
    this.#set({ state: 'stopped', modelId: null, voices: [], stale: false, error: undefined, address: this.address() });
    // A reading that began earlier still counts the old model.
    await this.#measuring;
    await this.measure();
  }

  close() {
    this.#closed = true;
    this.#child?.kill();
    void this.gateway.close();
  }

  /** Moves the public API first, so a busy port is refused before anything is saved. */
  async moveApi({ port, network }: Settings) {
    await this.gateway.listen(port, network);
  }

  settingsChanged() {
    const now = this.settings();
    this.#set({ address: this.address(), stale: this.#launched !== null && launchKeys.some((k) => this.#launched![k] !== now[k]) });
  }

  chat(body: string, signal: AbortSignal) {
    const inner = this.gateway.target;
    if (!inner) throw new Error('Load a model first.');
    return fetch(`${inner.url}/v1/chat/completions`, {
      method: 'POST', body, signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inner.key}` },
    });
  }

  /** Speech for the app itself, with the voice chosen in the settings. */
  speak(input: string, signal: AbortSignal) {
    const inner = this.gateway.target;
    if (!inner) throw new Error('Load a model first.');
    const { voice } = this.settings();
    const lang = languageOf(input);
    return fetch(`${inner.url}/v1/audio/speech`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${inner.key}` },
      body: JSON.stringify({ input: spoken(input), ...(lang ? { lang } : {}), ...(inner.voices.includes(voice) ? { voice } : {}) }),
    });
  }

  /** Speech to text for the app itself. */
  async transcribe(sound: Buffer<ArrayBuffer>, signal: AbortSignal): Promise<string> {
    if (!this.gateway.target?.hears) throw new Error('Load a model that hears speech first.');
    const form = new FormData();
    form.append('file', new Blob([sound], { type: 'audio/wav' }), 'speech.wav');
    return ((await (await this.gateway.transcribe(form, signal)).json()) as { text: string }).text;
  }

  /** Numbers for the app itself. */
  async embed(texts: string[]): Promise<Embeddings> {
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
  async tryApi(endpoint: Endpoint): Promise<string> {
    if (this.status.state !== 'running') throw new Error('Load a model first.');
    if (endpoint === 'speech' || endpoint === 'transcription') return this.#trySound(endpoint);
    const text = 'Say hello in one short sentence.';
    const model = this.status.modelId;
    const [path, body] = {
      chat: ['chat/completions', { model, messages: [{ role: 'user', content: text }] }],
      responses: ['responses', { model, input: text }],
      models: ['models', null],
      embeddings: ['embeddings', { model, input: text }],
    }[endpoint] as [string, object | null];
    const response = await fetch(`${this.address()}/v1/${path}`, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(60_000), ...(body ? { body: JSON.stringify(endpoint === 'embeddings' ? body : { ...body, chat_template_kwargs: { enable_thinking: false } }) } : {}),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.settings().key}` },
    });
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error?.message ?? `The API answered with status ${response.status}.`);
    if (endpoint === 'models') return answer.data.map((m: { id: string }) => m.id).join('\n');
    if (endpoint === 'embeddings') {
      const numbers: number[] = answer.data[0].embedding;
      return `${numbers.length} numbers: ${numbers.slice(0, 5).map((n) => n.toFixed(4)).join(', ')}, …`;
    }
    if (endpoint === 'chat') return answer.choices[0].message.content;
    return answer.output.filter((o: { type: string }) => o.type === 'message')
      .flatMap((o: { content: { text?: string }[] }) => o.content.map((c) => c.text ?? '')).join('');
  }

  /** Speaks a sentence, and for speech to text reads that sentence back. */
  async #trySound(endpoint: 'speech' | 'transcription'): Promise<string> {
    const signal = AbortSignal.timeout(60_000);
    const headers = { Authorization: `Bearer ${this.settings().key}` };
    const check = async (response: Response) => {
      if (response.ok) return response;
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error?.message ?? `The API answered with status ${response.status}.`);
    };
    let sound = SAMPLE;
    if (this.gateway.target?.speaks) {
      const speech = await check(await fetch(`${this.address()}/v1/audio/speech`, {
        method: 'POST', signal, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ input: 'Hello from my own PC.', voice: 'alloy' }),
      }));
      sound = Buffer.from(await speech.arrayBuffer());
    }
    if (endpoint === 'speech') return `WAV file, ${((sound.length - 44) / sound.readUInt32LE(28)).toFixed(1)} seconds`;
    const form = new FormData();
    form.append('model', this.status.modelId ?? '');
    form.append('file', new Blob([sound], { type: 'audio/wav' }), 'speech.wav');
    const heard = await check(await fetch(`${this.address()}/v1/audio/transcriptions`, { method: 'POST', signal, headers, body: form }));
    return (await heard.json()).text;
  }

  #env() {
    return { ...process.env, PATH: `${join(this.root(), 'llama')};${join(this.root(), 'cudart')};${process.env.PATH ?? process.env.Path}` };
  }

  #set(change: Partial<Status>) {
    this.status = { ...this.status, ...change };
    this.changed();
  }

  /** Ends an engine that a crashed session left running. */
  async #clearLeftover() {
    if (!existsSync(this.#pidFile)) return;
    const pid = Number(readFileSync(this.#pidFile, 'utf8'));
    rmSync(this.#pidFile, { force: true });
    const { stdout } = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']).catch(() => ({ stdout: '' }));
    if (!pid || !stdout.toLowerCase().includes('llama-server.exe')) return;
    try { process.kill(pid); } catch { /* It closed by itself in the meantime. */ }
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function cpuTimes() {
  const all = cpus().map((c) => c.times);
  const sum = (pick: (t: (typeof all)[number]) => number) => all.reduce((n, t) => n + pick(t), 0);
  return { idle: sum((t) => t.idle), total: sum((t) => t.user + t.nice + t.sys + t.idle + t.irq) };
}

/** What other apps are told when a model could not be loaded or had to go. */
const why = (message: string): Reason => ({ code: /memory/i.test(message) ? 'out_of_memory' : 'model_failed', message });

export function explain(log: string[]): string {
  const all = log.join('\n');
  if (/out of memory|failed to allocate|unable to allocate/i.test(all)) return 'There was not enough memory. Choose a smaller model or a shorter context length.';
  const last = log.filter((line) => /error|failed/i.test(line)).at(-1) ?? log.at(-1);
  return `The engine stopped. ${last ?? 'It gave no reason.'}`;
}
