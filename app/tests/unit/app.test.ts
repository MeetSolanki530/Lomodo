import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/lib/app.svelte.ts';
import { REQUEST, cleanName } from '../../src/lib/naming.ts';
import type { AppEvent, Backend, Chat, ChatRequest, Settings } from '../../src/lib/backend/types.ts';

const model = { id: 'm', name: 'Test', short: 'test', chats: true, transcribes: false, whisper: false, decides: false, bytes: 1, quant: '', contextMax: 0, vision: true, audioIn: true, audioOut: false, thinking: true, embeds: false, licence: '' };
const status = (modelId: string | null): AppEvent => ({
  type: 'status',
  status: { state: modelId ? 'running' : 'stopped', modelId, resting: null, address: '', device: '', memoryUsed: 0, memoryTotal: 0, ramUsed: 0, ramTotal: 0, gpuLoad: 0, cpuLoad: 0, engine: '', voices: [], levels: [], stale: false, context: 8192 },
});

let saved: Map<string, Chat>;
let backend: Backend;
let app: App;
/** What the model answers when it is asked for the name of a chat. */
let name: string;
let asked: string[][];
beforeEach(async () => {
  [name, asked] = ['', []];
  saved = new Map();
  let emit: (event: AppEvent) => void = () => {};
  let settings: Settings = { port: 8080, network: false, key: 'k', folder: '', context: 4096, idleMinutes: 10, thinkTokens: 0, efforts: {}, hearing: 'normal' as const, microphone: '', thinkingSound: 'bells' as const, callThinks: false, callMusic: true, captions: true, voice: '', readAloud: false, theme: 'system', accent: 'green' as const, sidebar: true, autoLoad: true, tray: false, updates: true };
  backend = {
    onEvent(listener) { emit = listener; return () => {}; },
    chats: async () => [...saved.values()].map(({ messages: _, ...rest }) => rest),
    chat: async (id: string) => saved.get(id) ?? null,
    saveChat: async (chat: Chat) => void saved.set(chat.id, chat),
    renameChat: async (id: string, title: string) => void saved.set(id, { ...saved.get(id)!, title }),
    removeChat: async (id: string) => void saved.delete(id),
    settings: async () => settings,
    saveSettings: async (next: Settings) => { if (next.port < 1024) throw new Error('bad port'); settings = next; },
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
  it('takes only a name for a name', () => {
    expect(['"Tide times."', 'Topic: Flat tyre', '\n\n# **Brot backen**\nThis is why', '潮汐时间。', '  ', `This conversation is about ${'many things '.repeat(5)}`].map(cleanName)).toEqual(['Tide times', 'Flat tyre', 'Brot backen', '潮汐时间', '', '']);
    expect(['Conversation topic', 'Greeting', 'Casual greeting exchange', 'General chat'].map(cleanName)).toEqual(['', '', '', '']);
    expect(cleanName('Greeting cards for a wedding')).toBe('Greeting cards for a wedding');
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
