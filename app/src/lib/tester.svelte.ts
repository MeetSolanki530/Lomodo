import { Answer } from './answer.ts';
import type { App } from './app.svelte.ts';
import { toWav } from './audio.ts';
import type { ApiRequest, Backend, Model } from './backend/types.ts';
import { type Endpoint, type EndpointId, can } from './endpoints.ts';
import { picked, picksFor, requestFor, trialsFor, turn, type Switch, type Trial } from './trials.ts';

export type Shown = Pick<Answer, 'thinking' | 'text' | 'tools' | 'raw' | 'first' | 'events' | 'error'> & { status: number; ms: number; sound: string };
const pretty = (body: object) => JSON.stringify(body, null, 2);

/** Sends one request and tells how far its answer is, until it is complete. */
export async function exchange(backend: Backend, request: ApiRequest, signal: AbortSignal, show: (shown: Shown) => void): Promise<Answer> {
  const began = performance.now();
  const passed = () => performance.now() - began;
  const got = await backend.tryApi(request, signal);
  const reader = new Answer(got.type.startsWith('text/event-stream'), passed);
  const tell = (sound = '') => {
    const { thinking, text, tools, raw, first, events, error } = reader;
    show({ thinking, text, tools: [...tools], raw, first, events, error, status: got.status, ms: passed(), sound });
  };
  if (got.type.startsWith('audio/')) { tell(URL.createObjectURL(await new Response(got.body).blob())); return reader; }
  const decoder = new TextDecoder();
  try {
    for await (const chunk of got.body as unknown as AsyncIterable<Uint8Array>) { reader.add(decoder.decode(chunk, { stream: true })); tell(); }
  } catch (error) { if (!signal.aborted) throw error; }
  reader.end();
  const sound = reader.sound;
  tell(sound ? URL.createObjectURL(toWav(sound, reader.rate)) : '');
  return reader;
}

/** The live test of the API page: the requests as the reader changed them, and the answer to the last one. */
export class Tester {
  /** What the reader changed, for each call. */
  bodies = $state<Partial<Record<EndpointId, string>>>({});
  ids = $state<Partial<Record<EndpointId, string>>>({});
  #trials = $state<Partial<Record<EndpointId, Trial>>>({});
  #lastResponse = $state('');
  #lastFile = $state('');
  #lastRun = $state('');
  answer = $state.raw<Shown | null>(null);
  failure = $state('');
  running = $state<AbortController | null>(null);

  constructor(readonly app: App) {}

  /** The short name of the model, for the examples. */
  get name() { return this.app.model?.short ?? this.app.models[0]?.short ?? 'model-name'; }

  /** The model for a call: the loaded one if it can do this, or another on this PC, which the request then loads. */
  modelFor(call: Endpoint): Model | null {
    const { model, usable, models, settings } = this.app;
    if (usable && can(call.need, model)) return model;
    return (settings?.autoLoad && call.need && models.find((m) => can(call.need, m))) || null;
  }
  /** The model for images that the request names, or else the loaded one or the first. */
  drawsFor(call: Endpoint) {
    const all = this.app.imageModels.filter((m) => !m.missing);
    const named = this.bodies[call.id] === undefined ? undefined : this.parsed(call)?.model;
    return all.find((m) => m.short === named) ?? all.find((m) => m.id === this.app.drawing.loaded?.id) ?? all[0] ?? null;
  }
  #nameFor(call: Endpoint) { if (call.need === 'draws') return (this.bodies[call.id] === undefined ? this.drawsFor(call) : this.app.imageModels.find((m) => !m.missing))?.short ?? 'image-model'; return (this.modelFor(call) ?? this.app.models.find((m) => call.need && can(call.need, m)))?.short ?? this.name; }

  trialOf(call: Endpoint) { return this.#trials[call.id] ?? trialsFor(call.id, this.modelFor(call) ?? this.app.model)[0]; }
  bodyOf(call: Endpoint) { return this.bodies[call.id] ?? (call.body ? pretty(this.#plain(call)!) : ''); }
  idOf(call: Endpoint) { return this.ids[call.id] ?? (call.id === 'model' ? this.name : call.id === 'runAgent' ? this.app.studio.agents[0]?.name ?? '' : call.path.startsWith('/runs/') ? this.#lastRun || (this.app.studio.runs[0]?.id ?? '') : call.id === 'file' || call.id === 'removeFile' ? this.#lastFile
    : call.path.startsWith('/characters/') ? this.app.characters[0]?.short ?? '' : call.path.startsWith('/skills/') ? this.app.skills.find((s) => s.on && !s.problem)?.name ?? '' : call.path.startsWith('/agents/') ? this.app.studio.agents[0]?.name ?? '' : call.path.startsWith('/responses/') ? this.#lastResponse : ''); }
  #plain(call: Endpoint) {
    const trial = this.trialOf(call);
    return trial ? requestFor(call.id, trial, this.#nameFor(call)) : call.body?.(this.#nameFor(call));
  }
  parsed(call: Endpoint): Record<string, unknown> {
    try { return JSON.parse(this.bodyOf(call)); } catch { return this.#plain(call) as Record<string, unknown>; }
  }
  choose(call: Endpoint, trial: Trial) {
    this.#trials[call.id] = trial;
    this.bodies[call.id] = pretty(requestFor(call.id, trial, this.#nameFor(call), this.parsed(call)));
  }
  /** Lists beside the request. They belong to the model that the request names, which the reader may have changed. */
  picksOf(call: Endpoint) {
    const named = this.app.models.find((m) => m.short === this.parsed(call)?.model);
    return picksFor(call.id, named ?? this.modelFor(call), this.app.models);
  }
  pick(call: Endpoint, field: string, value: string) { this.bodies[call.id] = pretty(picked(field, value, this.parsed(call))); }
  flip(call: Endpoint, what: Switch, on: boolean) { this.bodies[call.id] = pretty(turn(call.id, what, this.parsed(call), on)); }

  /** Shows the answer while it arrives. */
  async send(call: Endpoint) {
    const control = new AbortController();
    this.running = control;
    this.clear();
    try {
      const reader = await exchange(this.app.backend, { method: call.method, path: `/v1${call.path.replace(':id', encodeURIComponent(this.idOf(call).trim()))}`, body: call.body && this.bodyOf(call) }, control.signal, (shown) => { if (this.running === control) this.answer = shown; });
      if (call.id === 'responses') this.#lastResponse = /"id":\s*"(resp_[\w-]+)"/.exec(reader.raw)?.[1] ?? this.#lastResponse;
      if (call.id === 'runAgent') this.#lastRun = /"id":\s*"(run_\w+)"/.exec(reader.raw)?.[1] ?? this.#lastRun;
      if (call.id === 'upload') this.#lastFile = /"id":\s*"(file-\w+)"/.exec(reader.raw)?.[1] ?? this.#lastFile;
    } catch (error) {
      if (!control.signal.aborted) this.failure = error instanceof Error ? error.message : String(error);
    } finally {
      if (this.running === control) this.running = null;
    }
  }
  clear() {
    if (this.answer?.sound) URL.revokeObjectURL(this.answer.sound);
    this.answer = null;
    this.failure = '';
  }
  /** Another call is opened. The rest of the old answer must not appear there. */
  close() {
    this.running?.abort();
    this.running = null;
    this.clear();
  }
}
