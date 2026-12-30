import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Character } from '../../src/lib/backend/types.ts';
import { isHere } from '../agents/api.ts';
import { played, shortFrom, voiceOf } from '../characters.ts';
import { ApiError } from './errors.ts';
import { json, readJson, replaceBody } from './http.ts';

/** Characters for other apps: /v1/characters, and "character/<name>" as a model in the three forms of chat. */
type Item = Record<string, unknown>;
const list = (value: unknown) => (Array.isArray(value) ? value : []) as Item[];
const wrong = (message: string, param: string): never => { throw new ApiError(400, 'invalid_character', message, param); };

export class CharacterApi {
  constructor(readonly book: { characters(): Character[] }, readonly keep: (character: Character) => Character, readonly drop: (id: string) => void, readonly modelName: (id: string) => string | null, readonly modelId: (name: string) => string | null) {}

  #find(name: string): Character {
    const wanted = decodeURIComponent(name).toLowerCase();
    const found = this.book.characters().find((c) => c.short === wanted);
    if (!found) throw new ApiError(404, 'character_not_found', `There is no character '${name}'. Yours are at /v1/characters.`, 'model');
    return found;
  }
  models(): Item[] { return this.book.characters().map((c) => ({ id: `character/${c.short}`, object: 'model', created: Math.floor(c.updated / 1000), owned_by: 'character', type: 'model', display_name: c.name, created_at: new Date(c.updated).toISOString() })); }

  /** Puts the persona into a request that names a character. Any other request stays as it is. */
  async play(request: IncomingMessage, path: string) {
    if (!request.headers['content-type']?.includes('json')) return;
    const body = await readJson(request).catch(() => null);
    const [, name] = /^character\/(.+)$/.exec(String(body?.model ?? '')) ?? [];
    if (!body || !name) return;
    const character = this.#find(name);
    const model = character.model ? this.modelName(character.model) : null;
    if (character.model && !model) throw new ApiError(400, 'model_not_found', `The model of ${character.name} is no longer on this PC. Choose another one on the Characters page of Lomodo.`, 'model');
    const { model: _, ...rest } = body;
    const voice = voiceOf(character);
    // What the app sends counts more than what the character has.
    const shared: Item = { ...(model ? { model } : {}), ...(character.temperature === null ? {} : { temperature: character.temperature }), ...rest };
    if (path === '/v1/chat/completions') {
      const stop = [...[rest.stop ?? []].flat(), ...voice.stop].slice(0, 8);
      return replaceBody(request, { ...shared, messages: played(voice, list(body.messages) as never), stop });
    }
    if (path === '/v1/responses') {
      const input = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : list(body.input);
      const [system, ...talk] = played(voice, [...(body.instructions ? [{ role: 'system', content: body.instructions }] : []), ...input] as never) as unknown as Item[];
      // A response that goes on from an earlier one has the examples already.
      return replaceBody(request, { ...shared, instructions: system!.content, input: body.previous_response_id ? talk.slice(voice.examples.length) : talk });
    }
    if (path.startsWith('/v1/messages')) {
      const given = typeof body.system === 'string' ? body.system : list(body.system).map((b) => b.text ?? '').join('\n');
      const [system, ...talk] = played(voice, [...(given ? [{ role: 'system', content: given }] : []), ...list(body.messages)] as never) as unknown as Item[];
      return replaceBody(request, { ...shared, system: system!.content, messages: talk, ...(path.endsWith('count_tokens') ? {} : { stop_sequences: [...list(body.stop_sequences), ...voice.stop] }) });
    }
    throw new ApiError(400, 'character_not_supported', 'Characters answer at /v1/chat/completions, /v1/responses and /v1/messages.', 'model');
  }

  async handle(request: IncomingMessage, response: ServerResponse, path: string) {
    const { method = 'GET' } = request;
    const [, , , name, more] = path.split('/');
    if (more) throw new ApiError(404, 'not_found', `There is nothing at ${path}.`);
    if (method !== 'GET' && !isHere(request)) throw new ApiError(403, 'only_on_this_pc', 'Characters can only be changed from the PC that Lomodo runs on.');
    if (!name) {
      if (method === 'GET') return json(response, 200, { object: 'list', data: this.book.characters().map((c) => this.#shown(c)) });
      if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Use GET or POST for /v1/characters.');
      const all = this.book.characters();
      const fresh: Character = { id: randomUUID(), name: '', short: '', face: '', picture: '', colour: '#0f6470', about: '', who: '', manner: '', rules: '', first: '', firsts: [], examples: [], starters: [], model: '', temperature: null, maker: '', updated: 0 };
      const next = this.#read(fresh, await readJson(request));
      return json(response, 201, this.#shown(this.#kept({ ...next, short: next.short || shortFrom(next.name, all.map((c) => c.short)) })));
    }
    const found = this.#find(name);
    if (method === 'GET') return json(response, 200, this.#shown(found));
    if (method === 'DELETE') { this.drop(found.id); return json(response, 200, { id: found.short, object: 'character', deleted: true }); }
    if (method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'Use GET, POST or DELETE for one character.');
    return json(response, 200, this.#shown(this.#kept(this.#read(found, await readJson(request)))));
  }

  #kept(character: Character): Character { try { return this.keep(character); } catch (error) { throw new ApiError(400, 'invalid_character', (error as Error).message); } }

  #shown = (c: Character): Item => ({
    id: c.short, object: 'character', name: c.name, about: c.about, who: c.who, manner: c.manner, rules: c.rules, first_message: c.first || null, examples: c.examples.map((e) => ({ user: e.you, character: e.they })), starters: c.starters,
    emoji: c.face || null, colour: c.colour, model: c.model ? this.modelName(c.model) : null, temperature: c.temperature, updated_at: Math.floor(c.updated / 1000),
  });

  /** Fields that are left out stay as they are. */
  #read(character: Character, body: Item): Character {
    const next = { ...character };
    const names = { id: 'short', name: 'name', about: 'about', who: 'who', manner: 'manner', rules: 'rules', first_message: 'first', emoji: 'face', colour: 'colour' } as const;
    const known = [...Object.keys(names), 'examples', 'starters', 'model', 'temperature'];
    const strange = Object.keys(body).find((k) => !known.includes(k) && !['object', 'updated_at'].includes(k));
    if (strange) wrong(`'${strange}' is not a field of a character. These are: ${known.join(', ')}.`, strange);
    for (const [field, to] of Object.entries(names)) if (field in body) { const v = body[field] ?? ''; if (typeof v !== 'string') wrong(`'${field}' must be a text.`, field); next[to] = v as string; }
    if ('examples' in body) next.examples = list(body.examples).map((e) => { if (typeof e?.user !== 'string' || typeof e.character !== 'string') wrong("Each example needs 'user' and 'character'.", 'examples'); return { you: e.user as string, they: e.character as string }; });
    if ('starters' in body) next.starters = list(body.starters).map(String);
    if ('temperature' in body) next.temperature = body.temperature === null ? null : Number(body.temperature);
    if ('model' in body) { const id = body.model ? this.modelId(String(body.model)) : ''; if (id === null) throw new ApiError(404, 'model_not_found', `There is no model '${body.model}' on this PC.`, 'model'); next.model = id; }
    return next;
  }
}
