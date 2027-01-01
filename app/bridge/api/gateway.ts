import { randomBytes, timingSafeEqual } from 'node:crypto';
import { type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from 'node:http';
import type { Duplex } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { LONGEST, isSilent, joinText, splitSpeech } from '../../src/lib/transcript.ts';
import { readWav, wavBytes } from '../../src/lib/wav.ts';
import { EventOrder, fromEngine, toEngine } from './anthropic.ts';
import { ResponseEvents, Unsupported, callsTool, chatRequest, customCalls, customNames, inTwoSteps, responsesRequest } from './openai.ts';
import type { AgentApi } from '../agents/api.ts';
import type { SkillApi } from './skills.ts';
import type { CharacterApi } from './characters.ts';
import type { PictureApi } from './pictures.ts';
import { ANTHROPIC_ERRORS, ApiError, refusal, refused } from './errors.ts';
import { join, refuse, sayBusy } from './live.ts';
import { json, parse, readAll, readJson } from './http.ts';
import { Files } from './files.ts';
import { readable, typeOf, withChatSound, withSound } from './sound.ts';
import { FORMATS, type Format, LANGUAGES, shape, write } from './whisper.ts';
import { WHISPER_NAME } from '../models/whisper.ts';
import { Turns } from './turns.ts';
import { isVoiceName, speech, voicesOf } from './speech.ts';
import type { VoiceEngine } from '../engine/voice.ts';
import type { LocalModel } from '../models/library.ts';
import { languageOf, spoken } from './spoken.ts';
import { type Say, spokenAnswer, spokenStream, voiceOf, withSpoken } from './voiced.ts';

export type Item = Record<string, unknown>;
export interface ApiResponse { id: string; output: Item[]; previous_response_id?: string | null }
/** Keeps finished responses, so that a later request can continue one. */
export interface ResponseLog {
  history(id: string): Item[] | null;
  response(id: string): ApiResponse | null;
  addResponse(input: Item[], response: ApiResponse): void;
  removeResponse(id: string): boolean;
}

/** An installed model, with the short name that other apps use. */
export interface Named {
  id: string; name: string; short: string;
  /** For the model list. */
  vision?: boolean; audioIn?: boolean; audioOut?: boolean; chats?: boolean; transcribes?: boolean; embeds?: boolean; decides?: boolean; whisper?: boolean; tiny?: boolean; reads?: boolean; added?: number;
}
/** Loads the model that a request names. */
export type Loader = (id: string) => Promise<void>;
export interface Target { id: string; url: string; key: string; voices: string[]; hears: boolean; speaks: boolean; embeds: boolean; decides: boolean; chats: boolean; whisper?: boolean; tiny?: boolean }
/** Why no model can answer now. Other apps get this as their error. */
export interface Reason { code: 'model_not_loaded' | 'model_loading' | 'model_busy' | 'out_of_memory' | 'model_failed'; message: string }
const NOTHING_LOADED: Reason = { code: 'model_not_loaded', message: 'No model is loaded. Load one in Lomodo, then try again.' };
/** Apps written for OpenAI send these names. Local models have their own voices. */
const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable', 'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];
const forAnthropic = (request: IncomingMessage) => Boolean(request.headers['anthropic-version']) || /^\/v1\/messages\b/.test(request.url ?? '');
/** Of the sound in one transcription, unpacked: more than four hours. */
const LONGEST_RECORDING = 512 * 1024 ** 2;
const localPage = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The public API. It checks the key, then passes requests to the engine, which listens on a private port.
 * It adds what the engine lacks: continuing an earlier response with previous_response_id.
 */
export class Gateway {
  /** The running engine, or null while no model is ready. */
  target: Target | null = null;
  #reason = NOTHING_LOADED;
  #server: Server | null = null;
  /** Live voice connections. The server no longer tracks these itself. */
  readonly #live = new Set<Duplex>();
  #at = '';
  /** Who uses the loaded model now. */
  readonly turns = new Turns();
  /** The model that was unloaded because nobody used it. The next request loads it again. */
  resting: string | null = null;
  wake: () => Promise<void> = async () => {};
  /** The agents, which are asked like a model or at their own address. */
  agents: AgentApi | null = null;
  /** Skills, which requests can name. */
  skills: SkillApi | null = null;
  /** Characters, which are asked like a model. */
  characters: CharacterApi | null = null;
  /** Images, from an engine of their own. */
  pictures: PictureApi | null = null;

  /** The model that reads aloud, in a process of its own. It never takes the place of the model in use. */
  voice: VoiceEngine | null = null;

  /** Refuses other apps. The app itself sends 'inside' with its own requests, for its agents and the dictation. */
  paused = false;
  readonly inside = randomBytes(16).toString('hex');
  /** Hears of each request when it is over: never what was in it. */
  noted: (what: { method: string; path: string; status: number; ms: number; model: string; error: string }) => void = () => {};
  readonly #facts = new WeakMap<ServerResponse, { model?: string; error?: string }>();

  /** 'loader' gives nothing while requests may not change the model. */
  constructor(readonly log: ResponseLog, readonly key: () => string, readonly installed: () => Named[] = () => [], readonly loader: () => Loader | null = () => null, readonly files: Files | null = null) {}

  /** The model is gone, but the address keeps answering, so other apps learn why. */
  release(reason = NOTHING_LOADED) {
    this.target = null;
    this.#reason = reason;
    for (const socket of this.#live) socket.destroy();
  }

  /** Somebody is waiting for an answer, or talks with the model. */
  get busy() { return this.turns.busy || this.#live.size > 0; }
  /** A call is open. */
  get talking() { return this.#live.size > 0; }

  /** The port is open and other apps are answered. */
  get serves() { return this.#at !== '' && !this.paused; }

  async listen(port: number, network: boolean) {
    const host = network ? '0.0.0.0' : '127.0.0.1';
    if (this.#at === `${host}:${port}`) return;
    // Open the new door before closing the old one, unless both use the same port.
    const old = this.#server;
    const samePort = this.#at.endsWith(`:${port}`);
    if (samePort) await this.#shut(old);
    const server = createServer((request, response) => { this.#note(request, response); void this.#handle(request, response); });
    server.on('upgrade', (request, socket, head) => void this.#upgrade(request, socket, head));
    await new Promise<void>((resolve, reject) => {
      server.once('error', (error: NodeJS.ErrnoException) => reject(
        ['EADDRINUSE', 'EACCES'].includes(error.code ?? '') ? new Error('Another program is using this port. Choose a different one on the API page.') : error));
      server.listen(port, host, resolve);
    });
    if (!samePort) await this.#shut(old);
    this.#server = server;
    this.#at = `${host}:${port}`;
  }

  async close() {
    const server = this.#server;
    this.#server = null;
    this.#at = '';
    this.release();
    await this.#shut(server);
  }

  async #shut(server: Server | null) {
    if (!server) return;
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeAllConnections();
    for (const socket of this.#live) socket.destroy();
    await closed;
  }

  #note(request: IncomingMessage, response: ServerResponse) {
    const began = Date.now();
    const facts: { model?: string; error?: string } = {};
    this.#facts.set(response, facts);
    response.once('close', () => this.noted({
      method: request.method ?? '', path: (request.url ?? '').split('?')[0]!, ms: Date.now() - began, model: facts.model ?? '',
      status: response.headersSent ? response.statusCode : 0, error: facts.error ?? (response.writableFinished ? '' : 'The other app closed the connection.'),
    }));
  }

  /** Refuses while the API is paused, but not the app itself. */
  #open(headers: IncomingMessage['headers']) {
    if (this.paused && headers['x-lomodo-inside'] !== this.inside) throw new ApiError(503, 'server_paused', 'The API is switched off in Lomodo. Switch it on at the top of the API page in Lomodo, or with the icon next to the clock.');
  }

  #allowed(headers: IncomingMessage['headers']) {
    const given = Buffer.from(String(headers['x-api-key'] ?? headers.authorization?.replace(/^Bearer\s+/i, '') ?? ''));
    const right = Buffer.from(this.key());
    return given.length === right.length && timingSafeEqual(given, right);
  }

  async #handle(request: IncomingMessage, response: ServerResponse) {
    try {
      const url = new URL(request.url ?? '/', 'http://gateway');
      const { pathname } = url;
      if (forAnthropic(request)) response.setHeader('request-id', `req_${randomBytes(12).toString('hex')}`);
      const { origin } = request.headers;
      if (origin) {
        if (!localPage.test(origin)) throw new ApiError(403, 'origin_not_allowed', 'Websites may not use this API.');
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
        if (request.method === 'OPTIONS') {
          response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': request.headers['access-control-request-headers'] ?? '' }).end();
          return;
        }
      }
      if (!pathname.startsWith('/v1/')) throw new ApiError(404, 'not_found', `There is nothing at ${pathname}. Addresses start with /v1/.`);
      if (!this.#allowed(request.headers)) throw new ApiError(401, 'invalid_api_key', 'The API key is missing or wrong.');
      this.#open(request.headers);
      const id = /^\/v1\/responses\/([\w-]+)$/.exec(pathname)?.[1];
      if (id) return this.#saved(request.method, id, response);
      if (pathname.startsWith('/v1/models') && request.method === 'GET') return await this.#models(pathname, response);
      if (/^\/v1\/files(\/|$)/.test(pathname) && this.files) return await this.files.handle(request, response, url);
      if (/^\/v1\/skills(\/|$)/.test(pathname) && this.skills) return await this.skills.handle(request, response, url, forAnthropic(request));
      if (/^\/v1\/(agents|runs)(\/|$)/.test(pathname) && this.agents) return await this.agents.handle(request, response, pathname);
      if (/^\/v1\/characters(\/|$)/.test(pathname) && this.characters) return await this.characters.handle(request, response, pathname);
      if (pathname === '/v1/audio/voices' && request.method === 'GET') return json(response, 200, voicesOf(this.#readers()));
      // A character is the persona and a usual model, so the request goes on with both.
      if (request.method === 'POST' && this.characters) await this.characters.play(request, pathname);
      const wanted = await wantedModel(request);
      this.#facts.get(response)!.model = wanted;
      const reader = pathname === '/v1/audio/speech' && request.method === 'POST' ? this.#readerFor(wanted) : undefined;
      if (reader && this.voice) return await this.#read(request, response, reader);
      if (/^\/v1\/images(\/|$)/.test(pathname) && this.pictures) { this.#facts.get(response)!.model = await this.pictures.handle(request, response, pathname); return; }
      if (this.pictures?.knows(wanted)) throw new ApiError(400, 'chat_not_supported', `'${wanted}' only makes images. Use /v1/images/generations.`, 'model');
      if (this.#find(wanted)?.reads) throw new ApiError(400, 'chat_not_supported', `'${wanted}' only reads texts aloud. Use /v1/audio/speech.`, 'model');
      // An agent brings its own model, so nothing is loaded for this request itself.
      if (wanted?.startsWith('agent/') && this.agents && await this.agents.asModel(request, response, pathname)) return;
      await this.#bring(wanted, response);
      if (!this.target) throw this.#absent(wanted);
      if (pathname === '/v1/systemone' && request.method === 'POST') return await this.#decide(request, response);
      if (pathname === '/v1/embeddings' && request.method === 'POST') return await this.#embed(request, response);
      // These would load, but fail with an error that explains nothing.
      const { embeds, decides, chats, whisper } = this.target;
      if (whisper && pathname !== '/v1/audio/transcriptions' && pathname !== '/v1/audio/speech') {
        throw new ApiError(400, 'chat_not_supported', 'The loaded model only writes down speech. Use /v1/audio/transcriptions, or load a chat model.', 'model');
      }
      if ((embeds || (decides && !chats)) && request.method === 'POST') {
        throw new ApiError(400, 'chat_not_supported', `The loaded model only ${embeds ? 'makes embeddings. Use /v1/embeddings' : 'answers typed questions. Use /v1/systemone'}, or load a chat model.`, 'model');
      }
      if (pathname === '/v1/chat/completions' && request.method === 'POST') return await this.#chat(request, response);
      if (pathname === '/v1/responses' && request.method === 'POST') return await this.#respond(request, response);
      if (pathname === '/v1/audio/speech' && request.method === 'POST') return await this.#speak(request, response);
      if (pathname === '/v1/audio/transcriptions' && request.method === 'POST') return await this.#transcribe(request, response);
      if (pathname.startsWith('/v1/messages') && request.method === 'POST') return await this.#message(request, response, pathname);
      await this.#pass(request, response, pathname);
    } catch (caught) {
      const error = await this.#cause(caught);
      const facts = this.#facts.get(response);
      if (facts) facts.error = error.message;
      if (response.headersSent) return void response.destroy();
      if (forAnthropic(request)) {
        const type = ANTHROPIC_ERRORS[error.status] ?? (error.status < 500 ? 'invalid_request_error' : 'api_error');
        return json(response, error.status, { type: 'error', error: { type, message: error.message, code: error.code, details: { error_code: error.code } }, request_id: response.getHeader('request-id') });
      }
      json(response, error.status, { error: { message: error.message, type: error.status < 500 ? 'invalid_request_error' : 'server_error', param: error.param, code: error.code } });
    }
  }

  /** Loads the model that a request names, when that is allowed. Requests in progress finish first. */
  async #bring(wanted: string | undefined, response: ServerResponse) {
    const done = await this.turns.enter(async (alone) => {
      const load = this.loader();
      const known = this.#find(wanted);
      const failed = (error: Error) => { const { code, message } = why(error.message); throw new ApiError(503, code, message, 'model'); };
      // Waking the last model is no change of the model, so it is always allowed.
      if (!this.target && this.resting && (!wanted || known?.id === this.resting)) return await this.wake().catch(failed);
      const model = load && known;
      if (!model || this.target?.id === model.id) return;
      if (this.#live.size) throw new ApiError(503, 'model_busy', `Someone is talking with '${this.#loaded().short}' now. Try again after the live voice connection is closed.`, 'model');
      await alone();
      if (response.destroyed) return;
      await load(model.id).catch(failed);
    });
    if (response.destroyed) done();
    else response.once('close', done);
  }

  #absent(wanted?: string) {
    if (wanted && this.#reason.code === 'model_not_loaded' && !this.#find(wanted)) return new ApiError(404, 'model_not_found', `There is no model '${wanted}' on this PC.`, 'model');
    const hint = this.#reason === NOTHING_LOADED && this.loader() ? "No model is loaded. Name one of your models as 'model', or load one in Lomodo." : this.#reason.message;
    return new ApiError(503, this.#reason.code, hint);
  }

  /** When the engine ends during a request, the connection breaks a moment before the reason is known. */
  async #cause(error: unknown): Promise<ApiError> {
    if (error instanceof ApiError) return error;
    if (error instanceof Unsupported) return new ApiError(400, 'invalid_request', error.message);
    for (let i = 0; i < 20 && this.target; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    return this.target ? new ApiError(502, 'engine_error', error instanceof Error ? error.message : String(error)) : this.#absent();
  }

  /** Refuses a name that is not the loaded model. A request without a name gets the loaded one. */
  #check(wanted: unknown) {
    if (typeof wanted !== 'string' || !wanted) return;
    const loaded = this.#loaded();
    if (isCalled(loaded, wanted) || (loaded.whisper && wanted === WHISPER_NAME)) return;
    const other = this.#find(wanted);
    if (other) throw new ApiError(400, 'model_not_loaded', `'${other.short}' is on this PC but not loaded. Load it in Lomodo, or use '${loaded.short}', which is loaded.`, 'model');
    throw new ApiError(404, 'model_not_found', `There is no model '${wanted}' on this PC. The loaded model is '${loaded.short}'.`, 'model');
  }

  /** An installed model by any of its names. The loaded one first, because two can have the same name. */
  #find(wanted: unknown): Named | undefined {
    if (typeof wanted !== 'string' || !wanted) return undefined;
    if (this.target && isCalled(this.#loaded(), wanted)) return this.#loaded();
    const all = this.installed();
    const found = all.find((m) => m.short.toLowerCase() === wanted.toLowerCase()) ?? all.find((m) => isCalled(m, wanted));
    if (found || wanted !== WHISPER_NAME) return found;
    // Apps made for OpenAI ask for its Whisper. Any Whisper model here is one.
    return all.find((m) => m.whisper && m.id === this.target?.id) ?? all.find((m) => m.whisper && !m.tiny) ?? all.find((m) => m.whisper);
  }

  idOf(name: string): string | null { return this.#find(name)?.id ?? null; }

  #loaded(): Named {
    const { id } = this.target!;
    return this.installed().find((m) => m.id === id) ?? { id, name: id, short: id };
  }

  /** Every model that a request can use: the loaded one first, then those that would be loaded. */
  async #models(pathname: string, response: ServerResponse) {
    const wanted = decodeURIComponent(pathname.slice('/v1/models/'.length));
    // Those that read aloud never have to be loaded by a person.
    const others = this.installed().filter((m) => m.id !== this.target?.id && (m.reads || this.loader()));
    if (wanted) {
      const found = others.find((m) => isCalled(m, wanted));
      if (found && this.#find(wanted) === found) return json(response, 200, describe(found, false));
      const picture = this.pictures?.models().find(({ id }) => id === wanted);
      if (picture) return json(response, 200, picture);
      if (/^(agent|character)\//.test(wanted)) { /* Below. */ }
      else if (!this.target) throw this.#absent(wanted);
      else this.#check(wanted);
    }
    const pictures = this.pictures?.models() ?? [];
    const agents = [...this.agents?.models() ?? [], ...this.characters?.models() ?? [], ...pictures];
    if (/^(agent|character)\//.test(wanted)) {
      const agent = agents.find(({ id }) => id === wanted);
      const [kind, name] = wanted.split('/');
      if (!agent) throw new ApiError(404, `${kind}_not_found`, `There is no ${kind} '${name}'.`, 'model');
      return json(response, 200, agent);
    }
    const all = [...(this.target ? [await this.#running()] : []), ...others.map((m) => describe(m, m.reads === true && this.voice?.status.modelId === m.id)), ...agents];
    if (wanted) return json(response, 200, all[0]);
    // Without a model the list is empty, which apps understand better than an error.
    // TypeSafe's packages read 'models', with only the models for typed questions.
    const deciding = this.installed().filter((m) => m.decides && all.some(({ id }) => id === m.short))
      .map((m) => ({ name: m.short, description: m.name, release_date: new Date((m.added ?? 0) * 1000).toISOString().slice(0, 10) }));
    json(response, 200, { object: 'list', data: all, ...(deciding.length ? { models: deciding } : {}), ...(all.length ? { has_more: false, first_id: all[0]!.id, last_id: all.at(-1)!.id } : {}) });
  }

  async #running(): Promise<Item> {
    const { url, key, whisper } = this.target!;
    if (whisper) return describe(this.#loaded(), true);
    const list = (await (await fetch(`${url}/v1/models`, { headers: { Authorization: `Bearer ${key}` } })).json()) as { data: Item[] };
    // The name may have changed since the model was loaded.
    return { ...list.data[0], ...describe(this.#loaded(), true) };
  }

  /** Typed questions, in the form of TypeSafe's System One API. */
  async #decide(request: IncomingMessage, response: ServerResponse) {
    const body = await readJson(request);
    this.#check(await wantedModel(request));
    const control = new AbortController();
    response.once('close', () => control.abort());
    json(response, 200, await (await this.decide(body, control.signal)).json());
  }

  async decide(body: Item, signal?: AbortSignal): Promise<Response> {
    const { url, key, decides } = this.target!;
    if (!decides) throw new ApiError(400, 'decisions_not_supported', 'The loaded model cannot answer typed questions. Load a decision model.', 'model');
    if (Object.keys(body.assets ?? {}).length) throw new ApiError(400, 'assets_not_supported', "'assets' is not possible here. Send pictures as data URLs in 'files'.", 'assets');
    const answer = await fetch(`${url}/v1/systemone`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    });
    if (!answer.ok) throw await refusal(answer, '/v1/systemone');
    return answer;
  }

  #saved(method: string | undefined, id: string, response: ServerResponse) {
    const missing = () => new ApiError(404, 'not_found', `Response with id '${id}' not found.`);
    if (method === 'DELETE') {
      if (!this.log.removeResponse(id)) throw missing();
      return json(response, 200, { id, object: 'response', deleted: true });
    }
    if (method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'Use GET or DELETE here.');
    const found = this.log.response(id);
    if (!found) throw missing();
    json(response, 200, found);
  }

  #readers() { return this.installed().filter((m) => m.reads) as LocalModel[]; }
  /** The model for a text to be read: the one that is named, or any when the model in use has no voice. */
  #readerFor(wanted: string | undefined): LocalModel | undefined {
    const all = this.#readers();
    const known = this.#find(wanted);
    if (known) return known.reads ? known as LocalModel : undefined;
    if (isVoiceName(wanted) || (!wanted && !this.target?.speaks)) return all.find((m) => m.id === this.voice?.status.modelId) ?? all[0];
    return undefined;
  }
  async #read(request: IncomingMessage, response: ServerResponse, model: LocalModel) {
    this.#facts.get(response)!.model = model.short;
    const control = new AbortController();
    response.once('close', () => control.abort());
    await speech(this.voice!, model, await readJson(request), response, control.signal);
  }

  async #speak(request: IncomingMessage, response: ServerResponse) {
    const body = await readJson(request);
    this.#check(body.model);
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await this.#voice(body, control.signal);
    response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? 'application/octet-stream' });
    for await (const chunk of answer.body ?? []) response.write(chunk);
    response.end();
  }

  /** Speech for an answer in chat completions, also for that of an agent. */
  readonly say: Say = (input, voice, format, signal) => this.#voice({ input, voice, response_format: format }, signal);

  async #voice(body: Item, signal: AbortSignal): Promise<Response> {
    if (!this.target) throw this.#absent();
    const { url, key, voices, speaks } = this.target;
    if (!speaks) throw new ApiError(400, 'speech_not_supported', 'The loaded model cannot speak. Load one that answers with speech, such as LFM3-Omni, or download one that reads aloud on the page Text to speech.', 'model');
    if (OPENAI_VOICES.includes(String(body.voice)) && !voices.includes(String(body.voice))) delete body.voice;
    if (typeof body.input === 'string') {
      const language = languageOf(body.input);
      if (language) body.lang ??= language;
      body.input = spoken(body.input);
    }
    const answer = await fetch(`${url}/v1/audio/speech`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    });
    if (!answer.ok) throw await refusal(answer, '/v1/audio/speech');
    return answer;
  }

  /** Speech to text. Adds what the engine lacks: plain text answers, and errors that say what to do. */
  async #transcribe(request: IncomingMessage, response: ServerResponse) {
    if (!this.target!.hears) throw new ApiError(400, 'audio_not_supported', 'The loaded model cannot hear. Load one that takes sound.', 'model');
    const type = request.headers['content-type'] ?? '';
    const form = await new Response(await readAll(request), { headers: { 'Content-Type': type } }).formData()
      .catch(() => { throw new ApiError(400, 'invalid_form', "Send a form with the sound in 'file'."); });
    this.#check(form.get('model'));
    const file = form.get('file');
    if (!(file instanceof Blob)) throw new ApiError(400, 'invalid_form', "The sound is missing. Send it as 'file'.", 'file');
    const format = String(form.get('response_format') ?? 'json');
    const { whisper } = this.target!;
    const stream = form.get('stream') === 'true';
    if (!(FORMATS as readonly string[]).includes(format)) throw new ApiError(400, 'unsupported_format', `'${format}' is not possible. Use one of these: ${(whisper ? FORMATS : FORMATS.slice(0, 2)).join(', ')}.`, 'response_format');
    if (!whisper && !['json', 'text'].includes(format)) throw new ApiError(400, 'unsupported_format', `'${format}' is not possible, because the model gives no times. Use 'json' or 'text', or load a Whisper model.`, 'response_format');
    if (!whisper || stream) form.set('response_format', 'json');
    const control = new AbortController();
    response.once('close', () => control.abort());
    const given = Buffer.from(await file.arrayBuffer());
    const sound = await readable(given, typeOf(file.name) || file.type, LONGEST_RECORDING).catch((error: ApiError) => { throw new ApiError(error.status, error.code, error.message, 'file'); });
    const bytes = new Uint8Array(sound.data);
    // Untouched sounds keep the name they came with.
    if (sound.data !== given) form.set('file', new Blob([bytes], { type: sound.type }), 'speech.wav');
    const wav = readWav(bytes.buffer);
    // Whisper splits by itself, which keeps the times right. For a stream the text must come in parts.
    if (wav && wav.samples.length > LONGEST * wav.rate && (!whisper || stream)) return this.#transcribeLong(wav, form, format, response, control.signal);
    const answer = await this.transcribe(form, control.signal);
    if (!whisper && format === 'text' && !stream) {
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(((await answer.json()) as { text: string }).text);
      return;
    }
    response.writeHead(200, { 'Content-Type': answer.headers.get('content-type') ?? 'application/json' });
    for await (const chunk of answer.body ?? []) response.write(chunk);
    response.end();
  }

  /** Some models only take short sounds, so a long WAV file is sent in parts. */
  async #transcribeLong({ samples, rate }: { samples: Float32Array; rate: number }, form: FormData, format: string, response: ServerResponse, signal: AbortSignal) {
    const stream = form.get('stream') === 'true';
    form.delete('stream');
    const send = (event: object) => response.write(`data: ${JSON.stringify(event)}\n\n`);
    let text = '';
    for (const piece of splitSpeech(samples, rate)) {
      if (isSilent(piece)) continue;
      form.set('file', new Blob([wavBytes(piece, rate)], { type: 'audio/wav' }), 'part.wav');
      const next = joinText(text, ((await (await this.transcribe(form, signal)).json()) as { text: string }).text);
      if (stream && !response.headersSent) response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      if (stream && next !== text) send({ type: 'transcript.text.delta', delta: next.slice(text.length) });
      text = next;
    }
    if (!stream) return format === 'text' ? void response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text) : json(response, 200, { text });
    if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    send({ type: 'transcript.text.done', text });
    response.end('data: [DONE]\n\n');
  }

  async transcribe(form: FormData, signal: AbortSignal): Promise<Response> {
    if (!this.target) throw this.#absent();
    const { url, key, whisper } = this.target;
    if (whisper) return this.#write(url, form, signal);
    // The engine varies its words by itself, which is wrong for a transcript.
    if (!form.has('temperature')) form.set('temperature', '0');
    const answer = await fetch(`${url}/v1/audio/transcriptions`, { method: 'POST', signal, headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!answer.ok) throw await refusal(answer, '/v1/audio/transcriptions');
    return answer;
  }

  /** The same with whisper.cpp, which also knows when each word was said. */
  async #write(url: string, form: FormData, signal: AbortSignal): Promise<Response> {
    const file = form.get('file') as File;
    const text = (name: string) => String(form.get(name) ?? '').trim();
    const [language, temperature] = [text('language').toLowerCase(), text('temperature') || '0'];
    if (language && !this.target?.tiny && !LANGUAGES.has(language)) throw new ApiError(400, 'invalid_language', `'${language}' is no language that Whisper knows. Use two letters, such as en or de.`, 'language');
    if (!(Number(temperature) >= 0 && Number(temperature) <= 1)) throw new ApiError(400, 'invalid_temperature', "'temperature' must be from 0 to 1.", 'temperature');
    const wav = readWav(await file.arrayBuffer());
    // It makes up words for silence.
    const written = wav && isSilent(wav.samples) ? { language: language || 'unknown', duration: wav.samples.length / wav.rate, text: '', segments: [] }
      : await write(url, file, { temperature, ...(language ? { language } : {}), ...(text('prompt') ? { prompt: text('prompt') } : {}) }, signal);
    if (form.get('stream') === 'true') {
      const events = [...(written.text ? [{ type: 'transcript.text.delta', delta: written.text }] : []), { type: 'transcript.text.done', text: written.text }];
      return new Response(`${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')}data: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
    }
    const { type, body } = shape(written, (text('response_format') || 'json') as Format, form.getAll('timestamp_granularities[]').map(String));
    return new Response(body, { headers: { 'Content-Type': type } });
  }

  async #embed(request: IncomingMessage, response: ServerResponse) {
    const control = new AbortController();
    response.once('close', () => control.abort());
    const body = await readJson(request);
    this.#check(body.model);
    const answer = await this.embed(body, control.signal);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    for await (const chunk of answer.body ?? []) response.write(chunk);
    response.end();
  }

  /** One list of numbers for each text. Adds what the engine lacks: 'dimensions', and errors that say what to do. */
  async embed(body: Item, signal?: AbortSignal): Promise<Response> {
    const { url, key, embeds } = this.target!;
    if (!embeds) throw new ApiError(400, 'embeddings_not_supported', 'The loaded model cannot make embeddings. Load an embedding model.', 'model');
    const { dimensions, ...rest } = body;
    const shorter = dimensions !== undefined && dimensions !== null;
    if (shorter && !(Number.isInteger(dimensions) && Number(dimensions) > 0)) throw new ApiError(400, 'invalid_dimensions', "'dimensions' must be a whole number above 0.", 'dimensions');
    const answer = await fetch(`${url}/v1/embeddings`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(shorter ? { ...rest, encoding_format: 'float' } : rest),
    });
    if (!answer.ok) {
      const { error } = (await answer.json().catch(() => ({}))) as { error?: { message?: string } };
      const said = error?.message ?? `The engine answered with status ${answer.status}.`;
      const [, long, most] = /(?:input|request) \((\d+) tokens\) (?:is|exceeds) .*?(?:batch size: |context size \()(\d+)/s.exec(said) ?? [];
      if (long) throw new ApiError(400, 'context_length_exceeded', `One text has ${long} tokens, and this model reads at most ${most}. Split it into shorter parts.`, 'input');
      throw new ApiError(answer.status, 'engine_error', said, answer.status < 500 ? 'input' : null);
    }
    if (!shorter) return answer;
    const result = (await answer.json()) as { data: { embedding: number[] | string }[] };
    for (const item of result.data) {
      const all = item.embedding as number[];
      if (Number(dimensions) > all.length) throw new ApiError(400, 'invalid_dimensions', `This model gives ${all.length} numbers, so 'dimensions' cannot be higher.`, 'dimensions');
      const part = shorten(all, Number(dimensions));
      item.embedding = body.encoding_format === 'base64' ? Buffer.from(new Float32Array(part).buffer).toString('base64') : part;
    }
    return Response.json(result);
  }

  /** Live voice (/v1/realtime) is a WebSocket. After the checks both sides are joined. */
  async #upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on('error', () => socket.destroy());
    const { origin } = request.headers;
    if (origin && !localPage.test(origin)) return refuse(socket, '403 Forbidden');
    if (!request.url?.startsWith('/v1/realtime')) return refuse(socket, '404 Not Found');
    if (!this.#allowed(request.headers)) return refuse(socket, '401 Unauthorized');
    if (this.paused) return refuse(socket, '503 Service Unavailable');
    // Loads the named model like any other request. A model that is on this PC only under another name is no reason to refuse.
    const wanted = new URL(request.url, 'http://gateway').searchParams.get('model') ?? undefined;
    const ready = await this.turns.enter(async (alone) => {
      const load = this.loader();
      const known = this.#find(wanted);
      const model = load && known;
      if (!this.target && this.resting && (!known || known.id === this.resting)) return await this.wake();
      if (!model || this.target?.id === model.id || this.#live.size) return;
      await alone();
      if (!socket.destroyed) await load(model.id);
    }).then((done) => { done(); return true; }, () => false);
    if (socket.destroyed) return;
    if (!ready || !this.target) return refuse(socket, '503 Service Unavailable');
    if (!this.target.chats) return refuse(socket, '400 Bad Request');
    this.#join(request, socket, head, request.url);
  }

  /** A call from the page of the app, which needs no key. */
  async call(request: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on('error', () => socket.destroy());
    // A line that was just hung up needs a moment to close.
    for (let left = 30; this.#live.size && left && !socket.destroyed; left--) await new Promise((resolve) => setTimeout(resolve, 100));
    if (socket.destroyed) return;
    if (!this.target) return refuse(socket, '503 Service Unavailable');
    if (!this.target.chats || !this.target.hears) return refuse(socket, '400 Bad Request');
    if (this.#live.size) return sayBusy(request, socket);
    this.#join(request, socket, head, '/v1/realtime');
  }

  #join(request: IncomingMessage, socket: Duplex, head: Buffer, path: string) {
    // Once one side has said its last, the connection is over.
    socket.on('finish', () => socket.destroy());
    this.#live.add(socket);
    socket.on('close', () => this.#live.delete(socket));
    join(request, socket, head, this.target!, path);
  }

  /** Anthropic's Messages API, and the token count that belongs to it. */
  async #message(request: IncomingMessage, response: ServerResponse, pathname: string) {
    const body = await readJson(request);
    this.#check(body.model);
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await this.#ask(pathname, toEngine(await this.#skilled(pathname, body)), control.signal);
    if (!answer.ok) throw await refusal(answer, pathname);
    if (!answer.body || !answer.headers.get('content-type')?.includes('event-stream')) {
      const result = (await answer.json()) as Item;
      return json(response, 200, result.type === 'message' ? fromEngine(result, body) : result);
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const order = new EventOrder();
    const send = (event: Item) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    try {
      const decoder = new StringDecoder('utf8');
      let pending = '';
      for await (const chunk of answer.body) {
        const lines = (pending + decoder.write(Buffer.from(chunk))).split('\n');
        pending = lines.pop()!;
        for (const line of lines) if (line.startsWith('data: {')) order.next(JSON.parse(line.slice(6))).forEach(send);
      }
    } catch (error) {
      // The answer has begun, so the error comes as an event.
      if (control.signal.aborted) return;
      const { message } = await this.#cause(error);
      send({ type: 'error', error: { type: 'api_error', message } });
    }
    response.end();
  }

  /** Sends a request to the engine. One with tools and a JSON schema takes two steps. */
  async #ask(path: string, body: Item, signal: AbortSignal): Promise<Response> {
    if (!this.target) throw this.#absent();
    const { url, key } = this.target;
    const send = (asked: Item) => fetch(url + path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(asked) });
    const steps = inTwoSteps(path, body);
    if (!steps) return send(body);
    const first = await send(steps.withTools);
    if (!first.ok || !first.body) return first;
    const kept: Uint8Array<ArrayBuffer>[] = [];
    const decoder = new TextDecoder();
    const reader = first.body.getReader();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      kept.push(value);
      text += decoder.decode(value, { stream: true });
      if (!callsTool(text)) { if (body.stream) text = text.slice(-200); continue; }
      // A tool is called, so this is the answer. The rest goes on as it comes.
      const all = new ReadableStream<Uint8Array>({
        start: (to) => kept.forEach((chunk) => to.enqueue(chunk)),
        pull: async (to) => { const next = await reader.read(); if (next.done) to.close(); else to.enqueue(next.value); },
        cancel: (reason) => reader.cancel(reason),
      });
      return new Response(all, { status: first.status, headers: { 'Content-Type': first.headers.get('content-type') ?? 'application/json' } });
    }
    return send(steps.withSchema);
  }

  /** The request with the text of the skills it names. */
  #skilled = async (path: string, body: Item) => (this.skills ? this.skills.apply(path, body) : body);

  async #chat(request: IncomingMessage, response: ServerResponse) {
    const body = await this.#skilled('/v1/chat/completions', await readJson(request));
    this.#check(body.model);
    const control = new AbortController();
    response.once('close', () => control.abort());
    const voice = voiceOf(body);
    if (voice && !this.target!.speaks) throw new ApiError(400, 'speech_not_supported', 'The loaded model cannot speak. Leave out the modality audio, or load a model that answers with speech.', 'modalities');
    const { modalities: _, audio: __, ...rest } = body;
    const messages = withSpoken(rest.messages);
    const heard = Array.isArray(messages) ? await withChatSound(messages, this.target!.hears, (id) => this.files?.read(id) ?? null) : null;
    const answer = await this.#ask('/v1/chat/completions', chatRequest({ ...rest, messages: heard ?? messages }), control.signal);
    if (!answer.ok) throw await refusal(answer, '/v1/chat/completions');
    if (voice && body.stream !== true) return json(response, 200, await spokenAnswer((await answer.json()) as Item, voice, this.say, control.signal));
    response.writeHead(200, { 'Content-Type': answer.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-cache' });
    if (voice && answer.body) return await spokenStream(answer.body, response, voice, this.say, control.signal);
    for await (const chunk of answer.body ?? []) response.write(chunk);
    response.end();
  }

  /** Everything the engine already does by itself. */
  async #pass(request: IncomingMessage, response: ServerResponse, pathname: string) {
    const body = request.method === 'POST' ? await readAll(request) : null;
    if (body && request.headers['content-type']?.includes('json')) this.#check(parse(body).model);
    if (!this.target) throw this.#absent();
    const { url, key } = this.target;
    return new Promise<void>((resolve, reject) => {
      const { origin: _, 'x-api-key': __, 'transfer-encoding': ___, ...headers } = request.headers;
      if (body) headers['content-length'] = String(body.length);
      const inner = httpRequest(url + request.url, { method: request.method, headers: { ...headers, host: new URL(url).host, authorization: `Bearer ${key}` } }, (answer) => {
        if ((answer.statusCode ?? 502) >= 400) {
          readAll(answer).then((data) => reject(refused(answer.statusCode ?? 502, data.toString('utf8'), pathname)), reject);
          return;
        }
        const kept = Object.entries(answer.headers).filter(([name]) => !name.startsWith('access-control-') && !['connection', 'keep-alive', 'transfer-encoding'].includes(name));
        response.writeHead(answer.statusCode ?? 502, Object.fromEntries(kept));
        answer.once('error', () => response.destroy());
        answer.pipe(response);
      });
      inner.once('error', reject);
      response.once('close', () => { inner.destroy(); resolve(); });
      inner.end(body ?? undefined);
    });
  }

  async #respond(request: IncomingMessage, response: ServerResponse) {
    const body = await this.#skilled('/v1/responses', await readJson(request));
    this.#check(body.model);
    const previous = body.previous_response_id as string | null | undefined;
    const input: Item[] = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : (body.input as Item[]);
    if (!Array.isArray(input)) throw new ApiError(400, 'invalid_input', 'The input must be text or a list.', 'input');
    const before = previous ? this.log.history(previous) : [];
    if (!before) throw new ApiError(400, 'previous_response_not_found', `Previous response with id '${previous}' not found.`, 'previous_response_id');
    const all = [...before, ...input];
    const heard = await withSound(all, this.target!.hears, (id) => this.files?.read(id) ?? null);
    const { previous_response_id: _, ...rest } = body;
    const custom = customNames(body);
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await this.#ask('/v1/responses', responsesRequest({ ...rest, input: heard ?? (previous ? all : body.input) }), control.signal);
    const finish = (result: ApiResponse) => {
      result.previous_response_id = previous ?? null;
      if (body.store !== false) this.log.addResponse(input, result);
    };
    if (!answer.ok) throw await refusal(answer, '/v1/responses');
    if (!answer.body || !answer.headers.get('content-type')?.includes('event-stream')) {
      const result = customCalls((await answer.json()) as ApiResponse, custom);
      finish(result);
      return json(response, answer.status, result);
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const events = new ResponseEvents(custom);
    const decoder = new StringDecoder('utf8');
    let pending = '';
    for await (const chunk of answer.body) {
      const lines = (pending + decoder.write(Buffer.from(chunk))).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data: {')) continue;
        for (const event of events.next(JSON.parse(line.slice(6)))) {
          const result = event.response as ApiResponse | undefined;
          // Saved before the client hears of it, so it can continue at once.
          if (result && ['response.completed', 'response.incomplete'].includes(String(event.type))) finish(result);
          else if (result) result.previous_response_id = previous ?? null;
          response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        }
      }
    }
    response.end();
  }
}

/** The model a request names: in its JSON, in its form, or in its address. */
async function wantedModel(request: IncomingMessage): Promise<string | undefined> {
  const named = new URL(request.url ?? '/', 'http://gateway').searchParams.get('model') ?? undefined;
  if (request.method !== 'POST') return named;
  const data = await readAll(request);
  const type = request.headers['content-type'] ?? '';
  // Broken bodies get their error later, from the call that reads them.
  const model = type.startsWith('multipart/') ? await new Response(data, { headers: { 'Content-Type': type } }).formData().then((form) => form.get('model'), () => null)
    : (() => { try { return parse(data).model; } catch { return null; } })();
  return typeof model === 'string' && model ? model : named;
}

function isCalled({ id, name, short }: Named, wanted: string): boolean {
  const file = id.split('/').at(-1)!;
  return [short, id, name, file, file.replace(/\.(gguf|bin)$/i, '')].some((n) => n.toLowerCase() === wanted.toLowerCase());
}

/** An entry of the model list. OpenAI clients read the first four, Anthropic clients the next three, llama.cpp clients the rest. */
function describe({ short: id, name, added = 0, ...can }: Named, loaded: boolean): Item {
  const inputs = ['text', ...(can.vision ? ['image'] : []), ...(can.audioIn ? ['audio'] : [])];
  const outputs = [...(can.chats || can.transcribes ? ['text'] : []), ...(can.audioOut ? ['audio'] : []), ...(can.embeds ? ['embeddings'] : []), ...(can.decides ? ['decisions'] : [])];
  return {
    id, object: 'model', created: added, owned_by: 'llamacpp', type: 'model', display_name: name, created_at: new Date(added * 1000).toISOString(),
    architecture: { input_modalities: inputs, output_modalities: outputs }, status: { value: loaded ? 'loaded' : 'unloaded' },
  };
}

/** What other apps are told when a model could not be loaded or had to go. */
export const why = (message: string): Reason => ({ code: /memory/i.test(message) ? 'out_of_memory' : 'model_failed', message });

/** Keeps the first numbers, and brings the length back to 1 so that texts can still be compared. */
function shorten(numbers: number[], count: number): number[] {
  const part = numbers.slice(0, count);
  const length = Math.hypot(...part) || 1;
  return part.map((n) => n / length);
}
