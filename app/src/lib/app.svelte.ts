import type { Backend, Chat, ChatSummary, Decision, Download, Message, Model, Repo, Settings, Status, WindowsVoice } from './backend/types.ts';
import { RATE, playParts, samplesOf, spokenParts, toWav } from './audio.ts';
import { Call } from './call/call.svelte.ts';
import { type Kind, questionFrom } from './decisions.ts';
import { writesSpeech } from './endpoints.ts';
import { titleFrom } from './format.ts';
import { strings } from './strings.ts';
import { choiceOf, choicesOf } from './thinking.ts';
import { type Comparison, compare, linesOf } from './similarity.ts';
import { type Transcript, isSilent, joinText, splitSpeech } from './transcript.ts';

export type Screen = 'chat' | 'talk' | 'transcribe' | 'embeddings' | 'decisions' | 'models' | 'downloads' | 'api' | 'settings';
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** State shared by the screens. It only talks to the Backend interface. */
export class App {
  screen = $state<Screen>('chat');
  status = $state<Status | null>(null);
  models = $state<Model[]>([]);
  downloads = $state<Download[]>([]);
  chats = $state<ChatSummary[]>([]);
  chat = $state<Chat | null>(null);
  settings = $state<Settings | null>(null);
  replying = $state(false);
  problem = $state('');
  /** The answer being read aloud. */
  speaking = $state<string | null>(null);
  /** What is typed in the search for models. */
  query = $state('');
  kind = $state<Repo['kind'] | ''>('');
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

  /** The Talk page: the call that goes on, or the last one. */
  call = $state.raw<Call | null>(null);

  /** Unloaded because nobody used it, but still the chosen model. */
  resting = $derived(this.status?.state === 'stopped' ? this.status.resting : null);
  model = $derived(this.models.find((m) => m.id === (this.status?.modelId ?? this.resting)) ?? null);
  ready = $derived(this.status?.state === 'running' && this.model !== null);
  /** Can be used now. A resting model loads itself when it is needed. */
  usable = $derived(this.ready || (this.resting !== null && this.model !== null));
  canChat = $derived(this.usable && this.model!.chats);


  canTalk = $derived(this.canChat && this.model!.audioIn);
  /** Read answers aloud on the Talk page for models without a voice. */
  windowsVoices = $state.raw<WindowsVoice[] | null>(null);
  talking = $derived(this.call !== null && this.call.state !== 'ended');

  running = $derived(this.downloads.filter((d) => d.state === 'downloading' || d.state === 'checking').length);

  #reply: AbortController | null = null;
  #voice: AbortController | null = null;
  #listening: AbortController | null = null;
  #opening = 0;
  #off: () => void;

  constructor(readonly backend: Backend) {
    this.#off = backend.onEvent((event) => {
      if (event.type === 'status') this.status = event.status;
      else if (event.type === 'downloads') this.downloads = event.downloads;
      else this.models = event.models;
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

  async startCall() {
    if (!this.canTalk || this.talking) return;
    this.stop();
    this.stopTranscribing();
    this.silence();
    if (!this.ready) await this.load(this.model!.id);
    if (!this.ready) return;
    const before = this.call;
    this.call = new Call(this.backend, this.model!, this.status!.context, undefined, this.settings?.hearing);
    this.call.voiceStops = before?.voiceStops ?? true;
    await this.call.start();
  }

  setHearing(hearing: Settings['hearing']) {
    if (this.call) this.call.hearing = hearing;
    return this.change({ hearing });
  }

  /** Keeps the last call as a chat, where it can go on in writing. */
  async saveCall() {
    const messages = this.call?.messages() ?? [];
    if (!messages.length || this.talking) return;
    const title = titleFrom(messages.find((m) => m.role === 'assistant')!.text);
    const chat: Chat = { id: crypto.randomUUID(), title, updated: Date.now(), messages };
    if (!(await this.attempt(() => this.#save(chat)))) return;
    this.call = null;
    await this.openChat(chat.id);
  }

  async openChat(id: string | null) {
    this.stop();
    this.silence();
    this.screen = 'chat';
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
    if (this.chat?.id === id) await this.openChat(null);
    this.chats = this.chats.filter((c) => c.id !== id);
    await this.attempt(() => this.backend.removeChat(id));
  }

  async send(text: string, { images = [], audio = [] }: Pick<Message, 'images' | 'audio'> = {}) {
    if (!this.canChat || this.replying || (!text.trim() && !images.length && !audio.length)) return;
    this.chat ??= { id: crypto.randomUUID(), title: titleFrom(text), updated: Date.now(), messages: [] };
    const chat = this.chat;
    chat.messages.push({ id: crypto.randomUUID(), role: 'user', text: text.trim(), ...(images.length ? { images } : {}), ...(audio.length ? { audio } : {}) });
    await this.#answer(chat);
  }

  async retry() {
    const chat = this.chat;
    if (!chat || !this.canChat || this.replying) return;
    if (chat.messages.at(-1)?.role === 'assistant') chat.messages.pop();
    await this.#answer(chat);
  }

  /** Reads an answer aloud with the voice of the model in use. */
  async speak(message: Message) {
    this.call?.hangUp('busy');
    this.silence();
    const control = new AbortController();
    this.#voice = control;
    this.speaking = message.id;
    try {
      await playParts(spokenParts(message.text), (part) => this.backend.speak(part), control.signal);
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
    this.chats = [{ id: saved.id, title: saved.title, updated: saved.updated }, ...this.chats.filter((c) => c.id !== saved.id)];
  }

  async #answer(chat: Chat) {
    // The engine does one thing at a time.
    this.call?.hangUp('busy');
    this.silence();
    const control = new AbortController();
    this.#reply = control;
    this.replying = true;
    const history = $state.snapshot(chat.messages) as Message[];
    const request = { modelId: this.model!.id, messages: history, effort: this.effortOf(this.model!) };
    // Saved before the answer starts, so a crash does not lose the question.
    await this.attempt(() => this.#save(chat));
    chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', text: '' });
    const reply = chat.messages.at(-1)!;
    let began = performance.now();
    let asleep = !this.ready;
    try {
      for await (const delta of this.backend.streamChat(request, control.signal)) {
        // Loading a resting model is no thinking.
        if (asleep) began = performance.now();
        asleep = false;
        if (delta.type === 'thinking') reply.thinking = (reply.thinking ?? '') + delta.text;
        else if (delta.type === 'stats') reply.stats = delta.stats;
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
      if (reply.thinking) reply.thinkingMs ??= performance.now() - began;
      // A chat that began with only a sound or picture gets its name from the answer.
      chat.title ||= titleFrom(reply.text.replace(/[*#`_]/g, ''));
      if (this.#reply === control) {
        this.#reply = null;
        this.replying = false;
      }
      if (this.chats.some((c) => c.id === chat.id)) await this.attempt(() => this.#save(chat));
    }
    if (!reply.end && reply.text && this.settings?.readAloud && this.model?.audioOut && this.chat === chat) void this.speak(reply);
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

  async load(id: string) {
    this.call?.hangUp('busy');
    this.stop();
    this.stopTranscribing();
    this.silence();
    this.comparison = null;
    this.decision = null;
    // A failed load is shown through the status, with the reason from the engine.
    await this.backend.load(id).catch((error) => { if (this.status?.state !== 'failed') this.problem = reason(error); });
  }

  /** Opens the page that shows the progress. */
  async download(repo: string, file: string, withHelper: boolean) {
    if (await this.attempt(() => this.backend.download(repo, file, withHelper))) this.screen = 'downloads';
  }

  async unload() {
    this.call?.hangUp('busy');
    this.stop();
    this.stopTranscribing();
    this.silence();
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

  async change(update: Partial<Settings>) {
    if (!this.settings) return;
    const before = $state.snapshot(this.settings);
    this.settings = { ...before, ...update };
    const saved = await this.attempt(() => this.backend.saveSettings($state.snapshot(this.settings!)));
    if (!saved) this.settings = before;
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
