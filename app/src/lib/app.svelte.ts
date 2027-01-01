import { type Backend, type Made, type Character, type Chat, type ChatSummary, type ChatTool, type Complaint, type Project, type Skill, type Step, complaints } from './backend/types.ts';
import type { Decision, Download, ImageModel, Message, Model, Repo, Settings, Status, Update, WindowsVoice } from './backend/types.ts';
import { Studio } from './agents/studio.svelte.ts';
import { Aloud } from './aloud.svelte.ts';
import { Drawing } from './drawing.svelte.ts';
import { Planner } from './planner.svelte.ts';
import { RATE, playParts, samplesOf, spokenParts, toWav } from './audio.ts';
import { Call } from './call/call.svelte.ts';
import { voiceFor } from './call/languages.ts';
import { kindOf, linkIn, wordsOf } from './call/page.ts';
import { phrasesOf } from './call/phrases.ts';
import type { Phrase } from './call/tune.ts';
import { type Kind, questionFrom } from './decisions.ts';
import { writesSpeech } from './endpoints.ts';
import { titleFrom } from './format.ts';
import { spokenTo } from './faces.ts';
import { keyOf, namedIn, speaksOfSkill, useOf } from './tools.ts';
import { heardBy } from './heard.ts';
import { wantsFile } from './wants.ts';
import { artifactsOf, lookOf, nameFor, wholeIn } from './artifacts.ts';
import { type Part as Passage, asksBack, partFrom, replaced, wishFor } from './rewrite.ts';
import { nameOf } from './naming.ts';
import { placeNow } from './room.ts';
import type { CHARACTERS, SKILLS } from './samples.ts';
import { saveAs } from './saving.ts';
import { strings } from './strings.ts';
import { Toasts } from './toasts.svelte.ts';
import { choiceOf, choicesOf } from './thinking.ts';
import { type Comparison, compare, linesOf } from './similarity.ts';
import { type Transcript, isSilent, joinText, splitSpeech } from './transcript.ts';

/** The topics of the Settings page. */
export const PARTS = ['models', 'sound', 'dictation', 'tools', 'ratings', 'apps', 'look', 'updates', 'engine', 'logs'] as const;
export type Part = (typeof PARTS)[number];
export type Screen = 'chat' | 'project' | 'skills' | 'characters' | 'talk' | 'transcribe' | 'speech' | 'images' | 'embeddings' | 'decisions' | 'agents' | 'tools' | 'library' | 'tasks' | 'history' | 'models' | 'downloads' | 'api' | 'settings';
/** The tabs of the Playground. */
export const PLAY = ['characters', 'agents', 'tools', 'skills', 'transcribe', 'speech', 'images', 'embeddings', 'decisions', 'api'] as const satisfies Screen[];
export const inPlay = (screen: Screen) => (PLAY as readonly Screen[]).includes(screen);
/** Bytes of a model of about three billion numbers, in the usual sizes. */
const SMALL = 2.2e9;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** State shared by the screens. It only talks to the Backend interface. */
export class App {
  screen = $state<Screen>('chat');
  /** The tabs of the Playground stay in sight until one is chosen. */
  tabsOpen = $state(true);
  /** Goes to a page as the menu does: to its start, and not to what was open in it. */
  visit(screen: Screen) {
    if (screen === 'skills') this.skill = null;
    if (screen === 'characters') this.persona = null;
    if (screen === 'chat' && this.screen === 'project') this.projectId = null;
    this.screen = screen;
  }
  status = $state<Status | null>(null);
  models = $state<Model[]>([]);
  downloads = $state<Download[]>([]);
  /** Of the last answer in the chat. */
  speed = $state<{ modelId: string; perSecond: number } | null>(null);
  /** A newer version of the app itself. */
  update = $state<Update>({ state: 'unknown' });
  chats = $state<ChatSummary[]>([]);
  chat = $state<Chat | null>(null);
  settings = $state<Settings | null>(null);
  skills = $state<Skill[]>([]);
  projects = $state<Project[]>([]);
  characters = $state<Character[]>([]);
  /** The character whose page is open. '' is a new one, null the list. */
  persona = $state<string | null>(null);
  /** The character of a chat that has not begun, and which of its first messages. */
  characterId = $state<string | null>(null);
  beginning = $state(0);
  /** The project whose page is open. */
  projectId = $state<string | null>(null);
  /** The skill whose page is open. '' is a new one, null the list. */
  skill = $state<string | null>(null);
  /** Skills picked for a chat that has not begun. */
  picked = $state<string[]>([]);
  /** The chat that is being answered, which need not be the open one. The engine does one thing at a time. */
  answering = $state<string | null>(null);
  #live: Chat | null = null;
  /** What was typed and not sent, for each chat. */
  readonly drafts = new Map<string, string>();
  /** Fields whose message leaves by itself as soon as it can, also when one looked at another page meanwhile. */
  readonly leaving = new Set<string>();
  /** The chat whose answer waits for a yes or no. */
  asksIn = $state<string | null>(null);
  /** Forms that were left before they were saved. */
  readonly forms = new Map<string, unknown>();
  /** The chat in the list that asks whether it should be deleted. One at a time. */
  deleting = $state<string | null>(null);
  /** What chats can use, and those picked with @ for a chat that has not begun. */
  tools = $state<ChatTool[]>([]);
  pickedTools = $state<string[]>([]);
  /** The part of a long text that is read now. */
  partly = $state<{ part: number; of: number } | null>(null);
  /** Letters of the file that the model writes now. */
  writing = $state(0);
  problem = $state('');
  /** What is open beside the chat. Without a version it is the newest. */
  shown = $state<{ name: string; at: number | null } | null>(null);
  /** Counts up when the library is chosen again in the menu, which closes what is open there. */
  shelf = $state(0);
  /** Counts up when the library changes. */
  made = $state(0);
  imageModels = $state.raw<ImageModel[]>([]);
  /** The list has arrived, so an empty one means that there is none. */
  imagesKnown = $state(false);
  /** Only the window of the app can make a PDF. */
  readonly inWindow = '__TAURI_INTERNALS__' in globalThis;
  /** The answer being read aloud. */
  speaking = $state<string | null>(null);
  /** What is typed in the search for models. */
  query = $state('');
  kind = $state<Repo['kind'] | 'draw' | ''>('');
  onlyFits = $state(true);
  /** The topic that is open in Settings. Without one the page shows all of them. */
  part = $state<Part | ''>('');
  /** Opens a page by its address, such as settings/logs. */
  show(page: string) {
    const [screen, part] = page.split('/');
    this.part = PARTS.find((one) => one === part) ?? '';
    this.visit(screen as Screen);
  }
  /** The Embeddings page: kept while other pages are open. */
  texts = $state('');
  question = $state('');
  comparison = $state.raw<Comparison | null>(null);
  comparing = $state(false);
  /** The Decisions page. */
  deciding = $state<{ state: string; question: string; answers: string; kind: Kind }>({ state: '', question: '', answers: '', kind: 'noul' });
  decision = $state.raw<{ question: string; answer: Decision; tokens: number; ms: number } | null>(null);
  busyDeciding = $state(false);
  /** The Transcribe page. */
  transcript = $state<Transcript | null>(null);
  transcribing = $state(false);

  /** The Agents page. */
  readonly studio = new Studio(this);
  /** Words for the message box of the next chat, from an example. */
  words = '';
  /** What has just happened. */
  readonly toasts = new Toasts();
  /** The page Text to speech. */
  readonly aloud = new Aloud(this);
  readonly drawing = new Drawing(this);
  readonly planner = new Planner(this);

  /** The Talk page: the call that goes on, or the last one. */
  call = $state.raw<Call | null>(null);

  /** The project that the page or the open chat belongs to. */
  project = $derived(this.projects.find((p) => p.id === (this.screen === 'project' ? this.projectId : this.chat?.project)) ?? null);
  /** Who answers in the open chat, or in the one that begins now. */
  character = $derived(this.characters.find((c) => c.id === (this.chat ? this.chat.character : this.characterId)) ?? null);
  /** The open chat is being answered. */
  replying = $derived(this.answering !== null && this.answering === this.chat?.id);
  artifact = $derived.by(() => {
    if (!this.shown) return null;
    const found = artifactsOf(this.chat?.messages ?? []).find((a) => a.name.toLowerCase() === this.shown!.name);
    return found ? { name: found.name, versions: found.versions, at: this.shown.at ?? found.versions.length - 1 } : null;
  });
  /** What it says at the start. */
  opening = $derived.by(() => {
    const all = this.character ? [this.character.first, ...this.character.firsts].filter(Boolean) : [];
    return all.length ? spokenTo(all[this.beginning % all.length]!, this.character!.name) : '';
  });
  /** Skills of the open chat, without those that are gone or switched off. */
  chosen = $derived((this.chat ? this.chat.skills ?? [] : this.picked).filter((name) => this.skills.some((s) => s.name === name && s.on)));

  chosenTools = $derived((this.chat ? this.chat.tools : this.pickedTools) ?? []);

  /** Unloaded because nobody used it, but still the chosen model. */
  resting = $derived(this.status?.state === 'stopped' ? this.status.resting : null);
  model = $derived(this.models.find((m) => m.id === (this.status?.modelId ?? this.resting)) ?? null);
  ready = $derived(this.status?.state === 'running' && this.model !== null);
  /** Can be used now. A resting model loads itself when it is needed. */
  usable = $derived(this.ready || (this.resting !== null && this.model !== null));
  /** Tokens that the model can keep in mind, or will after it is loaded. */
  context = $derived(this.status?.context || this.settings?.context || 8192);
  canChat = $derived(this.usable && this.model!.chats);


  canTalk = $derived(this.canChat && this.model!.audioIn);
  /** Read answers aloud on the Talk page for models without a voice. */
  windowsVoices = $state.raw<WindowsVoice[] | null>(null);
  /** A call is being set up. */
  calling = $state(false);
  /** The call that the Call page shows, one of the list in the menu. */
  openedCall = $state<string | null>(null);
  calls = $derived(this.chats.filter((c) => c.call));
  talking = $derived(this.call !== null && this.call.state !== 'ended');

  running = $derived(this.downloads.filter((d) => d.state === 'downloading' || d.state === 'checking').length);

  #reply: AbortController | null = null;
  #voice: AbortController | null = null;
  #naming: AbortController | null = null;
  /** Names that the model gave. One that a person typed is never replaced. */
  #named = new Map<string, string>();
  #listening: AbortController | null = null;
  #opening = 0;
  /** The last news of the service. This page may know of an unloading before that. */
  #told: Status | null = null;
  #off: () => void;

  constructor(readonly backend: Backend) {
    this.#off = backend.onEvent((event) => {
      if (event.type === 'status') {
        const before = this.status;
        this.toasts.model(this.#told, event.status, this.models, this.context, this.settings?.runOn === 'cpu');
        this.#told = event.status;
        if (before && Boolean(before.paused) !== Boolean(event.status.paused)) this.toasts.tell(event.status.paused ? strings.toasts.apiOff : strings.toasts.apiOn, 'plain', 'api');
        this.status = event.status;
        this.#follow();
      } else if (event.type === 'downloads') { this.toasts.downloads(this.downloads, event.downloads, this.screen === 'downloads'); this.downloads = event.downloads; }
      else if (event.type === 'models') {
        this.models = event.models;
        // The page was opened while a model loads, and its name comes only now.
        if (this.loading && !this.loading.name) this.loading.name = event.models.find((m) => m.id === this.loading!.id)?.name ?? '';
      }
      else if (event.type === 'update') this.update = event.update;
      // While a change of this page is on its way, what comes back may still be older.
      else if (event.type === 'settings') { if (this.settings && !this.#changing) this.settings = event.settings; }
      else if (event.type === 'show') this.show(event.page);
      else if (event.type === 'skills') this.skills = event.skills;
      else if (event.type === 'projects') this.projects = event.projects;
      else if (event.type === 'library') this.made++;
      else if (event.type === 'tasks') [this.planner.tasks, this.planner.runs, this.planner.known, this.planner.now] = [event.tasks, event.runs, true, Date.now()];
      else if (event.type === 'notice') this.toasts.tell(`${event.title}. ${event.text}`, event.tone, 'task');
      else if (event.type === 'imageModels') [this.imageModels, this.imagesKnown] = [event.models, true];
      else if (event.type === 'making') {
        // Also when another app asked for it, because it makes the whole PC slower.
        if (event.making?.on === 'cpu' && this.drawing.making?.on !== 'cpu' && this.settings?.runOn !== 'cpu') this.toasts.tell(strings.images.onCpu, 'cpu', 'image');
        this.toasts.image(event.loaded, this.imageModels, this.settings?.runOn === 'cpu');
        [this.drawing.making, this.drawing.coming, this.drawing.loaded, this.toasts.drawing] = [event.making, event.coming, event.loaded, event.making !== null];
      }
      else if (event.type === 'characters') this.characters = event.characters;
      else this.studio.onEvent(event.event);
    });
  }

  async start() {
    await this.attempt(async () => {
      [this.chats, this.settings] = await Promise.all([this.backend.chats(), this.backend.settings()]);
    });
    void this.findTools();
  }

  close() {
    this.#off();
    this.toasts.close();
    this.call?.hangUp();
    this.stopTranscribing();
    this.aloud.stop();
    this.silence();
    this.stop();
  }

  async findVoices() {
    this.windowsVoices ??= await this.backend.windowsVoices().catch(() => []);
  }

  /** The words a model says while it thinks. Made before a call, because then the engine is free. */
  #phrases: { model: string; made: Promise<Phrase[]>; control: AbortController } | null = null;
  preparePhrases() {
    const { model, settings } = this;
    if (!this.ready || !model?.audioOut || !model.audioIn || settings?.thinkingSound !== 'voice' || this.talking || this.answering || this.#phrases?.model === model.id) return;
    this.#phrases?.control.abort();
    const control = new AbortController();
    this.#phrases = { model: model.id, control, made: phrasesOf(this.backend, model, settings.voice, control.signal).catch(() => []) };
  }

  async startCall() {
    if (this.talking || this.calling) return;
    this.calling = true;
    this.#naming?.abort();
    try {
      // Calling again also works when the model was unloaded, or another one was loaded meanwhile.
      const last = this.models.find((m) => m.id === this.call?.model.id);
      if (!this.canTalk && last) await this.load(last.id);
      if (!this.canTalk) return;
      this.stop();
      this.stopTranscribing();
      this.silence();
      if (!this.ready) await this.load(this.model!.id);
      if (!this.ready) return;
      const model = this.model!;
      const { settings } = this;
      this.preparePhrases();
      // The one that is made now is finished first. The others can wait for the next call.
      const prepared = this.#phrases?.model === model.id ? this.#phrases : null;
      const free = setTimeout(() => prepared?.control.abort(), 300);
      const phrases = prepared?.made.finally(() => { clearTimeout(free); if (prepared.control.signal.aborted && this.#phrases === prepared) this.#phrases = null; });
      const call = new Call(this.backend, model, this.status!.context, undefined, {
        hearing: settings?.hearing, microphone: settings?.microphone, tune: settings?.thinkingSound, music: settings?.callMusic,
        pace: settings?.callPace, voice: model.audioOut ? (this.status!.voices.includes(settings?.voice ?? '') ? settings!.voice : '') : settings?.windowsVoice, voices: this.status!.voices,
        effort: settings?.callThinks ? this.#thinkingOf(model) : 'off',
      });
      call.voiceStops = this.call?.voiceStops ?? true;
      call.onended = () => void this.#keepCall(call);
      this.call = call;
      this.screen = 'talk';
      await this.call.start(phrases);
    } finally { this.calling = false; }
  }
  /** As in the chat, but at least on. */
  #thinkingOf(model: Model) { const effort = this.effortOf(model); return effort === 'off' ? 'on' : effort; }

  /** A page behind a link is being read for the call. */
  reading = $state(false);
  /** A typed question. A model in a call cannot open a link, so the app reads the page for it. */
  async sayInCall(text: string) {
    const { call } = this;
    const url = linkIn(text);
    if (!call || !url) return call?.say(text);
    this.reading = true;
    const page = await this.backend.tryTool({ from: 'own', name: 'read_web_page', ask: false }, { url }, '')
      .then((got) => `The link is ${kindOf(url)}. The app read this there for you:\n${wordsOf(got.text)}\n\nSay what it is and answer from this text only. You did not see or hear it yourself, so do not guess more.`, (error) => `The link is ${kindOf(url)}, but it could not be opened: ${reason(error)} Say so.`);
    this.reading = false;
    if (this.call === call) call.say(text, page);
  }

  setHearing(hearing: Settings['hearing']) {
    if (this.call) this.call.hearing = hearing;
    return this.change({ hearing });
  }
  setMicrophone(microphone: string) {
    if (this.talking) void this.call!.use(microphone);
    return this.change({ microphone });
  }
  setThinkingSound(thinkingSound: Settings['thinkingSound']) {
    this.call?.setTune(thinkingSound);
    return this.change({ thinkingSound });
  }
  setCallMusic(callMusic: boolean) {
    this.call?.setMusic(callMusic);
    return this.change({ callMusic });
  }
  setCallPace(callPace: number) {
    if (this.call) this.call.pace = callPace;
    return this.change({ callPace });
  }
  /** A voice of Windows speaks from the next sentence. A model takes another voice of its own only when a call begins. */
  setCallVoice(name: string) {
    this.call?.setVoice(name);
    if (this.call?.model.audioOut) return this.change({ voice: name });
    return this.change({ windowsVoice: name });
  }
  setCallThinks(callThinks: boolean) {
    if (this.call) this.call.effort = callThinks ? this.#thinkingOf(this.call.model) : 'off';
    return this.change({ callThinks });
  }

  /** Every call with an answer is kept, with its sound. */
  async #keepCall(call: Call) {
    const messages = call.messages();
    if (!messages.length) return;
    const title = titleFrom(messages.find((m) => m.role === 'assistant')!.text);
    const chat: Chat = { id: crypto.randomUUID(), title, updated: Date.now(), messages, call: { model: call.model.name, began: call.began, seconds: call.seconds, answers: call.answers, usual: Math.round(call.usual) } };
    if (await this.attempt(() => this.#save(chat)) && this.call === call) this.openedCall = chat.id;
    // The questions are only sound, so the answers have to be enough.
    const said = messages.filter((m) => m.text).map((m) => (m.role === 'user' ? `Me: ${m.text}` : m.text)).join('\n');
    await this.#name(chat.id, title, [{ id: '', role: 'user', text: `This was said in a call:\n${said.slice(0, 4000)}` }]);
  }

  /** Lets the model name a chat that still has the name 'title', which nobody typed. Quietly, and only while nothing else needs the model. */
  async #name(id: string, title: string, messages: Message[]) {
    if (!this.ready || !this.model?.chats || this.answering || this.talking) return;
    this.#naming?.abort();
    const control = new AbortController();
    this.#naming = control;
    const name = await nameOf(this.backend.streamChat, this.model.id, messages, control.signal);
    if (this.#naming === control) this.#naming = null;
    if (!name || control.signal.aborted || this.chats.find((c) => c.id === id)?.title !== title) return;
    this.#named.set(id, name);
    await this.renameChat(id, name);
  }
  /** After the first answer. After a greeting there is no topic yet, so it is tried again until there is one, at most five times. A name from the first words of a chat becomes better after the second answer. */
  #nameChat(chat: Chat) {
    const asked = chat.messages.filter((m) => m.role === 'user');
    const first = asked[0]?.text ?? '';
    const given = [titleFrom(first), titleFrom(chat.messages.find((m) => m.role === 'assistant')?.text.replace(/[*#`_]/g, '') ?? ''), this.#named.get(chat.id)];
    if (!given.includes(chat.title)) return;
    if (this.#named.has(chat.id) ? asked.length !== 2 || first.length > 24 : asked.length > 5) return;
    return this.#name(chat.id, chat.title, $state.snapshot(chat.messages) as Message[]);
  }

  /** A copy of a call, where it goes on in writing. */
  async goOnAsChat(id: string) {
    const kept = await this.backend.chat(id);
    if (!kept) return;
    const { call: _, ...rest } = kept;
    const chat: Chat = { ...rest, id: crypto.randomUUID(), messages: kept.messages.map(({ spoken: __, ...m }) => m) };
    if (await this.attempt(() => this.#save(chat))) await this.openChat(chat.id);
  }

  /** Writes down what the person said in a call. */
  async writeCallDown(chat: Chat, signal: AbortSignal) {
    await this.attempt(async () => {
      for (const message of chat.messages) {
        if (message.role !== 'user' || message.text || !message.audio?.length || signal.aborted) continue;
        const parts: string[] = [];
        for (const sound of message.audio) parts.push(await this.backend.transcribe(await (await fetch(sound)).blob(), signal));
        message.text = parts.join(' ').trim();
      }
    });
    const saved = $state.snapshot(chat) as Chat;
    await this.attempt(() => this.backend.saveChat(saved));
  }

  /** An empty chat that is there already stays, with what was chosen for it. */
  newChat() {
    if (this.chat || this.character || this.project) void this.openChat(null);
    else this.visit('chat');
  }

  /** Shows what was said in a call. */
  openCall(id: string) {
    this.openedCall = id;
    this.visit('talk');
  }
  /** The page to begin a call. One that goes on stays, and so does the reason why the last one ended, until it was seen. */
  newCall() {
    if (this.screen === 'talk' || !this.call?.note) {
      this.openedCall = null;
      if (this.call?.state === 'ended') this.call = null;
    }
    this.visit('talk');
  }

  /** The one that is being answered is further than what is saved of it. */
  async #chatOf(id: string) { return this.#live?.id === id ? this.#live : this.backend.chat(id); }

  async openChat(id: string | null) {
    // The answer that is being written there goes on.
    if (id && this.chat?.id === id && this.replying) { this.screen = this.character ? 'characters' : 'chat'; return; }
    // An answer in another chat goes on there.
    this.silence();
    this.persona = null;
    if (this.chat?.id !== id) this.closeArtifact();
    const known = this.chats.find((c) => c.id === id);
    this.screen = known && this.ofCharacter(known) ? 'characters' : 'chat';
    this.characterId = null;
    this.picked = [];
    this.pickedTools = [];
    const turn = ++this.#opening;
    await this.attempt(async () => {
      const chat = id ? await this.#chatOf(id) : null;
      if (turn === this.#opening) this.chat = chat;
    });
  }

  async renameChat(id: string, name: string) {
    const title = name.trim().slice(0, 100);
    const known = this.chats.find((c) => c.id === id);
    if (!title || !known || title === known.title) return;
    const saved = await this.attempt(() => this.backend.renameChat(id, title));
    if (!saved) return;
    this.chats = this.chats.map((c) => (c.id === id ? { ...c, title } : c));
    // An answer that is being written saves its chat again, also when another one is open.
    for (const chat of [this.chat, this.#live]) if (chat?.id === id) chat.title = title;
  }

  async removeChat(id: string) {
    const title = this.chats.find((c) => c.id === id)?.title ?? '';
    // First out of the list: an answer that ends now would save its chat again.
    this.chats = this.chats.filter((c) => c.id !== id);
    this.deleting = null;
    this.drafts.delete(id);
    if (this.answering === id) this.stop();
    if (this.chat?.id === id) { if (this.character) this.#meet(this.character.id); else await this.openChat(null); }
    await this.#written;
    if (await this.attempt(() => this.backend.removeChat(id))) this.toasts.tell(strings.toasts.removed(title));
  }
  /** What is written of an answer so far is on its way to the disk. */
  #written: Promise<unknown> = Promise.resolve();

  /** Begins a chat with a character, with its own model when it has one. */
  async openCharacter(id: string) {
    this.#meet(id);
    this.persona = null;
    this.screen = 'characters';
    const model = this.models.find((m) => m.id === this.character?.model && m.chats);
    if (model && model.id !== this.model?.id) await this.load(model.id);
  }
  /** Adds an example to the skills, and opens a chat with it and a question that shows what it does. */
  async trySkill({ name, description, text, ask }: (typeof SKILLS)[number]) {
    if (!this.skills.some((s) => s.name === name)) {
      if (!(await this.attempt(() => this.backend.saveSkill(null, { name, description, text })))) return;
      this.skills = await this.backend.skills();
    }
    this.words = ask;
    await this.openChat(null);
    await this.pick(name);
  }
  /** Adds an example to the characters, and opens a chat with it. */
  async tryCharacter(one: (typeof CHARACTERS)[number]) {
    let id = '';
    if (!(await this.attempt(async () => { ({ id } = await this.backend.saveCharacter({ ...structuredClone(one), id: crypto.randomUUID() })); this.characters = await this.backend.characters(); }))) return;
    await this.openCharacter(id);
  }
  /** Chats with characters have their own page, and are not among the others. */
  ofCharacter({ character }: Pick<ChatSummary, 'character'>) { return character !== undefined && this.characters.some((c) => c.id === character); }
  /** Nothing is said yet, to this character or to none. */
  #meet(id: string | null) {
    this.silence();
    this.#opening++;
    this.chat = null;
    this.picked = [];
    this.pickedTools = [];
    this.characterId = id;
    this.beginning = 0;
  }
  /** Back to the list of all. A chat without a character stays open for its own page. */
  leaveCharacter() { if (this.character) this.#meet(null); }
  async removeCharacter(id: string): Promise<boolean> {
    if (this.character?.id === id) this.#meet(null);
    const name = this.characters.find((c) => c.id === id)?.name ?? '';
    if (!(await this.attempt(() => this.backend.removeCharacter(id)))) return false;
    this.toasts.tell(strings.toasts.removed(name));
    // Its chats stay, as chats like any other.
    this.chats = this.chats.map((c) => (c.character === id ? { ...c, character: undefined } : c));
    if (this.#live?.character === id) this.#live.character = undefined;
    return true;
  }
  /** Opens the page of a project. */
  async openProject(id: string) {
    await this.openChat(null);
    this.projectId = id;
    this.screen = 'project';
  }
  async saveProject(project: Project): Promise<boolean> { return this.attempt(() => this.backend.saveProject($state.snapshot(project) as Project)); }
  async removeProject(id: string, chats: 'keep' | 'delete') {
    if (this.chat?.project === id && chats === 'delete') await this.openChat(null);
    const name = this.projects.find((p) => p.id === id)?.name ?? '';
    if (!(await this.attempt(() => this.backend.removeProject(id, chats)))) return;
    this.toasts.tell(strings.toasts.removed(name));
    this.chats = this.chats.flatMap((c) => (c.project !== id ? [c] : chats === 'delete' ? [] : [{ ...c, project: undefined }]));
    for (const chat of [this.chat, this.#live]) if (chat?.project === id) chat.project = undefined;
    if (this.projectId === id) { this.projectId = null; if (this.screen === 'project') this.screen = 'chat'; }
  }
  async moveChat(id: string, project: string | null) {
    if (!(await this.attempt(() => this.backend.moveChat(id, project)))) return;
    this.toasts.tell(strings.toasts.moved(this.chats.find((c) => c.id === id)?.title ?? '', this.projects.find((p) => p.id === project)?.name ?? ''));
    this.chats = this.chats.map((c) => (c.id === id ? { ...c, project: project ?? undefined } : c));
    for (const chat of [this.chat, this.#live]) if (chat?.id === id) chat.project = project ?? undefined;
  }

  /** Puts a skill on the open chat, or takes it off. */
  async pick(name: string, on = true) {
    if (on && !this.skills.some((s) => s.name === name && s.on)) return;
    const now = this.chosen;
    const next = on ? (now.includes(name) ? now : [...now, name]) : now.filter((s) => s !== name);
    if (!this.chat) { this.picked = next; return; }
    const { chat } = this;
    chat.skills = next;
    // An answer saves the chat when it is done.
    if (this.answering !== chat.id && chat.messages.length) await this.attempt(() => this.backend.saveChat($state.snapshot(chat) as Chat));
  }

  /** Asks which tools there are. 'connect' also starts the servers of the person. */
  async findTools(connect = false) { this.tools = await this.backend.chatTools(connect).catch(() => this.tools); }
  /** Lets the model of the open chat always use a tool, or takes it away. */
  async pickTool(key: string, on = true) {
    const next = on ? [...new Set([...this.chosenTools, key])] : this.chosenTools.filter((k) => k !== key);
    if (!this.chat) { this.pickedTools = next; return; }
    const { chat } = this;
    chat.tools = next;
    if (this.answering !== chat.id && chat.messages.length) await this.attempt(() => this.backend.saveChat($state.snapshot(chat) as Chat));
  }
  /** Answers the question whether a tool may run. */
  #agree: ((yes: boolean) => void) | null = null;
  #trusted = new Set<string>();
  async allow(yes: boolean, key?: string) {
    const answer = this.#agree;
    this.#agree = null;
    // From now on in this chat, until the app is closed.
    if (yes && key && this.chat) { this.#trusted.add(`${this.chat.id} ${key}`); await this.pickTool(key); }
    answer?.(yes);
  }
  /** Does what the model called. Null means that the person refused. */
  async #use(key: string, input: Record<string, unknown>, free: boolean, step: (change: Partial<Step>) => void, signal: AbortSignal): Promise<string | null> {
    if (!free) {
      step({ state: 'asks' });
      this.asksIn = this.answering;
      const yes = await new Promise<boolean>((resolve) => { this.#agree = resolve; signal.addEventListener('abort', () => resolve(false), { once: true }); }).finally(() => { this.asksIn = null; });
      if (!yes) return null;
      step({ state: 'runs', by: this.#trusted.has(`${this.answering} ${key}`) ? 'chat' : 'now' });
    }
    const { from, name } = useOf(key);
    if (from === 'skill') return this.#program(name, input, signal);
    const { text, media } = await this.backend.tryTool(useOf(key), input, '');
    return text || (media?.length ? 'It gave a picture or a recording, which cannot be read here.' : '');
  }

  /** Runs a program of a skill. The text files of this chat lie beside it. It ends when the person stops the answer. */
  async #program(name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<string> {
    const id = crypto.randomUUID();
    const stop = () => void this.backend.stopProgram(id).catch(() => {});
    signal.addEventListener('abort', stop, { once: true });
    const given = ($state.snapshot((this.#live ?? this.chat)?.messages ?? []) as Message[]).flatMap((m) => [...m.files ?? [], ...m.made ?? []]).map(({ name: file, text }) => ({ name: file, text }));
    try { return await this.backend.useProgram(id, name, input, given); } finally { signal.removeEventListener('abort', stop); }
  }

  /** Opens what a model made in this chat. Without a version it is the newest, also when a newer one comes. */
  openArtifact(name: string, at: number | null = null) { this.shown = { name: name.toLowerCase(), at }; }
  /** Opens a page or drawing that the model only wrote into its answer. From then on it is a file of this chat. */
  openCode(message: Message, text: string, ending: 'html' | 'svg', show = true) {
    const chat = this.chat;
    if (!chat) return;
    const known = artifactsOf(chat.messages).find((a) => a.versions.some((v) => v.text.trim() === text.trim()));
    if (known) return this.openArtifact(known.name);
    const name = nameFor(text, ending);
    const by = this.model?.name;
    message.made = [...message.made ?? [], { name, text, changed: true, ...(message.at ? { at: message.at } : {}), ...(by ? { by } : {}) }];
    if (show) this.openArtifact(name);
    this.#keep(chat, { name, text });
    void this.attempt(() => this.#save(chat));
  }
  showVersion(at: number) { if (this.shown) this.shown.at = at === this.artifact!.versions.length - 1 ? null : at; }
  closeArtifact() { this.shown = null; }
  /** Into the library, with the question it was made for. */
  #keep(chat: Chat, file: { name: string; text: string; mine?: boolean }) {
    const question = ($state.snapshot(chat.messages) as Message[]).findLast((m) => m.role === 'user');
    const id = this.#idOf(chat, file.name);
    void this.attempt(() => this.backend.keepArtifact({ ...file, ...(id ? { id } : {}), chat: chat.id, model: this.model?.name ?? '', prompt: question?.text ?? '', ...(question?.files ? { given: question.files } : {}), ...(question?.images ? { images: question.images } : {}) }));
  }
  /** Its place in the library, when the chat was begun from there. */
  #idOf(chat: Chat | null, name: string) { return chat?.messages.flatMap((m) => m.made ?? []).find((f) => f.library && f.name.toLowerCase() === name.toLowerCase())?.library; }

  /** The place in the library of what is open. */
  libraryOf(name: string) { return this.#idOf(this.chat, name); }

  /** Opens something from the library with its chat beside it. Without one, the chat is built again from what the library kept. */
  async openMade(made: Made) {
    const name = made.files.at(-1)!.name ?? '';
    const turn = ++this.#opening;
    await this.attempt(async () => {
      const old = made.chat && this.chats.some((c) => c.id === made.chat) ? (this.chat?.id === made.chat ? this.chat : await this.#chatOf(made.chat)) : null;
      const has = old?.messages.some((m) => m.made?.some((f) => f.name.toLowerCase() === name.toLowerCase()));
      const chat = has ? old! : await this.#rebuilt(made, name);
      if (turn !== this.#opening) return;
      if (this.chat?.id !== chat.id) {
        this.silence();
        [this.characterId, this.picked, this.pickedTools] = [null, [], []];
        this.chat = chat;
      }
      this.openArtifact(name);
    });
  }
  async #rebuilt(made: Made, name: string): Promise<Chat> {
    const text = (path: string) => this.backend.madeText(made.id, path);
    const files = await Promise.all(made.inputs.filter((f) => f.type.startsWith('text/')).map(async (f) => ({ name: f.name ?? '', text: await text(f.path) })));
    const versions = await Promise.all(made.files.map(async (f, i) => ({ name, text: await text(f.path), library: made.id, ...(i ? { changed: true } : {}), ...(f.at ?? made.began ? { at: (f.at ?? made.began)! } : {}), ...(f.by ? { by: f.by } : {}), ...(f.mine ? { mine: true } : {}) })));
    return { id: crypto.randomUUID(), title: name, updated: made.at, messages: [{ id: crypto.randomUUID(), role: 'user', text: made.prompt || name, ...(files.length ? { files } : {}) }, { id: crypto.randomUUID(), role: 'assistant', text: '', made: versions, ...(await this.#ofTask(made)) }] };
  }
  /** What a task made has the tools of its run beside it, and the way to all steps of it. */
  async #ofTask({ id }: Made): Promise<Pick<Message, 'steps' | 'task'>> {
    const run = this.planner.runs.find((r) => r.made === id);
    if (!run) return {};
    const parts = await Promise.all(run.runs.map((one) => this.backend.run(one).catch(() => null)));
    const steps = parts.flatMap((p) => p?.steps ?? []).filter((s) => s.kind === 'tool').map((s) => ({
      tool: keyOf({ from: (s.from ?? 'own') as 'own', name: s.name }), by: 'task' as const, ms: (s.ended ?? s.began) - s.began, ...(s.state === 'failed' ? { state: 'failed' as const } : {}), output: s.error ?? String(s.output ?? ''),
      input: Object.entries((s.input ?? {}) as Record<string, unknown>).map(([name, value]) => `${name}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n'),
    }));
    return { ...(steps.length ? { steps } : {}), task: { id: run.task, run: run.id, name: run.name } };
  }
  /** Leaves it. A chat that was only built again and never used is no chat. */
  leaveMade() {
    this.closeArtifact();
    if (this.chat && !this.replying && !this.chats.some((c) => c.id === this.chat!.id)) this.chat = null;
  }

  /** Lets the model change a marked part. The wish and what came of it stand in the chat. */
  async changePart(part: Passage, wish: string): Promise<boolean> {
    const [chat, artifact] = [this.chat, this.artifact];
    if (!chat || !artifact) return false;
    const { name } = artifact;
    const text = artifact.versions[artifact.at]!.text;
    const at = Date.now();
    const came = await this.rewrite(name, text, part, wish);
    if (!came) return false;
    chat.messages.push({ id: crypto.randomUUID(), role: 'user', text: wish.trim(), at, part: { name, text: text.slice(part.start, part.end).trim() } });
    const library = this.#idOf(chat, name);
    const by = this.model?.name;
    chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', at: Date.now(), tookMs: Date.now() - at, text: came.question ?? strings.artifacts.partDone, ...(came.text === undefined ? {} : { made: [{ name, text: came.text, at: Date.now(), ...(by ? { by } : {}), ...(library ? { library } : {}) }] }) });
    if (came.text !== undefined) { this.#keep(chat, { name, text: came.text }); if (this.shown) this.shown.at = null; }
    await this.attempt(() => this.#save(chat));
    return true;
  }

  /** Keeps a changed artifact as its next version: in its chat, so that the model knows it, and in the library. */
  async saveVersion({ name, text, mine, chat: id = '', prompt = '', library: known }: { name: string; text: string; mine: boolean; chat?: string; prompt?: string; /** From before it was closed. */ library?: string }) {
    const by = this.model?.name;
    await this.attempt(async () => {
      const chat = this.chat?.id === id ? this.chat : id ? await this.#chatOf(id) : null;
      const message = chat?.messages.findLast((m) => m.made?.some((f) => f.name.toLowerCase() === name.toLowerCase()));
      const as = message?.made?.findLast((f) => f.name.toLowerCase() === name.toLowerCase())?.as;
      const library = known ?? this.#idOf(chat, name);
      await this.backend.keepArtifact({ name, text, chat: id, model: by ?? '', prompt, ...(mine ? { mine } : {}), ...(library ? { id: library } : {}) });
      if (!chat || !message) return;
      message.made = [...message.made!, { name, text, at: Date.now(), changed: true, ...(as ? { as } : {}), ...(mine ? { mine } : by ? { by } : {}) }];
      if (this.chats.some((c) => c.id === chat.id)) await this.#save(chat);
      if (this.shown?.name === name.toLowerCase()) this.shown.at = null;
    });
  }
  /** Letters that the model has written of a change. Null when it changes nothing now. */
  rewriting = $state<number | null>(null);
  #rewrite: AbortController | null = null;
  stopRewriting() { this.#rewrite?.abort(); }
  /** Lets the model write a part of an artifact again. Gives the whole new text or its question, or null when nothing came of it. */
  async rewrite(name: string, text: string, part: Passage, wish: string): Promise<{ text?: string; question?: string } | null> {
    if (!this.canChat || this.answering || this.#rewrite) return null;
    const control = (this.#rewrite = new AbortController());
    this.rewriting = 0;
    let said = '';
    let result: { text?: string; question?: string } | null = null;
    await this.attempt(async () => {
      try {
        for await (const delta of this.backend.streamChat({ modelId: this.model!.id, effort: 'off', messages: [{ id: 'change', role: 'user', text: wishFor(name, text, part, wish, this.model!.bytes >= SMALL) }] }, control.signal)) {
          if (delta.type === 'text') this.rewriting = (said += delta.text).length;
          // Half a document must never take the place of a whole one.
          else if (delta.type === 'full' || delta.type === 'shortened') throw new Error(strings.artifacts.tooLong);
        }
        const old = text.slice(part.start, part.end);
        if (asksBack(said, old)) { result = { question: said.trim() }; return; }
        const now = partFrom(said, old);
        if (now === null) throw new Error(strings.artifacts.noUse);
        if (now === old) throw new Error(strings.artifacts.same);
        result = { text: replaced(text, part, now) };
      } catch (error) { if (!control.signal.aborted) throw error; } finally { [this.#rewrite, this.rewriting] = [null, null]; }
    });
    return result;
  }

  /** Saves a file that the model made. Gives its place, or null when that failed. */
  async saveFile({ name, text, as }: { name: string; text: string; as?: 'docx' | 'pdf' }): Promise<string | null> {
    let place: string | null = null;
    await this.attempt(async () => { place = as ? await saveAs(this.backend, name, text, as === 'pdf' && !this.inWindow ? 'docx' : as) : await this.backend.saveFile(name, text); });
    return place;
  }

  /** Keeps what a person thought of an answer. Null takes it back. */
  async rate(message: Message, good: boolean | null, why: { reasons?: Complaint[]; note?: string; all?: boolean } = {}) {
    const { chat } = this;
    const at = chat?.messages.findIndex((m) => m.id === message.id) ?? -1;
    if (!chat || at < 1) return;
    const { text: question } = chat.messages[at - 1]!;
    const reasons = complaints.filter((c) => why.reasons?.includes(c));
    const saved = await this.attempt(async () => {
      if (good === null) await this.backend.removeRating(message.id);
      else await this.backend.rate({ id: message.id, chat: chat.id, question, answer: message.text, good, reasons, note: why.note?.trim() ?? '', all: why.all ?? false });
    });
    if (!saved) return;
    chat.messages[at]!.rated = good === null ? undefined : good ? 'good' : 'bad';
    if (this.answering !== chat.id) await this.attempt(() => this.backend.saveChat($state.snapshot(chat) as Chat));
  }

  /** 'must' are tools that were picked for this question. The model begins with one of them. */
  async send(text: string, { images = [], audio = [], files = [], must = [] }: Pick<Message, 'images' | 'audio' | 'files'> & { must?: string[] } = {}) {
    if (!this.canChat || this.answering || (!text.trim() && !images.length && !audio.length && !files.length)) return;
    // Whoever names a skill wants it, also in the middle of a sentence.
    for (const name of namedIn(text, this.skills.filter((s) => s.on && !s.problem && !this.chosen.includes(s.name)))) await this.pick(name);
    if (!this.chat) {
      const project = this.screen === 'project' ? this.projectId : null;
      // Read before the chat is there, because then the chat says who answers.
      const { character, opening } = this;
      this.chat = { id: crypto.randomUUID(), title: titleFrom(text || (files[0]?.name ?? '')), updated: Date.now(), messages: [], ...(project ? { project } : {}), ...(this.picked.length ? { skills: $state.snapshot(this.picked) } : {}), ...(this.pickedTools.length ? { tools: $state.snapshot(this.pickedTools) } : {}) };
      if (character) {
        this.chat.character = character.id;
        if (opening) this.chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: opening });
        this.characterId = null;
      }
      this.picked = [];
      this.pickedTools = [];
      this.screen = character ? 'characters' : 'chat';
    }
    const chat = this.chat;
    chat.messages.push({ id: crypto.randomUUID(), role: 'user', text: text.trim(), at: Date.now(), ...(images.length ? { images } : {}), ...(audio.length ? { audio } : {}), ...(files.length ? { files } : {}) });
    await this.#answer(chat, must);
  }

  /** Asks a question again in other words. What came after it goes away, or stays in the old chat when this one goes on in a new chat. */
  async ask(id: string, words: string, apart = false) {
    const at = this.chat?.messages.findIndex((m) => m.id === id && m.role === 'user') ?? -1;
    if (at < 0 || !this.canChat || this.answering) return;
    const { images, audio, files } = this.chat!.messages[at]!;
    if (!words.trim() && !images?.length && !audio?.length && !files?.length) return;
    if (apart && !(await this.#copyUntil(at))) return;
    const chat = this.chat!;
    const { spoken: _, ...question } = chat.messages[at]!;
    chat.messages = [...chat.messages.slice(0, at), { ...question, text: words.trim() }];
    await this.#answer(chat);
  }

  /** Goes on from an earlier answer in a new chat. The old one stays as it is. */
  async branch(id: string) {
    const at = this.chat?.messages.findIndex((m) => m.id === id) ?? -1;
    if (at >= 0 && !this.replying) await this.#copyUntil(at);
  }
  /** Opens a copy of the chat that ends with this message. */
  async #copyUntil(last: number) {
    const { id: from, title, messages, project, skills, tools, character } = $state.snapshot(this.chat!) as Chat;
    // A branch of a branch is named after the first chat too, with the next number.
    const start = strings.chats.branch('');
    const plain = title.startsWith(start) ? title.slice(start.length).replace(/ \d+$/, '') : title;
    const named = (n: number) => strings.chats.branch(plain || strings.chats.untitled) + (n > 1 ? ` ${n}` : '');
    let number = 1;
    while (this.chats.some((c) => c.title === named(number))) number++;
    const copy: Chat = { id: crypto.randomUUID(), title: named(number), updated: Date.now(), ...(project ? { project } : {}), ...(character ? { character } : {}), ...(skills?.length ? { skills } : {}), ...(tools?.length ? { tools } : {}), messages: messages.slice(0, last + 1).map(({ rated: _, ...m }) => ({ ...m, id: crypto.randomUUID() })) };
    if (copy.messages.length) copy.branch = { chat: from, title, at: copy.messages.at(-1)!.id };
    if (!(await this.attempt(() => this.#save(copy))) || this.chat?.id !== from) return false;
    this.silence();
    this.chat = copy;
    this.toasts.tell(strings.toasts.copied, 'plain', 'copy');
    return true;
  }

  async retry() {
    const chat = this.chat;
    if (!chat || !this.canChat || this.answering) return;
    if (chat.messages.at(-1)?.role === 'assistant') chat.messages.pop();
    await this.#answer(chat);
  }

  /** Reads an answer aloud with a voice of Windows. The model is not asked, so it stays free for the next question. */
  async speak(message: Message) {
    this.call?.hangUp('busy');
    this.silence();
    const control = new AbortController();
    this.#voice = control;
    this.speaking = message.id;
    try {
      await this.findVoices();
      const all = this.windowsVoices ?? [];
      const chosen = all.filter((v) => v.name === this.settings?.windowsVoice);
      if (!all.length) throw new Error(strings.chat.noVoice);
      const voiceOf = (part: string) => voiceFor(part, [...chosen, ...all]) ?? chosen[0] ?? all[0]!;
      if (!control.signal.aborted) await playParts(spokenParts(message.text), async (part) => new Blob([await this.backend.readAloud(part, voiceOf(part).name)], { type: 'audio/wav' }), control.signal);
    } catch (error) {
      if (!control.signal.aborted) this.problem = reason(error);
    } finally {
      if (this.#voice === control) this.speaking = null;
    }
  }

  silence() {
    this.#voice?.abort();
    this.#voice = null;
    this.speaking = null;
  }

  stop() {
    this.#reply?.abort();
  }

  async #save(chat: Chat) {
    chat.updated = Date.now();
    const saved = $state.snapshot(chat) as Chat;
    await this.backend.saveChat(saved);
    this.chats = [{ id: saved.id, title: saved.title, updated: saved.updated, ...(saved.call ? { call: saved.call } : {}), ...(saved.project ? { project: saved.project } : {}), ...(saved.character ? { character: saved.character } : {}) }, ...this.chats.filter((c) => c.id !== saved.id)];
  }

  /** What the model may know of the skills that this answer does not follow already. */
  #choiceOf(history: Message[], used: string[]) {
    const free = this.skills.filter((s) => s.on && !s.problem && !used.includes(s.name));
    if (!free.length || this.character) return {};
    const question = history.findLast((m) => m.role === 'user')?.text ?? '';
    return { choose: speaksOfSkill(question, free) ? 'all' as const : free.some((s) => s.auto) ? 'auto' as const : 'names' as const };
  }
  /** Tools for the next answer: those of the chat and its project, and those that the model may take by itself. It chooses by their descriptions. */
  #toolsFor(history: Message[], must: string[]) {
    const always = [...new Set([...must, ...this.chosenTools, ...this.project?.tools ?? []])];
    const question = history.findLast((m) => m.role === 'user');
    // A character stays in its world. With tools at hand, models that hear ask for the recording they were just given.
    if (!question || this.character || question.audio?.length) return { always, uses: always };
    return { always, uses: [...new Set([...always, ...this.settings?.chatTools ?? []])] };
  }

  async #answer(chat: Chat, must: string[] = []) {
    this.#naming?.abort();
    // The engine does one thing at a time.
    this.call?.hangUp('busy');
    this.silence();
    const control = new AbortController();
    this.#reply = control;
    this.answering = chat.id;
    this.#live = chat;
    const history = $state.snapshot(chat.messages) as Message[];
    const { chosen, project, character } = this;
    const fixed = (project?.skills ?? []).filter((name) => this.skills.some((s) => s.name === name && s.on));
    const used = [...new Set([...fixed, ...chosen])];
    const { always, uses } = this.#toolsFor(history, must);
    const read = project?.files.filter((f) => f.used).length ?? 0;
    // Those in use, and those that the model may open.
    const programs = this.skills.filter((s) => s.on && s.files.some((f) => f.runs)).map((s) => s.name);
    const request = {
      modelId: this.model!.id, messages: history, effort: this.effortOf(this.model!), learn: this.settings?.learn !== false,
      // Beside an open artifact the talk is about it.
      makes: this.artifact !== null || wantsFile(history, this.skills.filter((s) => used.includes(s.name)).map((s) => s.text)),
      ...(chosen.length ? { skills: $state.snapshot(chosen) } : {}), ...(project ? { project: project.id } : {}), ...(character ? { character: character.id } : {}), ...this.#choiceOf(history, used), context: this.context,
      ...(programs.length ? { programs } : {}),
      ...(uses.length || programs.length ? {
        ...(uses.length ? { uses, must } : {}), small: this.model!.bytes < SMALL,
        // What only reads the internet runs at once when the person chose it. What may change something asks each time.
        run: (key: string, input: Record<string, unknown>, step: (change: Partial<Step>) => void) => {
          const tool = this.tools.find((t) => t.key === key);
          const free = tool ? !tool.risky || (tool.from === 'own' && (always.includes(key) || !this.settings?.toolsAsk)) || this.#trusted.has(`${chat.id} ${key}`) : false;
          if (free) step({ by: tool?.from === 'own' && tool.risky ? (always.includes(key) ? 'picked' : 'settings') : this.#trusted.has(`${chat.id} ${key}`) ? 'chat' : 'none' });
          return this.#use(key, input, free, step, control.signal);
        },
      } : {}),
    };
    // Saved before the answer starts, so a crash does not lose the question.
    await this.attempt(() => this.#save(chat));
    chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: '', at: Date.now(), ...(used.length ? { skills: used } : {}), ...(read && !history.some((m) => m.read) ? { read } : {}) });
    const reply = chat.messages.at(-1)!;
    const asked = performance.now();
    /** Now and then, so that a closed window does not lose what is written already. It counts as stopped until it is done. */
    let kept = asked;
    const keep = () => {
      kept = performance.now();
      const part = $state.snapshot(chat) as Chat;
      const last = part.messages.at(-1)!;
      last.end = 'stopped';
      for (const step of last.steps ?? []) if (step.state === 'asks') step.state = 'unused'; else if (step.state === 'runs') step.state = 'stopped';
      this.#written = this.#written.then(() => (this.chats.some((c) => c.id === chat.id) ? this.backend.saveChat(part) : undefined)).catch(() => {});
    };
    // From the start, so that a question is never left without a line about what became of it.
    keep();
    let began = asked;
    let asleep = !this.ready;
    /** Letters of the thinking whose time is known. */
    let counted = 0;
    /** When a tool began, when it asked, and how long the person took to answer. */
    let [tool, question, waited] = [0, 0, 0];
    try {
      for await (const delta of this.backend.streamChat(request, control.signal)) {
        if (performance.now() - kept > 3000 && (reply.text || reply.made)) keep();
        // Loading a resting model is no thinking.
        if (asleep) began = performance.now();
        asleep = false;
        if (delta.type === 'thinking') reply.thinking = (reply.thinking ?? '') + delta.text;
        else if (delta.type === 'mused') {
          const at = Math.max(0, reply.text.length - delta.letters);
          [reply.thinking, reply.text] = [[reply.thinking, reply.text.slice(at).trim()].filter(Boolean).join('\n\n'), reply.text.slice(0, at)];
        }
        else if (delta.type === 'stats') { reply.stats = delta.stats; this.speed = { modelId: request.modelId, perSecond: delta.stats.perSecond }; }
        else if (delta.type === 'writing') this.writing = delta.letters;
        else if (delta.type === 'file') {
          this.writing = 0;
          reply.made = [...reply.made ?? [], { ...delta.file, at: Date.now(), by: this.models.find((m) => m.id === request.modelId)?.name ?? '' }];
          this.#keep(chat, delta.file);
          // Beside the chat when there is room for both. In a small window it would cover what is being read.
          if (this.chat === chat && (this.artifact || (lookOf(delta.file.name) !== 'code' && innerWidth >= 1100))) this.openArtifact(delta.file.name);
        }
        else if (delta.type === 'step') { this.writing = 0; tool = performance.now(); reply.steps = [...reply.steps ?? [], { ...delta.step, ...(reply.text ? { at: reply.text.length } : {}), ...(reply.thinking ? { thought: reply.thinking.length, thoughtMs: Math.round(tool - began) } : {}) }]; }
        else if (delta.type === 'stepped') {
          this.partly = null;
          Object.assign(reply.steps!.at(-1)!, delta.change);
          const now = performance.now();
          if (delta.change.state) keep();
          if (delta.change.state === 'asks') question = now; else if (question) { waited += now - question; question = 0; }
          // Neither the tool nor the person is the thinking of the model.
          if (delta.change.ms !== undefined) began += now - tool;
        }
        else if (delta.type === 'reading') this.partly = { part: delta.part, of: delta.of };
        else if (delta.type === 'skill') { reply.skills = [...reply.skills ?? [], delta.name]; chat.skills = [...chat.skills ?? [], delta.name]; }
        else if (delta.type === 'shortened') reply.shortened = true;
        else if (delta.type === 'full') reply.end = 'full';
        else {
          this.partly = null;
          // Also after a tool, when it thought again.
          if (reply.thinking && reply.thinking.length > counted) { reply.thinkingMs = performance.now() - began; counted = reply.thinking.length; }
          reply.text += delta.text;
        }
      }
    } catch (error) {
      reply.end = control.signal.aborted ? 'stopped' : 'failed';
      if (reply.end === 'failed') reply.error = reason(error);
    } finally {
      this.writing = 0;
      this.partly = null;
      this.#agree = null;
      for (const step of reply.steps ?? []) if (step.state === 'asks') step.state = 'unused'; else if (step.state === 'runs') step.state = control.signal.aborted ? 'stopped' : 'failed';
      if (question) waited += performance.now() - question;
      reply.tookMs = performance.now() - asked - waited;
      if (reply.thinking) reply.thinkingMs ??= performance.now() - began;
      // A chat that began with only a sound or picture gets its name from the answer.
      chat.title ||= titleFrom(reply.text.replace(/[*#`_]/g, ''));
      if (this.#reply === control) {
        this.#reply = null;
        this.answering = null;
        this.#live = null;
      }
      await this.#written;
      if (this.chats.some((c) => c.id === chat.id)) await this.attempt(() => this.#save(chat));
    }
    // It was asked for a page or drawing, and only wrote it down.
    const written = request.makes && !reply.made && !reply.end && reply.text ? wholeIn(reply.text) : null;
    if (written && this.chat === chat) this.openCode(reply, written.text, written.ending, innerWidth >= 1100);
    if (reply.end || !(reply.text || reply.made)) return;
    if (this.settings?.readAloud && reply.text && this.chat === chat) void this.speak(reply);
    void this.#nameChat(chat);
  }

  /** Finds the texts that are closest in meaning to the question. */
  async compare() {
    const question = this.question.trim();
    if (!question || !this.usable || !this.model!.embeds || this.comparing) return;
    const model = this.model!.id;
    const texts = linesOf(this.texts);
    this.comparing = true;
    await this.attempt(async () => {
      const found = compare(question, texts, await this.backend.embed([question, ...texts]));
      if (this.model?.id === model) this.comparison = found;
    });
    this.comparing = false;
  }

  /** Asks one typed question about a text. */
  async decide() {
    const { state, kind, answers } = this.deciding;
    const question = questionFrom(kind, this.deciding.question, answers);
    if (!question || !state.trim() || !this.usable || !this.model!.decides || this.busyDeciding) return;
    const model = this.model!.id;
    this.busyDeciding = true;
    await this.attempt(async () => {
      const { answers: { it }, ...rest } = await this.backend.decide(state.trim(), { it: question });
      if (this.model?.id === model) this.decision = { question: question.instructions, answer: it!, ...rest };
    });
    this.busyDeciding = false;
  }

  /** The language that was chosen for recordings, when the model in use knows it. */
  heardLanguage = $derived.by(() => { const wanted = this.settings?.transcribeLanguage ?? ''; return this.model?.whisper && heardBy(this.model, this.models).includes(wanted) ? wanted : ''; });

  /** Writes down a recording, piece by piece. */
  async transcribe(file: Blob, name: string) {
    if (!this.usable || !writesSpeech(this.model!) || this.transcribing) return;
    const control = new AbortController();
    const language = this.heardLanguage;
    this.call?.hangUp('busy');
    this.#listening = control;
    this.transcribing = true;
    if (this.transcript) URL.revokeObjectURL(this.transcript.sound);
    this.transcript = null;
    await this.attempt(async () => {
      const samples = await samplesOf(file).catch(() => { throw new Error(strings.transcribe.unreadable); });
      if (control.signal.aborted) return;
      this.transcript = { name, seconds: samples.length / RATE, done: 0, text: '', sound: URL.createObjectURL(file), stopped: false };
      const result = this.transcript;
      try {
        for (const piece of splitSpeech(samples, RATE)) {
          if (!isSilent(piece)) result.text = joinText(result.text, await this.backend.transcribe(toWav(piece), control.signal, language));
          result.done += piece.length / RATE;
        }
      } catch (error) {
        result.stopped = true;
        if (!control.signal.aborted) throw error;
      }
    });
    if (this.#listening === control) this.transcribing = false;
  }

  stopTranscribing() {
    this.#listening?.abort();
  }

  /** Opens the search with only one kind of model. */
  findModels(kind: NonNullable<Repo['kind']> | 'draw') {
    this.query = '';
    this.kind = kind;
    this.screen = 'models';
  }

  /** Loads a model and opens the page where it is used. */
  async use(id: string) {
    const model = this.models.find((m) => m.id === id);
    if (model?.embeds) this.screen = 'embeddings';
    else if (model?.transcribes) this.screen = 'transcribe';
    // It starts by itself when there is something to read.
    else if (model?.reads) { this.screen = 'speech'; return; }
    else if (model && !model.chats) this.screen = 'decisions';
    else void this.openChat(null);
    await this.load(id);
  }

  async nameModel(id: string, name: string) {
    if (name.trim() === this.models.find((m) => m.id === id)?.short) return;
    await this.attempt(() => this.backend.nameModel(id, name));
  }

  /** The model that is on its way into the memory, from the click on. 'usual' is how long it took the last time, in ms. */
  loading = $state<{ id: string; name: string; began: number; usual: number; seen: boolean } | null>(null);
  /** Chosen here. The service says so a moment later, because it frees the memory and looks for room first. */
  #wanted: string | null = null;
  /** The last one that was loaded or tried, to try it again. */
  lastModel = $state<string | null>(null);
  #follow() {
    const { state, modelId } = this.status ?? {};
    if (modelId) this.lastModel = modelId;
    const now = this.loading;
    if (now && state === 'running' && modelId === now.id && now.seen) {
      try { localStorage.setItem(`load-time:${now.id}`, String(Date.now() - now.began)); } catch { /* It is only a help for the next time. */ }
      this.loading = null;
      return;
    }
    const id = state === 'loading' ? modelId! : this.#wanted;
    if (!id || state === 'failed') { this.loading = null; return; }
    if (now?.id !== id) this.loading = { id, name: this.models.find((m) => m.id === id)?.name ?? '', began: Date.now(), usual: Number(globalThis.localStorage?.getItem(`load-time:${id}`)) || 0, seen: state === 'loading' };
    else if (state === 'loading') now.seen = true;
  }

  async load(id: string) {
    const next = this.models.find((m) => m.id === id);
    if (next) this.placed = { id, fit: this.fitOf(next) };
    this.#wanted = id;
    this.lastModel = id;
    this.loading = null;
    if (this.status?.state !== 'failed') this.#follow();
    else this.loading = { id, name: this.models.find((m) => m.id === id)?.name ?? '', began: Date.now(), usual: 0, seen: false };
    this.call?.hangUp('busy');
    this.stop();
    this.stopTranscribing();
    this.silence();
    this.comparison = null;
    this.decision = null;
    if (this.#phrases?.model !== id) { this.#phrases?.control.abort(); this.#phrases = null; }
    // A failed load is shown through the status, with the reason from the engine.
    await this.backend.load(id).catch((error) => {
      // The bar goes with the error. Both at once would say that it still goes on.
      if (this.#wanted === id) this.loading = null;
      if (this.status?.state !== 'failed') this.problem = reason(error);
    });
    if (this.#wanted !== id) return;
    this.#wanted = null;
    if (this.status?.state !== 'loading') this.loading = null;
  }

  /** Opens the page that shows the progress. Hugging Face is asked first, and somebody who went to another page meanwhile stays there. */
  async download(repo: string, file: string, withHelper: boolean) {
    const { screen } = this;
    if (await this.attempt(() => this.backend.download(repo, file, withHelper)) && this.screen === screen) this.screen = 'history';
  }

  /** Where a model would run now. Null when nothing is known. The one in use is measured by what really happened. */
  fitOf(model: Model): 'gpu' | 'split' | 'none' | null {
    // TinyASR needs no graphics card to be fast.
    if (!this.status || !this.settings || model.reads || model.tiny) return null;
    if (model.id === this.status.modelId) return this.status.runs ? (this.status.runs.on === 'cuda' ? 'gpu' : 'split') : this.placed?.id === model.id ? this.placed.fit : null;
    const place = placeNow(model, this.settings.runOn === 'cpu' ? { ...this.status, memoryTotal: 0, memoryUsed: 0 } : this.status, this.settings.context, this.model);
    return place ?? (this.settings.runOn === 'cpu' ? 'split' : null);
  }
  /** Another place for all models. The one in use starts again there. */
  async moveTo(runOn: Settings['runOn']) {
    const id = this.model?.id;
    await this.change({ runOn });
    if (id && this.settings?.runOn === runOn && this.model?.id === id) await this.load(id);
  }
  /** Another length for all models. The one in use starts again with it. */
  async lengthen(context: number) {
    const id = this.model?.id;
    await this.change({ context });
    if (id && this.settings?.context === context && this.model?.id === id) await this.load(id);
  }
  /** What was said about the model in use before it was loaded. */
  placed = $state.raw<{ id: string; fit: 'gpu' | 'split' | 'none' | null } | null>(null);

  /** The model that reads aloud, beside the one in use. Null when none is loaded. */
  reader = $derived(this.status?.voice && this.status.voice.state !== 'off' ? this.models.find((m) => m.id === this.status!.voice!.modelId) ?? null : null);
  async loadVoice(id: string) {
    const name = this.models.find((m) => m.id === id)?.name ?? '';
    if (await this.attempt(async () => { await this.backend.loadVoice(id); return true; })) this.toasts.tell((this.status?.voice?.place === 'cpu' ? strings.toasts.onCpu : strings.toasts.onCard)(name));
  }
  async stopVoice() {
    this.silence();
    this.aloud?.stop();
    await this.attempt(() => this.backend.stopVoice());
  }
  async unload() {
    this.#wanted = null;
    this.loading = null;
    this.call?.hangUp('busy');
    this.stop();
    this.stopTranscribing();
    this.silence();
    // It ends now. Whoever needs a model in this moment must load one, and not call the one that goes away.
    if (this.status) this.status = { ...this.status, state: 'stopped', modelId: null, resting: null };
    await this.attempt(() => this.backend.unload());
  }

  /** How a model can think. Its levels are known once it is loaded. */
  effortsOf(model: Model) {
    return choicesOf(model, this.usable && model.id === this.model!.id ? this.status!.levels : []);
  }

  effortOf(model: Model) {
    return choiceOf(this.effortsOf(model), this.settings?.efforts[model.id]);
  }

  setEffort(model: Model, choice: string) {
    if (choice !== this.effortOf(model)) return this.change({ efforts: { ...this.settings?.efforts, [model.id]: choice } });
  }

  /** Changes on their way. */
  #changing = 0;
  /** The last save of each setting. */
  #saving = new Map<string, Promise<unknown>>();
  /** Shown and sent at once, so that nothing is lost when the page closes. Only what was changed is sent, and the same setting waits for its save before. */
  async change(update: Partial<Settings>) {
    if (!this.settings) return;
    const before = $state.snapshot(this.settings);
    this.settings = { ...before, ...update };
    this.#changing++;
    const names = Object.keys(update);
    const work = Promise.all(names.map((name) => this.#saving.get(name))).then(() => this.backend.saveSettings(update));
    names.forEach((name) => this.#saving.set(name, work.catch(() => {})));
    const saved = await this.attempt(() => work);
    if (!saved) this.settings = { ...this.settings, ...Object.fromEntries(names.map((name) => [name, before[name as keyof Settings]])) };
    this.#changing--;
  }

  /** Runs work and shows its error at the top of the screen. */
  /** Opens something in the library by its id. The page finds it there. */
  wanted = $state('');
  openFromLibrary(id: string) { this.wanted = id; this.visit('library'); }
  /** Opens the page Images with this model. */
  drawWith(id: string) { this.drawing.choose(id); this.drawing.finding = false; this.visit('images'); }
  /** Puts an image of the library into the folder for downloads. */
  async saveImage(made: Made, path: string) { await this.attempt(async () => this.toasts.tell(strings.images.saved((await this.backend.saveMade(made.id, path)).split(/[\\/]/).at(-1)!), 'plain', path)); }
  async attempt(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      this.problem = '';
      return true;
    } catch (error) {
      this.problem = reason(error);
      return false;
    }
  }
}
