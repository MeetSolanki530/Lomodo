import { type Backend, type Character, type Chat, type ChatSummary, type Complaint, type Project, type Skill, complaints } from './backend/types.ts';
import type { Decision, Download, Message, Model, Repo, Settings, Status, Update, WindowsVoice } from './backend/types.ts';
import { Studio } from './agents/studio.svelte.ts';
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
import { wantsFile } from './wants.ts';
import { nameOf } from './naming.ts';
import { placeNow } from './room.ts';
import { strings } from './strings.ts';
import { choiceOf, choicesOf } from './thinking.ts';
import { type Comparison, compare, linesOf } from './similarity.ts';
import { type Transcript, isSilent, joinText, splitSpeech } from './transcript.ts';

/** The topics of the Settings page. */
export const PARTS = ['models', 'sound', 'dictation', 'ratings', 'apps', 'look', 'updates', 'logs'] as const;
export type Part = (typeof PARTS)[number];
export type Screen = 'chat' | 'project' | 'skills' | 'characters' | 'talk' | 'transcribe' | 'embeddings' | 'decisions' | 'agents' | 'models' | 'downloads' | 'api' | 'settings';
/** The tabs of the Playground. */
export const PLAY = ['characters', 'agents', 'skills', 'transcribe', 'embeddings', 'decisions', 'api'] as const satisfies Screen[];
export const inPlay = (screen: Screen) => (PLAY as readonly Screen[]).includes(screen);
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
  replying = $state(false);
  /** Letters of the file that the model writes now. */
  writing = $state(0);
  problem = $state('');
  /** The answer being read aloud. */
  speaking = $state<string | null>(null);
  /** What is typed in the search for models. */
  query = $state('');
  kind = $state<Repo['kind'] | ''>('');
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

  /** The Talk page: the call that goes on, or the last one. */
  call = $state.raw<Call | null>(null);

  /** The project that the page or the open chat belongs to. */
  project = $derived(this.projects.find((p) => p.id === (this.screen === 'project' ? this.projectId : this.chat?.project)) ?? null);
  /** Who answers in the open chat, or in the one that begins now. */
  character = $derived(this.characters.find((c) => c.id === (this.chat ? this.chat.character : this.characterId)) ?? null);
  /** What it says at the start. */
  opening = $derived.by(() => {
    const all = this.character ? [this.character.first, ...this.character.firsts].filter(Boolean) : [];
    return all.length ? spokenTo(all[this.beginning % all.length]!, this.character!.name) : '';
  });
  /** Skills of the open chat, without those that are gone or switched off. */
  chosen = $derived((this.chat ? this.chat.skills ?? [] : this.picked).filter((name) => this.skills.some((s) => s.name === name && s.on)));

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
  /** The call that has just ended, in the list of calls. */
  lastCall = $state<string | null>(null);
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
  #off: () => void;

  constructor(readonly backend: Backend) {
    this.#off = backend.onEvent((event) => {
      if (event.type === 'status') { this.status = event.status; this.#follow(); }
      else if (event.type === 'downloads') this.downloads = event.downloads;
      else if (event.type === 'models') this.models = event.models;
      else if (event.type === 'update') this.update = event.update;
      // While a change of this page is on its way, what comes back may still be older.
      else if (event.type === 'settings') { if (this.settings && !this.#changing) this.settings = event.settings; }
      else if (event.type === 'show') this.show(event.page);
      else if (event.type === 'skills') this.skills = event.skills;
      else if (event.type === 'projects') this.projects = event.projects;
      else if (event.type === 'characters') this.characters = event.characters;
      else this.studio.onEvent(event.event);
    });
  }

  async start() {
    await this.attempt(async () => {
      [this.chats, this.settings] = await Promise.all([this.backend.chats(), this.backend.settings()]);
    });
  }

  close() {
    this.#off();
    this.call?.hangUp();
    this.stopTranscribing();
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
    if (!this.ready || !model?.audioOut || !model.audioIn || settings?.thinkingSound !== 'voice' || this.talking || this.replying || this.#phrases?.model === model.id) return;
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
      this.lastCall = null;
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
    if (await this.attempt(() => this.#save(chat)) && this.call === call) this.lastCall = chat.id;
    // The questions are only sound, so the answers have to be enough.
    const said = messages.filter((m) => m.text).map((m) => (m.role === 'user' ? `Me: ${m.text}` : m.text)).join('\n');
    await this.#name(chat.id, title, [{ id: '', role: 'user', text: `This was said in a call:\n${said.slice(0, 4000)}` }]);
  }

  /** Lets the model name a chat that still has the name 'title', which nobody typed. Quietly, and only while nothing else needs the model. */
  async #name(id: string, title: string, messages: Message[]) {
    if (!this.ready || !this.model?.chats || this.replying || this.talking) return;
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

  async openChat(id: string | null) {
    this.stop();
    this.silence();
    this.persona = null;
    const known = this.chats.find((c) => c.id === id);
    this.screen = known && this.ofCharacter(known) ? 'characters' : 'chat';
    this.characterId = null;
    this.picked = [];
    const turn = ++this.#opening;
    await this.attempt(async () => {
      const chat = id ? await this.backend.chat(id) : null;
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
    // An answer that is being written saves the open chat again.
    if (this.chat?.id === id) this.chat.title = title;
  }

  async removeChat(id: string) {
    if (this.chat?.id === id) { if (this.character) this.#meet(this.character.id); else await this.openChat(null); }
    this.chats = this.chats.filter((c) => c.id !== id);
    await this.attempt(() => this.backend.removeChat(id));
  }

  /** Begins a chat with a character, with its own model when it has one. */
  async openCharacter(id: string) {
    this.#meet(id);
    this.persona = null;
    this.screen = 'characters';
    const model = this.models.find((m) => m.id === this.character?.model && m.chats);
    if (model && model.id !== this.model?.id) await this.load(model.id);
  }
  /** Chats with characters have their own page, and are not among the others. */
  ofCharacter({ character }: Pick<ChatSummary, 'character'>) { return character !== undefined && this.characters.some((c) => c.id === character); }
  /** Nothing is said yet, to this character or to none. */
  #meet(id: string | null) {
    this.stop();
    this.silence();
    this.#opening++;
    this.chat = null;
    this.picked = [];
    this.characterId = id;
    this.beginning = 0;
  }
  /** Back to the list of all. A chat without a character stays open for its own page. */
  leaveCharacter() { if (this.character) this.#meet(null); }
  async removeCharacter(id: string): Promise<boolean> {
    if (this.character?.id === id) this.#meet(null);
    if (!(await this.attempt(() => this.backend.removeCharacter(id)))) return false;
    // Its chats stay, as chats like any other.
    this.chats = this.chats.map((c) => (c.character === id ? { ...c, character: undefined } : c));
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
    if (!(await this.attempt(() => this.backend.removeProject(id, chats)))) return;
    this.chats = this.chats.flatMap((c) => (c.project !== id ? [c] : chats === 'delete' ? [] : [{ ...c, project: undefined }]));
    if (this.chat?.project === id) this.chat.project = undefined;
    if (this.projectId === id) { this.projectId = null; if (this.screen === 'project') this.screen = 'chat'; }
  }
  async moveChat(id: string, project: string | null) {
    if (!(await this.attempt(() => this.backend.moveChat(id, project)))) return;
    this.chats = this.chats.map((c) => (c.id === id ? { ...c, project: project ?? undefined } : c));
    // An answer that is being written saves the open chat again.
    if (this.chat?.id === id) this.chat.project = project ?? undefined;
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
    if (!this.replying && chat.messages.length) await this.attempt(() => this.backend.saveChat($state.snapshot(chat) as Chat));
  }

  /** Saves a file that the model made. Gives its place, or null when that failed. */
  async saveFile({ name, text }: { name: string; text: string }): Promise<string | null> {
    let place: string | null = null;
    await this.attempt(async () => { place = await this.backend.saveFile(name, text); });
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
    if (!this.replying) await this.attempt(() => this.backend.saveChat($state.snapshot(chat) as Chat));
  }

  async send(text: string, { images = [], audio = [], files = [] }: Pick<Message, 'images' | 'audio' | 'files'> = {}) {
    if (!this.canChat || this.replying || (!text.trim() && !images.length && !audio.length && !files.length)) return;
    if (!this.chat) {
      const project = this.screen === 'project' ? this.projectId : null;
      // Read before the chat is there, because then the chat says who answers.
      const { character, opening } = this;
      this.chat = { id: crypto.randomUUID(), title: titleFrom(text || (files[0]?.name ?? '')), updated: Date.now(), messages: [], ...(project ? { project } : {}), ...(this.picked.length ? { skills: $state.snapshot(this.picked) } : {}) };
      if (character) {
        this.chat.character = character.id;
        if (opening) this.chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: opening });
        this.characterId = null;
      }
      this.picked = [];
      this.screen = character ? 'characters' : 'chat';
    }
    const chat = this.chat;
    chat.messages.push({ id: crypto.randomUUID(), role: 'user', text: text.trim(), at: Date.now(), ...(images.length ? { images } : {}), ...(audio.length ? { audio } : {}), ...(files.length ? { files } : {}) });
    await this.#answer(chat);
  }

  /** Asks a question again in other words. What came after it goes away, or stays in the old chat when this one goes on in a new chat. */
  async ask(id: string, words: string, apart = false) {
    const at = this.chat?.messages.findIndex((m) => m.id === id && m.role === 'user') ?? -1;
    if (at < 0 || !this.canChat || this.replying) return;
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
    const { id: from, title, messages, project, skills, character } = $state.snapshot(this.chat!) as Chat;
    const plain = title.replace(/ \(\d+\)$/, '');
    let number = 2;
    while (this.chats.some((c) => c.title === `${plain} (${number})`)) number++;
    const copy: Chat = { id: crypto.randomUUID(), title: `${plain} (${number})`, updated: Date.now(), ...(project ? { project } : {}), ...(character ? { character } : {}), ...(skills?.length ? { skills } : {}), messages: messages.slice(0, last + 1).map(({ rated: _, ...m }) => ({ ...m, id: crypto.randomUUID() })) };
    if (copy.messages.length) copy.branch = { chat: from, title, at: copy.messages.at(-1)!.id };
    if (!(await this.attempt(() => this.#save(copy))) || this.chat?.id !== from) return false;
    this.silence();
    this.chat = copy;
    return true;
  }

  async retry() {
    const chat = this.chat;
    if (!chat || !this.canChat || this.replying) return;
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

  async #answer(chat: Chat) {
    this.#naming?.abort();
    // The engine does one thing at a time.
    this.call?.hangUp('busy');
    this.silence();
    const control = new AbortController();
    this.#reply = control;
    this.replying = true;
    const history = $state.snapshot(chat.messages) as Message[];
    const { chosen, project, character } = this;
    const fixed = (project?.skills ?? []).filter((name) => this.skills.some((s) => s.name === name && s.on));
    const used = [...new Set([...fixed, ...chosen])];
    const read = project?.files.filter((f) => f.used).length ?? 0;
    const request = {
      modelId: this.model!.id, messages: history, effort: this.effortOf(this.model!), learn: this.settings?.learn !== false,
      makes: wantsFile(history, this.skills.filter((s) => used.includes(s.name)).map((s) => s.text)),
      ...(chosen.length ? { skills: $state.snapshot(chosen) } : {}), ...(project ? { project: project.id } : {}), ...(character ? { character: character.id } : {}), choose: this.skills.some((s) => s.on && s.auto && !used.includes(s.name)),
    };
    // Saved before the answer starts, so a crash does not lose the question.
    await this.attempt(() => this.#save(chat));
    chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: '', at: Date.now(), ...(used.length ? { skills: used } : {}), ...(read && !history.some((m) => m.read) ? { read } : {}) });
    const reply = chat.messages.at(-1)!;
    const asked = performance.now();
    let began = asked;
    let asleep = !this.ready;
    try {
      for await (const delta of this.backend.streamChat(request, control.signal)) {
        // Loading a resting model is no thinking.
        if (asleep) began = performance.now();
        asleep = false;
        if (delta.type === 'thinking') reply.thinking = (reply.thinking ?? '') + delta.text;
        else if (delta.type === 'stats') { reply.stats = delta.stats; this.speed = { modelId: request.modelId, perSecond: delta.stats.perSecond }; }
        else if (delta.type === 'writing') this.writing = delta.letters;
        else if (delta.type === 'file') { this.writing = 0; reply.made = [...reply.made ?? [], delta.file]; }
        else if (delta.type === 'step') { this.writing = 0; reply.steps = [...reply.steps ?? [], delta.step]; }
        else if (delta.type === 'skill') { reply.skills = [...reply.skills ?? [], delta.name]; chat.skills = [...chat.skills ?? [], delta.name]; }
        else if (delta.type === 'shortened') reply.shortened = true;
        else if (delta.type === 'full') reply.end = 'full';
        else {
          if (reply.thinking && reply.thinkingMs === undefined) reply.thinkingMs = performance.now() - began;
          reply.text += delta.text;
        }
      }
    } catch (error) {
      reply.end = control.signal.aborted ? 'stopped' : 'failed';
      if (reply.end === 'failed') reply.error = reason(error);
    } finally {
      this.writing = 0;
      reply.tookMs = performance.now() - asked;
      if (reply.thinking) reply.thinkingMs ??= performance.now() - began;
      // A chat that began with only a sound or picture gets its name from the answer.
      chat.title ||= titleFrom(reply.text.replace(/[*#`_]/g, ''));
      if (this.#reply === control) {
        this.#reply = null;
        this.replying = false;
      }
      if (this.chats.some((c) => c.id === chat.id)) await this.attempt(() => this.#save(chat));
    }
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

  /** Writes down a recording, piece by piece. */
  async transcribe(file: Blob, name: string) {
    if (!this.usable || !writesSpeech(this.model!) || this.transcribing) return;
    const control = new AbortController();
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
          if (!isSilent(piece)) result.text = joinText(result.text, await this.backend.transcribe(toWav(piece), control.signal));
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
  findModels(kind: NonNullable<Repo['kind']>) {
    this.query = '';
    this.kind = kind;
    this.screen = 'models';
  }

  /** Loads a model and opens the page where it is used. */
  async use(id: string) {
    const model = this.models.find((m) => m.id === id);
    if (model?.embeds) this.screen = 'embeddings';
    else if (model?.transcribes) this.screen = 'transcribe';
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
    await this.backend.load(id).catch((error) => { if (this.status?.state !== 'failed') this.problem = reason(error); });
    if (this.#wanted !== id) return;
    this.#wanted = null;
    if (this.status?.state !== 'loading') this.loading = null;
  }

  /** Opens the page that shows the progress. */
  async download(repo: string, file: string, withHelper: boolean) {
    if (await this.attempt(() => this.backend.download(repo, file, withHelper))) this.screen = 'downloads';
  }

  /** Said before a model is loaded, when it will not run on the graphics card alone. */
  warnOf(model: Model): 'split' | 'none' | null {
    if (!this.status || !this.settings || model.id === this.status.modelId) return null;
    const place = placeNow(model, this.status, this.settings.context, this.model);
    return place === 'gpu' ? null : place;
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
