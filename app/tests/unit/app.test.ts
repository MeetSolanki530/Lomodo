import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/lib/app.svelte.ts';
import { REQUEST, cleanName } from '../../src/lib/naming.ts';
import type { AppEvent, Backend, Chat, ChatRequest, Delta, KeptArtifact, Message, Settings, Status } from '../../src/lib/backend/types.ts';

const model = { id: 'm', name: 'Test', short: 'test', chats: true, transcribes: false, whisper: false, decides: false, bytes: 1, quant: '', contextMax: 0, vision: true, audioIn: true, audioOut: false, thinking: true, embeds: false, licence: '' };
const status = (modelId: string | null): AppEvent => ({
  type: 'status',
  status: { state: modelId ? 'running' : 'stopped', modelId, resting: null, address: '', device: '', memoryUsed: 0, memoryTotal: 0, ramUsed: 0, ramTotal: 0, gpuLoad: 0, cpuLoad: 0, engine: '', voices: [], levels: [], stale: false, context: 8192 },
});

let saved: Map<string, Chat>;
let backend: Backend;
let app: App;
let tell: (event: AppEvent) => void;
/** What the model answers when it is asked for the name of a chat. */
let name: string;
let asked: string[][];
beforeEach(async () => {
  [name, asked] = ['', []];
  saved = new Map();
  let emit: (event: AppEvent) => void = () => {};
  let settings: Settings = { port: 8080, network: false, key: 'k', folder: '', context: 4096, idleMinutes: 10, runOn: 'auto' as const, thinkTokens: 0, efforts: {}, hearing: 'normal' as const, microphone: '', thinkingSound: 'bells' as const, callThinks: false, callMusic: true, captions: true, callPace: 1, windowsVoice: '', voice: '', readAloud: false, theme: 'system', accent: 'green', iconAccent: '', cliAccent: '', tint: 'normal', textSize: 'medium' as const, chatWidth: 'narrow' as const, font: 'atkinson' as const, contrast: false, messageStyle: 'standard' as const, times: false, userName: 'User', startModel: '', sidebar: true, dictation: false, dictationKeys: 'ctrl+win', dictationModel: '', dictationLanguage: '', startup: false, apiStart: true, welcomed: true, chatTools: [], toolsAsk: true, autoLoad: true, tray: false, learn: true, season: true, updates: true };
  backend = {
    onEvent(listener) { emit = tell = listener; return () => {}; },
    chats: async () => [...saved.values()].map(({ messages: _, ...rest }) => rest),
    chat: async (id: string) => saved.get(id) ?? null,
    saveChat: async (chat: Chat) => void saved.set(chat.id, chat),
    renameChat: async (id: string, title: string) => void saved.set(id, { ...saved.get(id)!, title }),
    removeChat: async (id: string) => void saved.delete(id),
    settings: async () => settings,
    saveSettings: async (next: Partial<Settings>) => { if (next.port && next.port < 1024) throw new Error('bad port'); settings = { ...settings, ...next }; },
    chatTools: async () => [{ key: 'own/weather', name: 'weather', description: 'w', risky: true, from: 'own' }, { key: 'own/calculate', name: 'calculate', description: 'c', risky: false, from: 'own' }, { key: 'http/send_mail', name: 'send_mail', description: 'm', risky: true, from: 'http' }],
    load: async (id: string) => emit(status(id)),
    unload: async () => emit(status(null)),
    async *streamChat({ messages }: ChatRequest) {
      if (messages.at(-1)!.text === REQUEST) { asked.push(messages.map((m) => m.text)); if (name) yield { type: 'text', text: name }; return; }
      yield { type: 'thinking', text: 'hm' };
      yield { type: 'text', text: 'answer' };
      yield { type: 'stats', stats: { tokens: 2, perSecond: 30 } };
    },
  } as Partial<Backend> as Backend;
  app = new App(backend);
  await app.start();
  emit({ type: 'models', models: [model] });
  await app.load('m');
});

describe('App', () => {
  it('names a new chat after its first line and saves the reply', async () => {
    await app.send('  Hello there\nsecond line ');
    const chat = saved.get(app.chat!.id)!;
    expect(chat.title).toBe('Hello there');
    expect(chat.messages).toMatchObject([{ role: 'user' }, { role: 'assistant', text: 'answer', thinking: 'hm', stats: { perSecond: 30 } }]);
    // When it was asked, and how long the answer took.
    const [question, answer] = chat.messages as [Message, Message];
    expect(Math.abs(Date.now() - question.at!)).toBeLessThan(5000);
    expect(answer.at).toBeGreaterThanOrEqual(question.at!);
    expect(answer.tookMs).toBeGreaterThanOrEqual(0);
    expect(question.tookMs).toBeUndefined();
    expect(app.chats.map((c) => c.title)).toEqual(['Hello there']);
    expect(app.replying).toBe(false);
  });
  it('renames a chat, and keeps the name after the next answer', async () => {
    await app.send('Hello');
    const { id } = app.chat!;
    await app.renameChat(id, '  My trip  ');
    await app.send('More');
    expect([saved.get(id)!.title, app.chats[0]!.title]).toEqual(['My trip', 'My trip']);
    await app.renameChat(id, '   ');
    expect(app.chats[0]!.title).toBe('My trip');
  });
  it('names a chat that began with only a sound after its answer', async () => {
    await app.send('', { audio: ['data:audio/wav;base64,UklG'] });
    expect(saved.get(app.chat!.id)!.title).toBe('answer');
  });
  it('lets the model name a chat, and never replaces a name that was typed', async () => {
    const settled = () => new Promise((done) => setTimeout(done, 5));
    name = '**Title:** "Low tide in Whitby."\n';
    await app.send('When can I walk under the pier tomorrow?');
    await settled();
    // The whole talk stands before the request, as it was sent, so the model need not read it again.
    expect(asked).toEqual([['When can I walk under the pier tomorrow?', 'answer', REQUEST]]);
    expect([saved.get(app.chat!.id)!.title, app.chats[0]!.title, app.chat!.title]).toEqual(Array(3).fill('Low tide in Whitby'));
    await app.send('And on Sunday?');
    await settled();
    expect(asked).toHaveLength(1);
    // After a greeting the second question says more. A third one changes nothing.
    await app.openChat(null);
    name = 'Conversation topic';
    await app.send('hii');
    await settled();
    expect(app.chats[0]!.title).toBe('hii');
    name = 'Fixing a flat tyre';
    await app.send('My bicycle has a flat tyre');
    await settled();
    name = 'Other';
    await app.send('Thanks');
    await settled();
    expect([asked.length, app.chats[0]!.title]).toEqual([3, 'Fixing a flat tyre']);
    await app.openChat(null);
    await app.send('hey');
    await settled();
    await app.renameChat(app.chat!.id, 'Mine');
    await app.send('What is a sloop?');
    await settled();
    expect(app.chats[0]!.title).toBe('Mine');
  });
  it('keeps asking for a name while there is only small talk, at most five times', async () => {
    const settled = () => new Promise((done) => setTimeout(done, 5));
    name = 'Greeting';
    for (const words of ['Hi', 'How are you today, my dear friend?', 'Fine, thanks']) { await app.send(words); await settled(); }
    expect([asked.length, app.chats[0]!.title]).toEqual([3, 'Hi']);
    name = 'the topic is monsoon ragas';
    await app.send('Which raga suits the monsoon?');
    await settled();
    expect([asked.length, app.chats[0]!.title]).toEqual([4, 'Monsoon ragas']);
    name = 'Other';
    await app.send('And in winter?');
    await settled();
    expect([asked.length, app.chats[0]!.title]).toEqual([4, 'Monsoon ragas']);
    await app.openChat(null);
    name = 'Hello';
    for (let i = 0; i < 7; i++) { await app.send('Hi'); await settled(); }
    expect(asked).toHaveLength(9);
  });
  it('takes only a name for a name', () => {
    expect(['"Tide times."', 'Topic: Flat tyre', '\n\n# **Brot backen**\nThis is why', '潮汐时间。', '  ', `This conversation is about ${'many things '.repeat(5)}`].map(cleanName)).toEqual(['Tide times', 'Flat tyre', 'Brot backen', '潮汐时间', '', '']);
    expect(['Conversation topic', 'Greeting', 'Casual greeting exchange', 'General chat'].map(cleanName)).toEqual(['', '', '', '']);
    expect(['The topic is the sea', 'This conversation is about flat tyres', 'The topic of this conversation is: Tides'].map(cleanName)).toEqual(['The sea', 'Flat tyres', 'Tides']);
    expect(cleanName('Greeting cards for a wedding')).toBe('Greeting cards for a wedding');
  });
  it('shows a load from the click on, and remembers how long it took', async () => {
    localStorage.clear();
    const at = (state: string, modelId: string | null) => { const event = status(modelId) as { status: Status }; Object.assign(event.status, { state }); tell(event as AppEvent); };
    let done: () => void = () => {};
    backend.load = () => new Promise<void>((end) => { done = end; });
    // The same model again, as with "Reload model": it still says "running" for a moment.
    const loading = app.load('m');
    expect(app.loading).toMatchObject({ id: 'm', name: 'Test', usual: 0 });
    at('running', 'm');
    at('stopped', null);
    expect(app.loading?.id).toBe('m');
    at('loading', 'm');
    at('running', 'm');
    expect(app.loading).toBeNull();
    done();
    await loading;
    expect(Number(localStorage.getItem('load-time:m'))).toBeGreaterThanOrEqual(0);
    // One that another app asked for, and one that fails.
    at('loading', 'm');
    expect(app.loading?.id).toBe('m');
    at('failed', 'm');
    expect(app.loading).toBeNull();
  });
  it('ignores empty messages and messages without a loaded model', async () => {
    await app.send('   ');
    await app.unload();
    await app.send('hi');
    expect(app.chat).toBeNull();
  });
  it('keeps what arrived before Stop and allows another try', async () => {
    let open!: () => void;
    const waiting = new Promise<void>((r) => (open = r));
    backend.streamChat = async function* (_, signal) {
      yield { type: 'text', text: 'part' };
      open();
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    };
    const sending = app.send('hi');
    await waiting;
    app.stop();
    await sending;
    expect(app.chat!.messages[1]).toMatchObject({ text: 'part', end: 'stopped' });
    backend.streamChat = async function* () { yield { type: 'text', text: 'full' }; };
    await app.retry();
    expect(app.chat!.messages.map((m) => m.text)).toEqual(['hi', 'full']);
  });
  it('follows settings that were changed elsewhere, but not while its own change is on the way', async () => {
    const settings = await backend.settings();
    tell({ type: 'settings', settings: { ...settings, accent: 'blue' } });
    expect(app.settings!.accent).toBe('blue');
    const save = backend.saveSettings;
    backend.saveSettings = async (next) => { tell({ type: 'settings', settings }); await save(next); };
    await app.change({ accent: 'pink' });
    expect(app.settings!.accent).toBe('pink');
    tell({ type: 'settings', settings });
    expect(app.settings!.accent).toBe('green');
  });
  it('loses no setting when several change quickly, or when an old message comes late', async () => {
    const old = await backend.settings();
    const [first, second] = [app.change({ dictationModel: 'tiny' }), app.change({ dictationLanguage: 'hi' })];
    await Promise.all([first, second]);
    expect(await backend.settings()).toMatchObject({ dictationModel: 'tiny', dictationLanguage: 'hi' });
    // The page believes the old message for a moment, but does not save it.
    tell({ type: 'settings', settings: old });
    await app.change({ sidebar: false });
    expect(await backend.settings()).toMatchObject({ dictationModel: 'tiny', dictationLanguage: 'hi', sidebar: false });
  });
  it('sends a setting at once, though another is still on its way, but keeps the order of the same one', async () => {
    const sent: Partial<Settings>[] = [];
    let go!: () => void;
    const first = new Promise<void>((done) => (go = done));
    backend.saveSettings = async (next) => { sent.push(next); if (sent.length === 1) await first; };
    const all = [app.change({ accent: 'blue' }), app.change({ dictationLanguage: 'hi' }), app.change({ accent: 'pink' })];
    await vi.waitFor(() => expect(sent).toEqual([{ accent: 'blue' }, { dictationLanguage: 'hi' }]));
    go();
    await Promise.all(all);
    expect(sent.at(-1)).toEqual({ accent: 'pink' });
  });
  it('gives skills, the project and files with a question, and keeps them', async () => {
    const asked: ChatRequest[] = [];
    const answer = backend.streamChat;
    backend.streamChat = async function* (request, signal) { asked.push(request); if (asked.length === 1) yield { type: 'skill', name: 'auto' }; yield* answer(request, signal); };
    const skill = { description: '', licence: '', needs: '', text: '', tokens: 1, files: [], from: 'own' as const, on: true, auto: false, version: 1, changed: 0 };
    tell({ type: 'skills', skills: [{ ...skill, name: 'mail' }, { ...skill, name: 'auto', auto: true }, { ...skill, name: 'off', on: false }] });
    tell({ type: 'projects', projects: [{ id: 'p', name: 'Boat', colour: '#000000', instructions: '', skills: ['off'], files: [{ id: 'f', name: 'a', bytes: 1, tokens: 1, used: true }] }] });
    await app.openProject('p');
    await app.pick('mail');
    await app.pick('off');
    await app.send('Hi', { files: [{ name: 'a.txt', text: 'x' }] });
    expect(asked[0]).toMatchObject({ skills: ['mail'], project: 'p', choose: 'auto', learn: true, makes: false });
    expect(app.screen).toBe('chat');
    expect(app.chat).toMatchObject({ project: 'p', skills: ['mail', 'auto'], messages: [{ files: [{ name: 'a.txt' }] }, { skills: ['mail', 'auto'], read: 1 }] });
    await app.send('Make a file of it');
    // The name of the chat is asked for without all this.
    expect(asked.findLast((a) => a.learn)).toMatchObject({ skills: ['mail', 'auto'], makes: true });
    expect(asked.findLast((a) => a.learn)!.choose).toBeUndefined();
    expect(app.chat!.messages.at(-1)!.read).toBeUndefined();
    await app.openChat(null);
    expect(app.chosen).toEqual([]);
  });
  it('shows the progress of a download, but does not pull anybody back who went on', async () => {
    let ready = () => {};
    backend.download = () => new Promise<void>((done) => { ready = done; });
    app.screen = 'models';
    let going = app.download('a/b', 'c.gguf', false);
    ready();
    await going;
    expect(app.screen).toBe('history');
    app.screen = 'models';
    going = app.download('a/b', 'c.gguf', false);
    app.screen = 'transcribe';
    ready();
    await going;
    expect(app.screen).toBe('transcribe');
  });
  it('follows a skill that is named in the middle of a sentence', async () => {
    const skill = { description: '', licence: '', needs: '', text: '', tokens: 1, files: [], from: 'own' as const, on: true, auto: false, version: 1, changed: 0 };
    tell({ type: 'skills', skills: [{ ...skill, name: 'personal-humanizer' }, { ...skill, name: 'mail-check' }] });
    await app.send('use /personal humanizer skill on this: "sorry"');
    expect(app.chat!.skills).toEqual(['personal-humanizer']);
    expect(app.chat!.messages[1]).toMatchObject({ skills: ['personal-humanizer'] });
  });
  it('offers the tools that are switched on, for the model to choose, and asks before the internet is used', async () => {
    const asked: ChatRequest[] = [];
    const used: unknown[] = [];
    backend.tryTool = async (use, input) => { used.push([use.name, input]); return { text: 'Rain' }; };
    let told: string | null | undefined;
    backend.streamChat = async function* (request) {
      asked.push(request);
      if (/story/.test(request.messages.at(-1)!.text) || request.messages.at(-1)!.text === REQUEST) { yield { type: 'text', text: 'ok' }; return; }
      yield { type: 'step', step: { tool: 'own/weather', input: 'place: Pune', state: 'runs', ms: 0 } };
      told = await request.run!('own/weather', { place: 'Pune' }, (change) => { Object.assign(app.chat!.messages.at(-1)!.steps!.at(-1)!, change); });
      yield { type: 'stepped', change: { state: told === null ? 'refused' : undefined, ms: 5 } };
      yield { type: 'text', text: 'ok' };
    };
    await app.change({ chatTools: ['own/weather', 'own/calculate'], toolsAsk: true });
    await app.send('Tell me a story about a fox');
    expect(asked[0]!.uses).toEqual(['own/weather', 'own/calculate']);
    const asks = async () => { for (let i = 0; i < 100 && app.chat!.messages.at(-1)!.steps?.at(-1)?.state !== 'asks'; i++) await new Promise((r) => setTimeout(r, 2)); };
    let going = app.send('Will it rain in Pune?');
    await asks();
    expect(used).toEqual([]);
    await app.allow(false);
    await going;
    expect([told, used, asked.findLast((a) => a.uses)!.uses]).toEqual([null, [], ['own/weather', 'own/calculate']]);
    going = app.send('And will it rain in Goa?');
    await asks();
    await app.allow(true, 'own/weather');
    await going;
    expect([told, used.length, app.chat!.tools]).toEqual(['Rain', 1, ['own/weather']]);
    // Now it is always allowed in this chat, also for a question that does not look like it.
    await app.send('Go on');
    expect(used).toHaveLength(2);
    // Picked for one question, the model begins with it. Something that changes things still asks.
    await app.openChat(null);
    await app.pickTool('own/weather');
    await app.send('Goa', { must: ['own/weather'] });
    expect(asked.findLast((a) => a.uses)).toMatchObject({ must: ['own/weather'], uses: ['own/weather', 'own/calculate'] });
    expect(used).toHaveLength(3);
  });
  it('keeps a waiting question when the open chat is pressed again, and when another one is opened', async () => {
    backend.tryTool = async () => ({ text: 'Rain' });
    backend.streamChat = async function* (request, signal) {
      if (!request.uses?.length) { yield { type: 'text', text: 'ok' }; return; }
      yield { type: 'thinking', text: 'hm' };
      yield { type: 'text', text: 'I look it up.' };
      yield { type: 'step', step: { tool: 'own/weather', input: '', state: 'runs', ms: 0 } };
      let change: ((c: object) => void) | undefined;
      const work = request.run!('own/weather', {}, (c) => change?.(c));
      change = (c) => { Object.assign(app.chat!.messages.at(-1)!.steps!.at(-1)!, c); };
      yield { type: 'stepped', change: { state: 'asks' } };
      const told = await work;
      signal?.throwIfAborted();
      yield { type: 'stepped', change: { state: told === null ? 'refused' : undefined, ms: 5 } };
      yield { type: 'text', text: ' It rains.' };
    };
    await app.change({ chatTools: ['own/weather'], toolsAsk: true });
    const asks = async () => { for (let i = 0; i < 200 && app.chat?.messages.at(-1)?.steps?.at(-1)?.state !== 'asks'; i++) await new Promise((r) => setTimeout(r, 2)); };
    let going = app.send('Will it rain in Pune?');
    await asks();
    const { id } = app.chat!;
    app.screen = 'settings';
    await app.openChat(id);
    expect([app.screen, app.replying, app.chat!.messages[1]!.steps![0]!.state]).toEqual(['chat', true, 'asks']);
    await new Promise((r) => setTimeout(r, 150));
    await app.allow(true);
    await going;
    // The time of the person is not the time of the answer, and the step stands where it came.
    const [, answer] = saved.get(id)!.messages as [Message, Message];
    expect(answer).toMatchObject({ text: 'I look it up. It rains.', steps: [{ at: 'I look it up.'.length }] });
    expect(answer.tookMs).toBeLessThan(120);
    expect(answer.thinkingMs).toBeLessThan(120);
    going = app.send('And will it rain in Goa?');
    await asks();
    // Another chat is looked at. The question waits, and nothing else can be asked meanwhile.
    await app.openChat(null);
    expect([app.answering, app.replying]).toEqual([id, false]);
    await app.send('In between');
    expect(app.chat).toBeNull();
    await app.openChat(id);
    expect([app.replying, app.chat!.messages[3]!.steps![0]!.state]).toEqual([true, 'asks']);
    await app.allow(true);
    await going;
    expect(saved.get(id)!.messages[3]).toMatchObject({ text: 'I look it up. It rains.' });
    expect(app.answering).toBeNull();
    // Stopped while it waits, it says so.
    going = app.send('And in Delhi?');
    await asks();
    app.stop();
    await going;
    expect(saved.get(id)!.messages[5]).toMatchObject({ end: 'stopped', steps: [{ state: 'unused' }] });
  });
  it('goes on with an answer while another chat is open, keeps what is written, and never brings a deleted chat back', async () => {
    let next: (() => void) | undefined;
    const word = (text: string) => ({ type: 'text' as const, text });
    backend.streamChat = async function* (_, signal) { for (const part of ['One ', 'two ', 'three.']) { yield word(part); await new Promise<void>((go) => { next = go; if (signal?.aborted) go(); signal?.addEventListener('abort', () => go(), { once: true }); }); signal?.throwIfAborted(); } };
    const step = async () => { const now = next!; next = undefined; now(); for (let i = 0; i < 100 && !next; i++) await new Promise((r) => setTimeout(r, 1)); };
    const going = app.send('Count');
    for (let i = 0; i < 100 && !next; i++) await new Promise((r) => setTimeout(r, 1));
    const { id } = app.chat!;
    await app.openChat(null);
    await step();
    await app.openChat(id);
    // Further than what is saved of it.
    expect([app.replying, app.chat!.messages[1]!.text]).toEqual([true, 'One two ']);
    await step(); next!(); await going;
    expect(saved.get(id)!.messages[1]).toMatchObject({ text: 'One two three.' });
    expect(saved.get(id)!.messages[1]!.end).toBeUndefined();
    next = undefined;
    const second = app.send('Again');
    for (let i = 0; i < 100 && !next; i++) await new Promise((r) => setTimeout(r, 1));
    await app.removeChat(id);
    await second;
    expect([app.chats, saved.has(id), app.answering]).toEqual([[], false, null]);
  });
  it('tells what was done: a chat deleted or copied, and the API switched off', async () => {
    await app.send('First');
    const { id } = app.chat!;
    await app.branch(app.chat!.messages[1]!.id);
    await app.removeChat(id);
    tell({ ...status('m'), status: { ...app.status!, paused: true } } as AppEvent);
    expect(app.toasts.list.map((t) => t.text)).toEqual(['You are now in a new branch of this chat.', 'First is deleted.', 'The API is off.']);
  });
  it('gives the tools of a project to all of its chats, and none to a character by itself', async () => {
    const asked: ChatRequest[] = [];
    backend.streamChat = async function* (request) { asked.push(request); yield { type: 'text', text: 'ok' }; };
    await app.change({ chatTools: ['own/calculate'] });
    tell({ type: 'projects', projects: [{ id: 'p', name: 'Boat', colour: '#000000', instructions: '', skills: [], tools: ['own/weather'], files: [] }] });
    await app.openProject('p');
    await app.send('Hello');
    expect(asked[0]!.uses).toEqual(['own/weather', 'own/calculate']);
  });
  it('keeps a rating with the answer, and takes it back', async () => {
    const rated: unknown[] = [];
    backend.rate = async (r) => void rated.push(r);
    backend.removeRating = async (id) => void rated.push(id);
    await app.send('What?');
    const answer = app.chat!.messages[1]!;
    await app.rate(answer, false, { reasons: ['wrong', 'long'], note: ' Metres ', all: true });
    expect(rated[0]).toMatchObject({ id: answer.id, question: 'What?', answer: 'answer', good: false, reasons: ['long', 'wrong'], note: 'Metres', all: true });
    expect(saved.get(app.chat!.id)!.messages[1]!.rated).toBe('bad');
    await app.rate(app.chat!.messages[1]!, null);
    expect(app.chat!.messages[1]!.rated).toBeUndefined();
    expect(rated[1]).toBe(answer.id);
  });
  it('takes back only the setting that was refused', async () => {
    await Promise.all([app.change({ accent: 'blue' }), app.change({ port: 80 })]);
    expect(app.settings).toMatchObject({ accent: 'blue', port: 8080 });
    expect(app.problem).toContain('bad port');
    expect(await backend.settings()).toMatchObject({ accent: 'blue', port: 8080 });
  });
  it('keeps the colour that was chosen in a terminal meanwhile', async () => {
    await backend.saveSettings({ ...await backend.settings(), cliAccent: 'blue' });
    await app.change({ sidebar: false });
    expect(await backend.settings()).toMatchObject({ sidebar: false, cliAccent: 'blue' });
    await app.change({ cliAccent: 'pink' });
    expect(await backend.settings()).toMatchObject({ cliAccent: 'pink' });
  });
  it('asks a question again in other words, here or in a new chat', async () => {
    await app.send('First?');
    await app.send('Second?');
    const { id, messages } = app.chat!;
    await app.ask(messages[0]!.id, ' ', false);
    await app.ask(messages[1]!.id, 'An answer cannot be asked', false);
    expect(app.chat!.messages).toHaveLength(4);
    await app.ask(messages[2]!.id, ' Second, better? ', true);
    expect(app.chat!.id).not.toBe(id);
    expect(saved.get(app.chat!.id)).toMatchObject({ title: 'Branch: First?', messages: [{ text: 'First?' }, { text: 'answer' }, { text: 'Second, better?' }, { text: 'answer' }] });
    expect(saved.get(id)!.messages.map((m) => m.text)).toEqual(['First?', 'answer', 'Second?', 'answer']);
    await app.openChat(id);
    await app.ask(app.chat!.messages[0]!.id, 'Else?');
    expect(saved.get(id)!.messages.map((m) => m.text)).toEqual(['Else?', 'answer']);
  });
  it('goes on from an earlier answer in a new chat', async () => {
    await app.send('First?');
    await app.send('Second?');
    const { id, messages } = app.chat!;
    await app.branch(messages[1]!.id);
    expect(saved.get(app.chat!.id)).toMatchObject({ title: 'Branch: First?', messages: [{ text: 'First?' }, { text: 'answer' }] });
    expect(app.chat!.messages[0]!.id).not.toBe(messages[0]!.id);
    await app.branch(app.chat!.messages[1]!.id);
    expect(app.chat!.title).toBe('Branch: First? 2');
    expect(saved.get(id)!.messages).toHaveLength(4);
    expect(app.chats).toHaveLength(3);
  });
  it('shows a failed reply with its reason, and keeps the question', async () => {
    backend.streamChat = async function* () { throw new Error('GPU ran out of memory'); };
    await app.send('hi');
    expect(saved.get(app.chat!.id)!.messages).toMatchObject([{ text: 'hi' }, { end: 'failed', error: 'GPU ran out of memory' }]);
  });
  it('does not bring back a chat deleted while it was answering', async () => {
    let open!: () => void;
    const waiting = new Promise<void>((r) => (open = r));
    backend.streamChat = async function* (_, signal) {
      open();
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    };
    const sending = app.send('hi');
    await waiting;
    await app.removeChat(app.chat!.id);
    await sending;
    expect(saved.size).toBe(0);
    expect(app.chats).toEqual([]);
  });
  it('compares texts with an embedding model, and never chats with it', async () => {
    const asked: string[][] = [];
    backend.embed = async (texts) => { asked.push(texts); return { vectors: [[1, 0], [0, 1], [1, 0]].slice(0, texts.length), tokens: 9, ms: 3 }; };
    app.question = 'near';
    await app.compare();
    expect(asked).toEqual([]);
    app.models = [model, { ...model, id: 'e', chats: false, embeds: true }];
    await app.use('e');
    expect([app.screen, app.ready, app.canChat]).toEqual(['embeddings', true, false]);
    app.texts = 'a\n\nb\na';
    await app.compare();
    expect(asked).toEqual([['near', 'a', 'b']]);
    expect(app.comparison?.matches.map((m) => m.text)).toEqual(['b', 'a']);
    await app.send('hello');
    expect(app.chat).toBeNull();
    backend.embed = async () => { throw new Error('too long'); };
    await app.compare();
    expect([app.problem, app.comparing]).toEqual(['too long', false]);
    await app.use('m');
    expect([app.screen, app.canChat, app.comparison]).toEqual(['chat', true, null]);
  });
  it('puts a refused setting back and says why', async () => {
    await app.change({ port: 1 });
    expect(app.settings!.port).toBe(8080);
    expect(app.problem).toBe('bad port');
  });
});

describe('artifacts', () => {
  const kept: KeptArtifact[] = [];
  /** What the model says when it is asked for a change. */
  let says: Delta[] = [];
  let wished: ChatRequest[] = [];
  beforeEach(async () => {
    [kept.length, says, wished] = [0, [{ type: 'text', text: 'New part' }], []];
    backend.keepArtifact = async (one) => void kept.push(one);
    const usual = backend.streamChat;
    backend.streamChat = async function* (request, signal) {
      if (request.messages[0]!.id === 'change') { wished.push(request); yield* says; return; }
      if (request.messages.at(-1)!.text !== 'Make it') { yield* usual(request, signal); return; }
      yield { type: 'file', file: { name: 'Plan.md', text: '# One\n\nTwo' } };
      yield { type: 'text', text: 'Done.' };
    };
    await app.send('Make it', { files: [{ name: 'notes.txt', text: 'Skye' }] });
  });
  it('are kept in the library with the question and its files', () => {
    expect(kept).toEqual([{ name: 'Plan.md', text: '# One\n\nTwo', chat: app.chat!.id, model: 'Test', prompt: 'Make it', given: [{ name: 'notes.txt', text: 'Skye' }] }]);
    app.openArtifact('plan.md');
    expect(app.artifact).toMatchObject({ name: 'Plan.md', at: 0, versions: [{ by: 'Test', at: expect.any(Number) }] });
  });
  it('get versions from the person, which stay in the chat and in the library', async () => {
    app.openArtifact('Plan.md', 0);
    await app.saveVersion({ name: 'Plan.md', text: 'Mine', mine: true, chat: app.chat!.id });
    expect(app.artifact).toMatchObject({ at: 1, versions: [{ by: 'Test' }, { text: 'Mine', mine: true }] });
    expect(saved.get(app.chat!.id)!.messages.flatMap((m) => m.made ?? []).map((f) => f.text)).toEqual(['# One\n\nTwo', 'Mine']);
    expect(kept.at(-1)).toMatchObject({ text: 'Mine', mine: true, chat: app.chat!.id });
    // From the library, while another chat is open.
    const id = app.chat!.id;
    await app.openChat(null);
    expect(app.artifact).toBeNull();
    await app.saveVersion({ name: 'plan.MD', text: 'Later', mine: true, chat: id });
    expect(saved.get(id)!.messages.flatMap((m) => m.made ?? [])).toHaveLength(3);
    // Its chat is gone: the library still keeps it.
    await app.saveVersion({ name: 'Plan.md', text: 'Alone', mine: true, chat: 'gone' });
    expect([kept.at(-1)!.text, app.problem]).toEqual(['Alone', '']);
  });
  it('are changed by the model only at the marked place, and never by half', async () => {
    const text = '# One\n\nTwo';
    const part = { start: 7, end: 10 };
    expect(await app.rewrite('Plan.md', text, part, 'shorter')).toEqual({ text: '# One\n\nNew part' });
    // It may ask back. Then nothing is changed.
    says = [{ type: 'text', text: 'How short should it be?' }];
    expect(await app.rewrite('Plan.md', text, part, 'shorter')).toEqual({ question: 'How short should it be?' });
    expect(wished[0]).toMatchObject({ modelId: 'm', effort: 'off' });
    expect(wished[0]!.messages[0]!.text).toContain('\nTwo\n</file>\n\nRewrite this text: shorter. Answer');
    for (const [answer, why] of [[[{ type: 'text', text: 'Half' }, { type: 'full' }], 'had no room'], [[{ type: 'text', text: '  ' }], 'nothing that can be used'], [[{ type: 'text', text: 'Two' }], 'changed nothing']] as [Delta[], string][]) {
      says = answer;
      expect(await app.rewrite('Plan.md', text, part, 'x')).toBeNull();
      expect(app.problem).toContain(why);
      expect(app.rewriting).toBeNull();
    }
  });
  it('changed at a marked part, leave the wish and the answer in the chat', async () => {
    app.openArtifact('Plan.md');
    expect(await app.changePart({ start: 7, end: 10 }, ' shorter ')).toBe(true);
    const all = app.chat!.messages;
    expect(all.slice(-2)).toMatchObject([{ role: 'user', text: 'shorter', part: { name: 'Plan.md', text: 'Two' } }, { role: 'assistant', made: [{ name: 'Plan.md', text: '# One\n\nNew part', by: 'Test' }] }]);
    expect(app.artifact).toMatchObject({ at: 1, versions: [{}, { text: '# One\n\nNew part' }] });
    expect(kept.at(-1)).toMatchObject({ name: 'Plan.md', text: '# One\n\nNew part' });
    expect(saved.get(app.chat!.id)!.messages).toHaveLength(all.length);
    // A question back stands in the chat too, without a new version.
    says = [{ type: 'text', text: 'How short?' }];
    await app.changePart({ start: 7, end: 15 }, 'shorter');
    expect(app.chat!.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'How short?' });
    expect(app.artifact!.versions).toHaveLength(2);
    // Nothing came of it: nothing stands there.
    const before = app.chat!.messages.length;
    says = [{ type: 'text', text: ' ' }];
    expect([await app.changePart({ start: 0, end: 5 }, 'x'), app.chat!.messages.length]).toEqual([false, before]);
  });
  it('open from the library with their chat, also when that is gone', async () => {
    const made = { id: 'lib1', at: 5, began: 4, kind: 'artifact' as const, star: false, prompt: 'Make it', model: 'Test', settings: {}, by: 'app' as const, ms: 0, chat: app.chat!.id, files: [{ path: 'a', type: 'text/markdown', bytes: 1, name: 'Plan.md', by: 'Test' }, { path: 'b', type: 'text/markdown', bytes: 1, name: 'Plan.md', mine: true, at: 5 }], inputs: [{ path: 'c', type: 'text/plain', bytes: 1, name: 'notes.txt' }] };
    backend.madeText = async (_, path) => ({ a: 'first', b: 'second', c: 'Skye' })[path]!;
    const id = app.chat!.id;
    app.screen = 'library';
    await app.openChat(null);
    app.screen = 'library';
    await app.openMade(made);
    // Its own chat, and the page stays the library.
    expect([app.chat!.id, app.artifact!.name, app.screen]).toEqual([id, 'Plan.md', 'library']);
    app.leaveMade();
    expect([app.artifact, app.chat?.id]).toEqual([null, id]);
    await app.removeChat(id);
    await app.openMade(made);
    expect(app.chat!.messages).toMatchObject([{ role: 'user', text: 'Make it', files: [{ name: 'notes.txt', text: 'Skye' }] }, { role: 'assistant', made: [{ text: 'first', library: 'lib1' }, { text: 'second', mine: true }] }]);
    expect(app.artifact).toMatchObject({ at: 1, versions: [{}, { text: 'second' }] });
    // Only looked at: no chat comes of it.
    expect(app.chats).toEqual([]);
    app.leaveMade();
    expect(app.chat).toBeNull();
    // Changed, it is a version of the same thing in the library, and a real chat.
    await app.openMade(made);
    await app.changePart({ start: 0, end: 6 }, 'new');
    expect(kept.at(-1)).toMatchObject({ id: 'lib1', text: 'New part', chat: app.chat!.id });
    expect(app.chats).toHaveLength(1);
  });
  it('come from an answer too, when a page was asked for and only written down', async () => {
    const usual = backend.streamChat;
    backend.streamChat = async function* (request, signal) { if (/page|HTML/.test(request.messages.at(-1)!.text)) yield { type: 'text', text: 'Here:\n\n```html\n<!doctype html><title>Crust</title>\n```' }; else yield* usual(request, signal); };
    await app.openChat(null);
    await app.send('Build a web page for my bakery');
    expect(app.chat!.messages.at(-1)!.made).toMatchObject([{ name: 'Crust.html', by: 'Test' }]);
    expect(kept.at(-1)).toMatchObject({ name: 'Crust.html', prompt: 'Build a web page for my bakery' });
    // A question about HTML is only answered.
    await app.openChat(null);
    await app.send('What does HTML stand for?');
    expect(app.chat!.messages.at(-1)!.made).toBeUndefined();
  });
  it('made of a page in an answer become a file of the chat, once', async () => {
    const message = app.chat!.messages.at(-1)!;
    app.openCode(message, '<title>Tide clock</title>', 'html');
    app.openCode(message, '<title>Tide clock</title>\n', 'html');
    expect(app.artifact).toMatchObject({ name: 'Tide clock.html', versions: [{}] });
    expect(kept.filter((k) => k.name === 'Tide clock.html')).toHaveLength(1);
  });
});
