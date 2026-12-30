import type { App } from './app.svelte.ts';
import type { Model } from './backend/types.ts';
import { type EndpointId, type Need, can, groups, question } from './endpoints.ts';
import type { Body } from './examples.ts';
import { type Setup, type Turn, bodyFor, broken, said, setup, withFiles } from './playground.ts';
import { strings } from './strings.ts';
import { type Shown, exchange } from './tester.svelte.ts';

export type Tab = 'chat' | 'characters' | 'agents' | 'speech' | 'embeddings' | 'decisions' | 'calls';
export const tabs: Tab[] = ['chat', 'characters', 'agents', 'speech', 'embeddings', 'decisions', 'calls'];
/** The others are under More. */
export const FIRST_TABS = 4;
/** An answer of the model with how it came. */
export type Heard = Turn & Partial<Shown>;
/** Shows how an endpoint is called. Empty where the settings cannot be read. */
export interface Request { id: Exclude<EndpointId, 'realtime'>; body: Body }

/** A conversation with a model or an agent, where everything can be set. */
export class Talk {
  setup = $state<Setup>(setup());
  turns = $state<Heard[]>([]);
  running = $state<AbortController | null>(null);
  failure = $state('');
  draft = $state('');
  images = $state<string[]>([]);
  sounds = $state<string[]>([]);

  /** Agents and characters bring their own settings. */
  readonly agents: boolean;
  constructor(readonly app: App, readonly kind: 'chat' | 'agents' | 'characters') { this.agents = kind !== 'chat'; }

  readonly models = $derived.by(() => (this.kind === 'characters' ? this.app.characters.map((c) => ({ id: `character/${c.short}`, name: c.name })) : this.agents ? this.app.studio.agents.map((a) => ({ id: `agent/${a.name}`, name: a.name })) : this.app.models.filter((m) => m.chats).map((m) => ({ id: m.short, name: m.name }))));
  /** The chosen one, or what is loaded, or the first. */
  readonly name = $derived(this.models.some((m) => m.id === this.setup.model) ? this.setup.model : this.models.find((m) => m.id === this.app.model?.short)?.id ?? this.models[0]?.id ?? '');
  /** What answers in the end. For an agent it is the model of that agent. */
  readonly model = $derived.by<Model | null>(() => {
    if (!this.agents) return this.app.models.find((m) => m.short === this.name) ?? null;
    const agent = this.kind === 'characters' ? this.app.characters.find((c) => `character/${c.short}` === this.name) : this.app.studio.agents.find((a) => `agent/${a.name}` === this.name);
    return this.app.models.find((m) => m.id === agent?.model) ?? this.app.model ?? null;
  });
  readonly wrong = $derived(broken(this.setup));
  /** The model called functions, and their results come next. */
  readonly waits = $derived((this.turns.at(-1)?.calls.length ?? 0) > 0);

  #setup(): Setup { return { ...($state.snapshot(this.setup) as Setup), model: this.name, ...(this.agents ? { effort: '', temperature: null, longest: null, tools: null, schema: null, skills: [] } : {}) }; }
  #turns(): Turn[] { return ($state.snapshot(this.turns) as Heard[]).filter((t) => t.role === 'user' || t.text || t.calls.length); }

  /** The request that the conversation stands for now, with files in place of long data. */
  readonly request = $derived.by<Request | null>(() => {
    if (this.wrong) return null;
    const open: Turn[] = this.draft.trim() || this.images.length || this.sounds.length ? [said(this.draft, { images: [...this.images], sounds: [...this.sounds] })] : [];
    const all = this.#turns();
    // After an answer the code shows the request that brought it.
    const asked = open.length ? [...all, ...open] : all.at(-1)?.role === 'assistant' && !this.waits ? all.slice(0, -1) : all;
    const s = this.#setup();
    return bodyFor(s, withFiles(asked.length ? asked : [said(this.kind === 'characters' ? this.app.characters.find((c) => `character/${c.short}` === this.name)?.starters[0] ?? strings.agents.sampleQuestion : this.agents ? strings.agents.sampleQuestion : question)], s.form)) as Request;
  });

  add() {
    if (this.running || this.wrong || !this.name) return;
    if (this.waits) { for (const call of this.turns.at(-1)!.calls) call.result ??= ''; return this.send(); }
    if (!this.draft.trim() && !this.images.length && !this.sounds.length) return;
    this.turns.push(said(this.draft.trim(), { images: $state.snapshot(this.images), sounds: $state.snapshot(this.sounds) }));
    this.draft = '';
    this.images = [];
    this.sounds = [];
    return this.send();
  }
  async send() {
    const control = new AbortController();
    const s = this.#setup();
    const { id, body } = bodyFor(s, this.#turns());
    const { path } = groups.flatMap((g) => g.endpoints).find((e) => e.id === id)!;
    this.running = control;
    this.failure = '';
    this.turns.push(said('', { role: 'assistant' }));
    const turn = this.turns.at(-1)!;
    try {
      await exchange(this.app.backend, { method: 'POST', path: `/v1${path}`, body: JSON.stringify(body) }, control.signal, (shown) => Object.assign(turn, shown, { calls: s.tools === null ? [] : shown.tools.map((t) => ({ ...t, result: null })) }));
    } catch (error) {
      if (!control.signal.aborted) this.failure = error instanceof Error ? error.message : String(error);
    } finally {
      if (this.running === control) this.running = null;
    }
  }
  /** Asks once more, for example with other settings. */
  again() {
    if (this.running) return;
    while (this.turns.at(-1)?.role === 'assistant') this.turns.pop();
    if (this.turns.length) void this.send();
  }
  clear() { this.stop(); this.turns = []; this.failure = ''; }
  stop() { this.running?.abort(); this.running = null; }
}

/** A page with one request and its answer. */
export class Once {
  answer = $state.raw<Shown | null>(null);
  failure = $state('');
  running = $state<AbortController | null>(null);
  constructor(readonly app: App) {}

  /** The models that can do it, and the one that will. */
  models(need: Need) { return this.app.models.filter((m) => can(need, m)); }
  pick(need: Need, wanted: string) { const all = this.models(need); return all.find((m) => m.short === wanted) ?? all.find((m) => m.id === this.app.model?.id) ?? all[0] ?? null; }

  async send(path: string, body: Body) {
    this.close();
    const control = new AbortController();
    this.running = control;
    try { await exchange(this.app.backend, { method: 'POST', path: `/v1${path}`, body: JSON.stringify(body) }, control.signal, (shown) => { if (this.running === control) this.answer = shown; }); }
    catch (error) { if (!control.signal.aborted) this.failure = error instanceof Error ? error.message : String(error); }
    finally { if (this.running === control) this.running = null; }
  }
  close() {
    this.running?.abort();
    this.running = null;
    if (this.answer?.sound) URL.revokeObjectURL(this.answer.sound);
    this.answer = null;
    this.failure = '';
  }
}
