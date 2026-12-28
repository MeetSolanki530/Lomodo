import { Answer } from './answer.ts';
import type { App } from './app.svelte.ts';
import { toWav } from './audio.ts';
import type { Endpoint, EndpointId } from './endpoints.ts';
import { requestFor, trialsFor, turn, type Switch, type Trial } from './trials.ts';

type Shown = Pick<Answer, 'thinking' | 'text' | 'tools' | 'raw' | 'first' | 'events' | 'error'> & { status: number; ms: number; sound: string };
const pretty = (body: object) => JSON.stringify(body, null, 2);

/** The live test of the API page: the requests as the reader changed them, and the answer to the last one. */
export class Tester {
  /** What the reader changed, for each call. */
  bodies = $state<Partial<Record<EndpointId, string>>>({});
  ids = $state<Partial<Record<EndpointId, string>>>({});
  #trials = $state<Partial<Record<EndpointId, Trial>>>({});
  #lastResponse = $state('');
  #lastFile = $state('');
  answer = $state.raw<Shown | null>(null);
  failure = $state('');
  running = $state<AbortController | null>(null);

  constructor(readonly app: App) {}

  /** The short name of the model, for the examples. */
  get name() { return this.app.model?.short ?? this.app.models[0]?.short ?? 'model-name'; }

  trialOf(call: Endpoint) { return this.#trials[call.id] ?? trialsFor(call.id, this.app.model)[0]; }
  bodyOf(call: Endpoint) { return this.bodies[call.id] ?? (call.body ? pretty(this.#plain(call)!) : ''); }
  idOf(call: Endpoint) { return this.ids[call.id] ?? (call.id === 'model' ? this.name : call.id === 'file' || call.id === 'removeFile' ? this.#lastFile : this.#lastResponse); }
  #plain(call: Endpoint) {
    const trial = this.trialOf(call);
    return trial ? requestFor(call.id, trial, this.name) : call.body?.(this.name);
  }
  parsed(call: Endpoint): Record<string, unknown> {
    try { return JSON.parse(this.bodyOf(call)); } catch { return this.#plain(call) as Record<string, unknown>; }
  }
  choose(call: Endpoint, trial: Trial) {
    this.#trials[call.id] = trial;
    this.bodies[call.id] = pretty(requestFor(call.id, trial, this.name, this.parsed(call)));
  }
  flip(call: Endpoint, what: Switch, on: boolean) { this.bodies[call.id] = pretty(turn(call.id, what, this.parsed(call), on)); }

  /** Shows the answer while it arrives. */
  async send(call: Endpoint) {
    const control = new AbortController();
    this.running = control;
    this.clear();
    const began = performance.now();
    const passed = () => performance.now() - began;
    try {
      const got = await this.app.backend.tryApi({ method: call.method, path: `/v1${call.path.replace(':id', encodeURIComponent(this.idOf(call).trim()))}`, body: call.body && this.bodyOf(call) }, control.signal);
      const reader = new Answer(got.type.startsWith('text/event-stream'), passed);
      const show = (sound = '') => {
        const { thinking, text, tools, raw, first, events, error } = reader;
        if (this.running === control) this.answer = { thinking, text, tools: [...tools], raw, first, events, error, status: got.status, ms: passed(), sound };
      };
      if (got.type.startsWith('audio/')) return show(URL.createObjectURL(await new Response(got.body).blob()));
      const decoder = new TextDecoder();
      try {
        for await (const chunk of got.body as unknown as AsyncIterable<Uint8Array>) { reader.add(decoder.decode(chunk, { stream: true })); show(); }
      } catch (error) { if (!control.signal.aborted) throw error; }
      reader.end();
      const sound = reader.sound;
      show(sound ? URL.createObjectURL(toWav(sound, reader.rate)) : '');
      if (call.id === 'responses') this.#lastResponse = /"id":\s*"(resp_[\w-]+)"/.exec(reader.raw)?.[1] ?? this.#lastResponse;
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
