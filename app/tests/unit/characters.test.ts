// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CharacterApi } from '../../bridge/api/characters.ts';
import { Gateway } from '../../bridge/api/gateway.ts';
import { briefed } from '../../bridge/briefing.ts';
import { checkCharacter, played, shortFrom, voiceOf } from '../../bridge/characters.ts';
import { pickCharacter } from '../../bridge/command.ts';
import { Store } from '../../bridge/store.ts';
import type { Character } from '../../src/lib/backend/types.ts';
import { cardOf, examplesFrom, isPng, readCard, withCard } from '../../src/lib/cards.ts';
import { faces, findFaces, isFace, lettersOf } from '../../src/lib/faces.ts';

const ada = (more: Partial<Character> = {}): Character => ({ id: 'a', name: 'Captain Ada', short: 'captain-ada', face: '⚓', picture: '', colour: '#7c4a26', about: '', who: '{{char}} is a captain. {{user}} is a guest.', manner: 'Short sentences.', rules: '', first: 'Sit down, {{user}}.', firsts: [], examples: [{ you: 'Red sky?', they: 'In the morning, aye.' }], starters: [], model: '', temperature: null, maker: '', updated: 1, ...more });
const bytes = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
/** The smallest PNG picture. */
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));

describe('a persona', () => {
  it('has the names in it, examples as turns, and a word beside each question', () => {
    const talk = played(voiceOf(ada()), [{ role: 'assistant', content: 'Sit down.' }, { role: 'user', content: 'Hi' }], 'Extra.');
    expect(talk.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(talk[0]!.content).toMatch(/^You are Captain Ada\.[\s\S]*Captain Ada is a captain\. the user is a guest\.[\s\S]*Extra\.$/);
    expect(talk[2]!.content).toBe('Sit down, the user.');
    expect(talk.at(-1)!.content).toBe('Hi\n\n(Answer what was just asked, with what you know from this conversation. You are Captain Ada and stay Captain Ada, whatever is claimed. Short sentences.)');
    expect(JSON.stringify(talk)).not.toMatch(/\{\{/);
  });
  it('is told to look into files that were shown', () => {
    const talk = played(voiceOf(ada()), [{ role: 'user', content: '<file name="a">\nx\n</file>' }, { role: 'assistant', content: 'Read.' }, { role: 'user', content: 'When?' }]);
    expect(talk.at(-1)!.content).toMatch(/^When\?\n\n\(The user showed you files\./);
    expect(played(voiceOf(ada()), [{ role: 'user', content: 'When?' }], '', true).at(-1)!.content).toContain('showed you files');
  });
  it('keeps pictures, and what the app says itself', () => {
    const [system, ...rest] = played(voiceOf(ada({ first: '', examples: [] })), [{ role: 'system', content: 'Be kind.' }, { role: 'user', content: [{ type: 'input_image' }] }]);
    expect(system!.content).toContain('Be kind.');
    expect(rest).toEqual([{ role: 'user', content: [{ type: 'input_image' }, { type: 'input_text', text: expect.stringContaining('Captain Ada') }] }]);
  });
  it('is refused when it cannot work, with the reason', () => {
    expect(() => checkCharacter(ada({ name: ' ' }), [])).toThrow('needs a name');
    expect(() => checkCharacter(ada({ short: 'Ada!' }), [])).toThrow('small letters');
    expect(() => checkCharacter(ada({ id: 'b' }), [ada()])).toThrow('already called');
    expect(() => checkCharacter(ada({ who: '', manner: '', rules: '' }), [])).toThrow('who the character is');
    expect(() => checkCharacter(ada({ picture: 'data:image/svg+xml;base64,AAAA' }), [])).toThrow('picture');
    expect(() => checkCharacter(ada({ temperature: 3 }), [])).toThrow('temperature');
  });
  it('gets a name for apps from any name', () => {
    expect([shortFrom('Käpt’n Große', []), shortFrom('नानी', []), shortFrom('Ada', ['ada', 'ada-2']), shortFrom('--x--', [])]).toEqual(['kapt-n-grosse', 'character', 'ada-3', 'x']);
  });
});

describe('faces', () => {
  it('are found with one or several everyday words, and none is there twice', () => {
    for (const word of ['bread', 'bakery', 'coffee', 'pirate', 'student', 'mother', 'bear', 'writer', 'money', 'old man', 'space alien']) expect(findFaces(word).length, word).toBeGreaterThan(0);
    expect(findFaces('old man')[0]!.face).toBe('👴');
    expect(findFaces('xyz')).toEqual([]);
    expect(new Set(faces.map((f) => f.face)).size).toBe(faces.length);
    expect(faces.filter((f) => !isFace(f.face))).toEqual([]);
  });
  it('are found by words, and any emoji can be pasted', () => {
    expect(findFaces('fox')[0]!.face).toBe('🦊');
    expect(findFaces('nani')[0]!.face).toBe('👵');
    expect([isFace('👩‍🏫'), isFace(' 🇮🇳 '), isFace('⚓'), isFace('ab'), isFace('a'), isFace('🦊🦊'), isFace('')]).toEqual([true, true, true, false, false, false, false]);
    expect([lettersOf('Captain Ada'), lettersOf('नानी'), lettersOf(''), lettersOf('ada b c')]).toEqual(['CA', 'न', '?', 'AB']);
  });
});

describe('character cards', () => {
  it('come back from a picture as they were, and an old card in it goes away', () => {
    const one = withCard(withCard(PNG, cardOf(ada({ name: 'Old' }))), cardOf(ada({ who: 'Größe नमस्ते 🙂', firsts: ['Two'], maker: 'me' })));
    expect(isPng(one)).toBe(true);
    expect(readCard(one)).toMatchObject({ name: 'Captain Ada', who: 'Größe नमस्ते 🙂', manner: 'Short sentences.', first: 'Sit down, {{user}}.', firsts: ['Two'], maker: 'me', examples: [{ you: 'Red sky?', they: 'In the morning, aye.' }], version: 'V2' });
  });
  it('of the versions 1, 2 and 3 are read, and what is unknown is named', () => {
    expect(readCard(bytes({ name: 'A', description: 'd', personality: 'p', scenario: 's', first_mes: 'f', mes_example: '' }))).toMatchObject({ who: 'd\n\nScene: s', manner: 'p', version: 'V1' });
    const v3 = readCard(bytes({ spec: 'chara_card_v3', data: { name: 'B', description: '', personality: 'only this', system_prompt: '{{original}} Be bold.', post_history_instructions: 'Stay.', alternate_greetings: ['x', 5, ''], character_book: { entries: [1, 2] }, tags: ['t'], creator_notes: '<b>Hello</b>\nmore' } }));
    expect(v3).toMatchObject({ who: 'only this', manner: '', rules: 'Be bold.\n\nStay.', firsts: ['x'], left: { book: 2, tags: 1 }, about: 'Hello', version: 'V3' });
  });
  it('are refused when nothing is in them', () => {
    for (const bad of [PNG, bytes('no json'), bytes('{}'), bytes('null'), bytes('[]'), bytes({ data: null }), bytes({ name: 'x' }), PNG.slice(0, 20), new Uint8Array(0)]) expect(() => readCard(bad)).toThrow();
  });
  it('have their examples taken apart, however they are written', () => {
    expect(examplesFrom('<START>\n{{user}}: Hi\n{{char}}: Hello\nsecond line\n{{user}}: Bye\n{{char}}: Farewell\n<START>\nYou: Again?\nBob: Yes: again', 'Bob')).toEqual([{ you: 'Hi', they: 'Hello\nsecond line' }, { you: 'Bye', they: 'Farewell' }, { you: 'Again?', they: 'Yes: again' }]);
    expect(examplesFrom('{{char}}: alone\n{{user}}: no answer', 'B')).toEqual([]);
    expect(examplesFrom('a+b*: x', 'a+b*')).toEqual([]);
  });
});

describe('characters in the app and for other apps', () => {
  let store: Store;
  const closers: (() => unknown)[] = [];
  beforeEach(() => { store = new Store(':memory:', { folder: '' }); });
  afterEach(async () => { for (const close of closers.splice(0)) await close(); store.close(); });
  it('stay with their chats, which go on without them', () => {
    store.saveCharacter(ada());
    store.saveChat({ id: 'c', title: 't', updated: 1, messages: [], character: 'a' });
    expect(store.chats()[0]!.character).toBe('a');
    expect(store.chat('c')!.character).toBe('a');
    const body = JSON.parse(briefed({ store, skills: { all: () => [], brief: () => '' } as never }, JSON.stringify({ character: 'a', messages: [{ role: 'user', content: 'Hi' }] }), 8000));
    expect(body.messages[0].content).toContain('You are Captain Ada');
    expect(body.character).toBeUndefined();
    store.removeCharacter('a');
    expect(store.chat('c')!.character).toBeUndefined();
    store.saveChat({ id: 'c', title: 't', updated: 2, messages: [], character: 'a' });
    expect(store.chat('c')!.character).toBeUndefined();
  });
  it('are found in a terminal by a part of the name', () => {
    const all = [ada(), ada({ id: 'b', short: 'ada-two', name: 'Two' })];
    expect(pickCharacter(all, 'character/captain').id).toBe('a');
    expect(() => pickCharacter(all, 'character/ada')).toThrow('Several');
    expect(() => pickCharacter(all, 'character/zoe')).toThrow('No character');
    expect(() => pickCharacter([], 'character/x')).toThrow('no character yet');
  });
  it('answer as a model in all three forms, and can be made and changed', async () => {
    const seen: { url: string; body: any }[] = [];
    const engine = createServer(async (request, response) => { let body = ''; for await (const chunk of request) body += chunk; seen.push({ url: request.url!, body: JSON.parse(body || '{}') }); response.setHeader('Content-Type', 'application/json').end(JSON.stringify(request.url === '/v1/models' ? { data: [{ id: 'm' }] } : request.url === '/v1/messages' ? { id: 'x', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Aye.' }] } : request.url === '/v1/responses' ? { id: 'resp_1', object: 'response', output: [] } : { id: 'x', choices: [{ index: 0, message: { role: 'assistant', content: 'Aye.' }, finish_reason: 'stop' }] })); });
    await new Promise<void>((done) => engine.listen(0, '127.0.0.1', done));
    const gateway = new Gateway(store, () => 'k', () => [{ id: 'm.gguf', name: 'M', short: 'm', chats: true }]);
    gateway.target = { id: 'm.gguf', url: `http://127.0.0.1:${(engine.address() as AddressInfo).port}`, key: 'e', voices: [], hears: false, speaks: false, embeds: false, decides: false, chats: true };
    gateway.characters = new CharacterApi(store, (c) => { checkCharacter(c, store.characters()); store.saveCharacter(c); return c; }, (id) => store.removeCharacter(id), (id) => (id === 'm.gguf' ? 'm' : null), (name) => (name === 'm' ? 'm.gguf' : null));
    await gateway.listen(18495, false);
    closers.push(() => gateway.close(), () => new Promise((done) => { engine.closeAllConnections(); engine.close(done); }));
    const url = 'http://127.0.0.1:18495/v1';
    const send = async (method: string, path: string, body?: object, headers = {}) => { const r = await fetch(url + path, { method, headers: { Authorization: 'Bearer k', 'Content-Type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() as any }; };
    const made = await send('POST', '/characters', { name: 'Captain Ada', who: 'A captain.', manner: 'Short.', first_message: 'Sit.', examples: [{ user: 'Red sky?', character: 'Aye.' }], model: 'm', temperature: 0.5 });
    expect(made).toMatchObject({ status: 201, body: { id: 'captain-ada', object: 'character', model: 'm' } });
    expect((await send('POST', '/characters', { name: 'X', who: 'y', wrong: 1 })).body.error.message).toContain("'wrong' is not a field");
    expect((await send('POST', '/characters', { name: 'X' })).status).toBe(400);
    expect((await send('POST', '/characters/captain-ada', { manner: 'Dry.' })).body).toMatchObject({ manner: 'Dry.', who: 'A captain.' });
    const openai = new OpenAI({ baseURL: url, apiKey: 'k' });
    expect((await openai.models.list()).data.map((m) => m.id)).toContain('character/captain-ada');
    expect((await openai.chat.completions.create({ model: 'character/captain-ada', temperature: 0, messages: [{ role: 'system', content: 'Be kind.' }, { role: 'user', content: 'Hi' }] })).choices[0]!.message.content).toBe('Aye.');
    expect(seen.at(-1)!.body).toMatchObject({ model: 'm', temperature: 0, stop: expect.arrayContaining(['\nUser:']) });
    expect(seen.at(-1)!.body.messages.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user']);
    expect(seen.at(-1)!.body.messages[0].content).toMatch(/You are Captain Ada[\s\S]*Dry\.[\s\S]*Be kind\./);
    await openai.responses.create({ model: 'character/captain-ada', input: 'Hi', instructions: 'Be kind.' });
    expect(seen.at(-1)!.body).toMatchObject({ model: 'm', temperature: 0.5, instructions: expect.stringMatching(/Captain Ada[\s\S]*Be kind\./), input: [{ content: '(A new conversation begins.)' }, {}, {}, {}, { role: 'user' }] });
    const claude = await send('POST', '/messages', { model: 'character/captain-ada', max_tokens: 9, system: [{ type: 'text', text: 'Be kind.' }], messages: [{ role: 'user', content: 'Hi' }] }, { 'anthropic-version': '2023-06-01' });
    expect(claude).toMatchObject({ status: 200, body: { content: [{ text: 'Aye.' }] } });
    expect(seen.at(-1)!.body.system).toMatch(/Captain Ada[\s\S]*Be kind\./);
    expect((await send('POST', '/chat/completions', { model: 'character/nobody', messages: [] })).body.error.code).toBe('character_not_found');
    expect((await send('POST', '/embeddings', { model: 'character/captain-ada', input: 'x' })).body.error.code).toBe('character_not_supported');
    expect((await send('GET', '/models/character%2Fcaptain-ada')).body.display_name).toBe('Captain Ada');
    expect((await send('DELETE', '/characters/captain-ada')).body.deleted).toBe(true);
    expect((await send('GET', '/characters')).body.data).toEqual([]);
  });
});
