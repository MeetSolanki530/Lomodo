import { randomBytes, timingSafeEqual } from 'node:crypto';
import { type IncomingMessage, type Server, type ServerResponse, createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { LONGEST, isSilent, joinText, splitSpeech } from '../src/lib/transcript.ts';
import { readWav, wavBytes } from '../src/lib/wav.ts';
import { EventOrder, Unsupported, fromEngine, toEngine } from './anthropic.ts';
import { languageOf, spoken } from './spoken.ts';

export type Item = Record<string, unknown>;
export interface ApiResponse { id: string; output: Item[]; previous_response_id?: string | null }
/** Keeps finished responses, so that a later request can continue one. */
export interface ResponseLog {
  history(id: string): Item[] | null;
  response(id: string): ApiResponse | null;
  addResponse(input: Item[], response: ApiResponse): void;
  removeResponse(id: string): boolean;
}

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly param: string | null = null) { super(message); }
}
/** An installed model, with the short name that other apps use. */
export interface Named { id: string; name: string; short: string }
export interface Target { id: string; url: string; key: string; voices: string[]; hears: boolean; speaks: boolean; embeds: boolean }
/** Why no model can answer now. Other apps get this as their error. */
export interface Reason { code: 'model_not_loaded' | 'model_loading' | 'out_of_memory' | 'model_failed'; message: string }
const NOTHING_LOADED: Reason = { code: 'model_not_loaded', message: 'No model is loaded. Load one in Lomodo, then try again.' };
/** Apps written for OpenAI send these names. Local models have their own voices. */
const OPENAI_VOICES = ['alloy', 'ash', 'ballad', 'cedar', 'coral', 'echo', 'fable', 'marin', 'nova', 'onyx', 'sage', 'shimmer', 'verse'];
/** From platform.claude.com/docs/en/api/errors. Any other 4xx is an invalid_request_error, and any other 5xx an api_error. */
const ANTHROPIC_ERRORS: Record<number, string> = { 401: 'authentication_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large' };
const forAnthropic = (request: IncomingMessage) => Boolean(request.headers['anthropic-version']) || /^\/v1\/messages\b/.test(request.url ?? '');
const LIMIT = 64 * 1024 * 1024;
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

  constructor(readonly log: ResponseLog, readonly key: () => string, readonly installed: () => Named[] = () => []) {}

  /** The model is gone, but the address keeps answering, so other apps learn why. */
  release(reason = NOTHING_LOADED) {
    this.target = null;
    this.#reason = reason;
    for (const socket of this.#live) socket.destroy();
  }

  async listen(port: number, network: boolean) {
    const host = network ? '0.0.0.0' : '127.0.0.1';
    if (this.#at === `${host}:${port}`) return;
    // Open the new door before closing the old one, unless both use the same port.
    const old = this.#server;
    const samePort = this.#at.endsWith(`:${port}`);
    if (samePort) await this.#shut(old);
    const server = createServer((request, response) => void this.#handle(request, response));
    server.on('upgrade', (request, socket, head) => this.#upgrade(request, socket, head));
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

  #allowed(headers: IncomingMessage['headers']) {
    const given = Buffer.from(String(headers['x-api-key'] ?? headers.authorization?.replace(/^Bearer\s+/i, '') ?? ''));
    const right = Buffer.from(this.key());
    return given.length === right.length && timingSafeEqual(given, right);
  }

  async #handle(request: IncomingMessage, response: ServerResponse) {
    try {
      const { pathname } = new URL(request.url ?? '/', 'http://gateway');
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
      const id = /^\/v1\/responses\/([\w-]+)$/.exec(pathname)?.[1];
      if (id) return this.#saved(request.method, id, response);
      if (pathname.startsWith('/v1/models') && request.method === 'GET') return await this.#models(pathname, response);
      if (!this.target) throw this.#absent();
      if (pathname === '/v1/embeddings' && request.method === 'POST') return await this.#embed(request, response);
      // These would load, but fail with an error that explains nothing.
      if (this.target.embeds && request.method === 'POST') {
        throw new ApiError(400, 'chat_not_supported', 'The loaded model only makes embeddings. Use /v1/embeddings, or load a chat model.', 'model');
      }
      if (pathname === '/v1/responses' && request.method === 'POST') return await this.#respond(request, response);
      if (pathname === '/v1/audio/speech' && request.method === 'POST') return await this.#speak(request, response);
      if (pathname === '/v1/audio/transcriptions' && request.method === 'POST') return await this.#transcribe(request, response);
      if (pathname.startsWith('/v1/messages') && request.method === 'POST') return await this.#message(request, response, pathname);
      await this.#pass(request, response, pathname);
    } catch (caught) {
      const error = await this.#cause(caught);
      if (response.headersSent) return void response.destroy();
      if (forAnthropic(request)) {
        const type = ANTHROPIC_ERRORS[error.status] ?? (error.status < 500 ? 'invalid_request_error' : 'api_error');
        return json(response, error.status, { type: 'error', error: { type, message: error.message, code: error.code, details: { error_code: error.code } }, request_id: response.getHeader('request-id') });
      }
      json(response, error.status, { error: { message: error.message, type: error.status < 500 ? 'invalid_request_error' : 'server_error', param: error.param, code: error.code } });
    }
  }

  #absent() {
    return new ApiError(503, this.#reason.code, this.#reason.message);
  }

  /** When the engine ends during a request, the connection breaks a moment before the reason is known. */
  async #cause(error: unknown): Promise<ApiError> {
    if (error instanceof ApiError) return error;
    for (let i = 0; i < 20 && this.target; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    return this.target ? new ApiError(502, 'engine_error', error instanceof Error ? error.message : String(error)) : this.#absent();
  }

  /** Refuses a name that is not the loaded model. A request without a name gets the loaded one. */
  #check(wanted: unknown) {
    if (typeof wanted !== 'string' || !wanted) return;
    const loaded = this.#loaded();
    const names = (m: Named) => {
      const file = m.id.split('/').at(-1)!;
      return [m.short, m.id, m.name, file, file.replace(/\.gguf$/i, '')].map((n) => n.toLowerCase());
    };
    const text = wanted.toLowerCase();
    if (names(loaded).includes(text)) return;
    const other = this.installed().find((m) => names(m).includes(text));
    if (other) throw new ApiError(400, 'model_not_loaded', `'${other.short}' is on this PC but not loaded. Load it in Lomodo, or use '${loaded.short}', which is loaded.`, 'model');
    throw new ApiError(404, 'model_not_found', `There is no model '${wanted}' on this PC. The loaded model is '${loaded.short}'.`, 'model');
  }

  #loaded(): Named {
    const { id } = this.target!;
    return this.installed().find((m) => m.id === id) ?? { id, name: id, short: id };
  }

  /** The loaded model. Without one the list is empty, which apps understand better than an error. */
  async #models(pathname: string, response: ServerResponse) {
    const wanted = decodeURIComponent(pathname.slice('/v1/models/'.length));
    if (!this.target) {
      if (wanted) throw this.#absent();
      return json(response, 200, { object: 'list', data: [] });
    }
    this.#check(wanted);
    const { url, key } = this.target;
    const list = (await (await fetch(`${url}/v1/models`, { headers: { Authorization: `Bearer ${key}` } })).json()) as { data: Item[] };
    // The name may have changed since the model was loaded.
    const { short: id, name } = this.#loaded();
    const made = Number(list.data[0]?.created) || 0;
    // The last three are what Anthropic clients read. OpenAI clients ignore them.
    const model = { ...list.data[0], id, type: 'model', display_name: name, created_at: new Date(made * 1000).toISOString() };
    json(response, 200, wanted ? model : { object: 'list', data: [model], has_more: false, first_id: id, last_id: id });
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

  async #speak(request: IncomingMessage, response: ServerResponse) {
    const body = await readJson(request);
    this.#check(body.model);
    const { url, key, voices, speaks } = this.target!;
    if (!speaks) throw new ApiError(400, 'speech_not_supported', 'The loaded model cannot speak. Load one that answers with speech, such as LFM3-Omni.', 'model');
    if (OPENAI_VOICES.includes(String(body.voice)) && !voices.includes(String(body.voice))) delete body.voice;
    if (typeof body.input === 'string') {
      const language = languageOf(body.input);
      if (language) body.lang ??= language;
      body.input = spoken(body.input);
    }
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await fetch(`${url}/v1/audio/speech`, {
      method: 'POST', signal: control.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    });
    if (!answer.ok) throw await refusal(answer, '/v1/audio/speech');
    response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? 'application/octet-stream' });
    for await (const chunk of answer.body ?? []) response.write(chunk);
    response.end();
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
    if (!['json', 'text'].includes(format)) throw new ApiError(400, 'unsupported_format', `'${format}' is not possible, because the model gives no times. Use 'json' or 'text'.`, 'response_format');
    form.set('response_format', 'json');
    const control = new AbortController();
    response.once('close', () => control.abort());
    const wav = readWav(await file.arrayBuffer());
    if (wav && wav.samples.length > LONGEST * wav.rate) return this.#transcribeLong(wav, form, format, response, control.signal);
    const answer = await this.transcribe(form, control.signal);
    if (format === 'text' && form.get('stream') !== 'true') {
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
    const { url, key } = this.target;
    // The engine varies its words by itself, which is wrong for a transcript.
    if (!form.has('temperature')) form.set('temperature', '0');
    const answer = await fetch(`${url}/v1/audio/transcriptions`, { method: 'POST', signal, headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!answer.ok) throw await refusal(answer, '/v1/audio/transcriptions');
    return answer;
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
  #upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const refuse = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    this.#live.add(socket);
    socket.on('close', () => this.#live.delete(socket));
    socket.on('error', () => socket.destroy());
    // Once one side has said its last, the connection is over.
    socket.on('finish', () => socket.destroy());
    const { origin } = request.headers;
    if (origin && !localPage.test(origin)) return refuse('403 Forbidden');
    if (!request.url?.startsWith('/v1/realtime')) return refuse('404 Not Found');
    if (!this.#allowed(request.headers)) return refuse('401 Unauthorized');
    if (!this.target) return refuse('503 Service Unavailable');
    if (this.target.embeds) return refuse('400 Bad Request');
    const { url, key } = this.target;
    const { hostname, port, host } = new URL(url);
    const inner = connect(Number(port), hostname, () => {
      const { origin: _, 'x-api-key': __, ...headers } = request.headers;
      const lines = Object.entries({ ...headers, host, authorization: `Bearer ${key}` }).map(([name, value]) => `${name}: ${value}`);
      inner.write(`${request.method} ${request.url} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
      inner.write(head);
      inner.pipe(socket).pipe(inner);
    });
    inner.on('error', () => socket.destroy());
    inner.on('finish', () => inner.destroy());
    inner.on('close', () => socket.end());
    socket.on('close', () => inner.destroy());
  }

  /** Anthropic's Messages API, and the token count that belongs to it. */
  async #message(request: IncomingMessage, response: ServerResponse, pathname: string) {
    const body = await readJson(request);
    this.#check(body.model);
    let asked: Item;
    try { asked = toEngine(body); } catch (error) { throw error instanceof Unsupported ? new ApiError(400, 'invalid_request', error.message, 'messages') : error; }
    const { url, key } = this.target!;
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await fetch(url + pathname, { method: 'POST', signal: control.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(asked) });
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
    const body = await readJson(request);
    this.#check(body.model);
    const previous = body.previous_response_id as string | null | undefined;
    const input: Item[] = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : (body.input as Item[]);
    if (!Array.isArray(input)) throw new ApiError(400, 'invalid_input', 'The input must be text or a list.', 'input');
    const before = previous ? this.log.history(previous) : [];
    if (!before) throw new ApiError(400, 'previous_response_not_found', `Previous response with id '${previous}' not found.`, 'previous_response_id');
    const all = [...before, ...input];
    const heard = withSound(all, this.target!.hears);
    const { previous_response_id: _, ...rest } = body;
    // OpenAI's way to turn thinking off. The models here only know on and off.
    const effort = (body.reasoning as { effort?: string } | null | undefined)?.effort;
    if (effort) rest.chat_template_kwargs ??= { enable_thinking: !['none', 'minimal'].includes(effort) };
    const { url, key } = this.target!;
    const control = new AbortController();
    response.once('close', () => control.abort());
    const answer = await fetch(`${url}/v1/responses`, {
      method: 'POST', signal: control.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...rest, input: heard ?? (previous ? all : body.input) }),
    });
    const finish = (result: ApiResponse) => {
      result.previous_response_id = previous ?? null;
      if (body.store !== false) this.log.addResponse(input, result);
    };
    if (!answer.ok) throw await refusal(answer, '/v1/responses');
    if (!answer.body || !answer.headers.get('content-type')?.includes('event-stream')) {
      const result = await answer.json();
      finish(result);
      return json(response, answer.status, result);
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const decoder = new StringDecoder('utf8');
    let pending = '';
    for await (const chunk of answer.body) {
      const lines = (pending + decoder.write(Buffer.from(chunk))).split('\n');
      pending = lines.pop()!;
      response.write(lines.map((line) => {
        if (!line.startsWith('data: {') || !line.includes('"response"')) return `${line}\n`;
        const event = JSON.parse(line.slice(6));
        if (!event.response) return `${line}\n`;
        // Saved before the client hears of it, so it can continue at once.
        if (['response.completed', 'response.incomplete'].includes(event.type)) finish(event.response);
        else event.response.previous_response_id = previous ?? null;
        return `data: ${JSON.stringify(event)}\n`;
      }).join(''));
    }
    response.end(pending + decoder.end());
  }
}

/**
 * The engine refuses 'input_audio' in the Responses API, but reads any media sent as 'input_image' by its content.
 * This gives the same answers as sound in chat completions. Returns null when there is no sound.
 */
function withSound(items: Item[], hears: boolean): Item[] | null {
  let found = false;
  const changed = items.map((item) => (!Array.isArray(item?.content) ? item : { ...item, content: item.content.map((part: Item | null) => {
    if (part?.type !== 'input_audio') return part;
    found = true;
    if (!hears) throw new ApiError(400, 'audio_not_supported', 'The loaded model cannot hear. Load one that takes sound.', 'input');
    const { data, format } = (part.input_audio ?? part) as { data?: unknown; format?: unknown };
    if (typeof data !== 'string' || !data || !['wav', 'mp3'].includes(String(format))) throw new ApiError(400, 'invalid_audio', "Sound needs base64 'data', and 'format' wav or mp3.", 'input');
    return { type: 'input_image', image_url: `data:audio/${format};base64,${data}` };
  }) }));
  return found ? changed : null;
}

/** Keeps the first numbers, and brings the length back to 1 so that texts can still be compared. */
function shorten(numbers: number[], count: number): number[] {
  const part = numbers.slice(0, count);
  const length = Math.hypot(...part) || 1;
  return part.map((n) => n / length);
}

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function readAll(message: IncomingMessage): Promise<Buffer<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message) {
    if ((size += chunk.length) > LIMIT) throw new ApiError(413, 'too_large', 'The request is larger than 64 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parse(data: Buffer): Item {
  try {
    const body = JSON.parse(data.toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Same answer below. */ }
  throw new ApiError(400, 'invalid_json', 'The request body is not a JSON object.');
}

const readJson = async (request: IncomingMessage) => parse(await readAll(request));
const refusal = async (answer: Response, path: string) => refused(answer.status, await answer.text().catch(() => ''), path);

/** Puts an error of the engine in the form that OpenAI clients read, with a code and what to do. */
function refused(status: number, body: string, path: string): ApiError {
  let error: { message?: unknown; type?: unknown; n_prompt_tokens?: unknown; n_ctx?: unknown } = {};
  try { error = JSON.parse(body).error ?? {}; } catch { /* Not JSON. */ }
  const said = String(error.message ?? '');
  if (error.type === 'exceed_context_size_error') {
    return new ApiError(400, 'context_length_exceeded', `The request has ${error.n_prompt_tokens} tokens, and the model reads at most ${error.n_ctx} now. Shorten it, or choose a longer context length in the settings of Lomodo.`,
      path === '/v1/responses' ? 'input' : path.includes('audio') ? 'file' : 'messages');
  }
  if (/audio may be too long/i.test(said)) {
    return new ApiError(400, 'audio_too_long', `This model takes at most ${LONGEST} seconds in this format. Send a 16-bit WAV file, which Lomodo splits by itself, or send shorter parts.`, 'file');
  }
  if (/failed to load image or audio/i.test(said)) {
    return path.includes('audio') ? new ApiError(400, 'invalid_audio', 'This file could not be read as sound. Use WAV, MP3 or FLAC.', 'file')
      : new ApiError(400, 'invalid_media', 'An image or sound in the request could not be read.', path === '/v1/responses' ? 'input' : 'messages');
  }
  if (/out of memory|failed to allocate|unable to allocate/i.test(said)) return new ApiError(503, 'out_of_memory', 'There was not enough memory for this request. Choose a smaller model or a shorter context length.');
  if (status === 404) return new ApiError(404, 'not_found', `There is nothing at ${path}.`);
  if (status === 501) return new ApiError(400, 'not_supported', said || 'The loaded model cannot do this.', 'model');
  return new ApiError(status, status < 500 ? 'invalid_request' : 'engine_error', said || `The engine answered with status ${status}.`);
}
