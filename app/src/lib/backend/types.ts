import type { AgentCalls, RunEvent } from './agents.ts';

export type Fit = 'gpu' | 'split' | 'none';

/** A model file on this PC. */
export interface Model {
  id: string;
  name: string;
  /** What other apps call it. */
  short: string;
  bytes: number;
  quant: string;
  contextMax: number;
  /** Bytes for the memory of a conversation: a fixed part, and for each token. Missing when its file does not say. */
  talk?: { fixed: number; each: number };
  /** What it can take in and give out, besides text. */
  vision: boolean;
  audioIn: boolean;
  audioOut: boolean;
  thinking: boolean;
  /** Writes answers. Some models only do one of the jobs below. */
  chats: boolean;
  /** Turns text into numbers for search, and cannot chat. */
  embeds: boolean;
  /** Made to write down speech, and cannot chat. */
  transcribes: boolean;
  /** Runs with whisper.cpp instead of llama.cpp, and also knows when each word was said. */
  whisper: boolean;
  /** Answers typed questions about a text with probabilities. */
  decides: boolean;
  licence: string;
  /** Codes such as en, if its file names them. It may only read some of them and not speak them. */
  languages?: string[];
}

/** A search result on Hugging Face. */
export interface Repo {
  id: string;
  name: string;
  publisher: string;
  downloads: number;
  /** When its page last changed. */
  updated?: number;
  /** How many numbers the model has, when its page or name tells. */
  parameters?: number;
  /** What it is made for, when its page says so. */
  kind?: 'chat' | 'images' | 'speech' | 'omni' | 'embeddings' | 'decisions';
}

export interface RepoFile {
  path: string;
  quant: string;
  bytes: number;
  sha256: string;
}

export interface RepoFiles {
  /** Only files that the engine can run. */
  files: RepoFile[];
  /** The second file of a model, for images and sound. */
  helper: (RepoFile & { vision: boolean; audioIn: boolean; audioOut: boolean }) | null;
  /** Useless without the second file, because it only writes down speech. */
  transcribes: boolean;
}

export interface Download {
  id: string;
  name: string;
  repo: string;
  file: string;
  withHelper: boolean;
  /** The model this becomes on this PC. */
  modelId: string;
  done: number;
  total: number;
  /** Bytes per second. 0 until it is known. */
  speed: number;
  state: 'downloading' | 'checking' | 'done' | 'failed';
  error?: string;
}

/** Progress of the engine download, in bytes. */
export interface EngineSetup {
  state: 'downloading' | 'unpacking' | 'failed';
  done: number;
  total: number;
  error?: string;
}

export interface Status {
  state: 'stopped' | 'loading' | 'running' | 'failed';
  modelId: string | null;
  /** The model that was unloaded because nobody used it. The next message or request loads it again. */
  resting: string | null;
  address: string;
  device: string;
  memoryUsed: number;
  memoryTotal: number;
  ramUsed: number;
  ramTotal: number;
  /** Percent of the whole PC, not only this app. */
  gpuLoad: number;
  cpuLoad: number;
  /** Of the graphics card, in degrees Celsius. */
  gpuHeat?: number;
  engine: string;
  /** Voices of the model in use. Empty when it cannot speak. */
  voices: string[];
  /** Thinking levels of the model in use, from the lowest to the highest. Empty when it has none, or can only switch it on and off. */
  levels: string[];
  /** Present until the engine is installed. */
  setup?: EngineSetup;
  /** Settings changed after the model was loaded. */
  stale: boolean;
  /** The graphics card crashed the engine, so the model runs on the processor. */
  onlyCpu?: boolean;
  /** Tokens that the loaded model can keep in mind. */
  context: number;
  error?: string;
}

export interface Stats {
  tokens: number;
  perSecond: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  thinking?: string;
  thinkingMs?: number;
  /** Files as data addresses. Sound is WAV. */
  images?: string[];
  audio?: string[];
  stats?: Stats;
  /** 'full' means the answer was cut, because the context was full. */
  end?: 'stopped' | 'failed' | 'full';
  /** The oldest messages were not sent, because the chat no longer fits. */
  shortened?: boolean;
  error?: string;
  /** Of a call. */
  spoken?: Spoken;
}
/** How something was said in a call. */
export interface Spoken {
  /** Seconds after the start of the call. */
  at: number;
  seconds: number;
  /** Until the first sound of the answer, in ms. */
  wait?: number;
  /** How loud each moment of a question was, from 0 to 1. */
  loud?: number[];
}
/** Of a chat that was a call. */
export interface CallFacts {
  model: string;
  began: number;
  seconds: number;
  answers: number;
  /** The middle of all waiting times, in ms. */
  usual: number;
}

export interface ChatSummary {
  id: string;
  title: string;
  updated: number;
  call?: CallFacts;
}

export interface Chat extends ChatSummary {
  messages: Message[];
}

export interface Settings {
  port: number;
  network: boolean;
  key: string;
  folder: string;
  context: number;
  /** Unloads a model that was not used for so long. 0 is never. */
  idleMinutes: number;
  /** Longest thinking, in tokens. 0 is no limit. */
  thinkTokens: number;
  /** How easily the microphone of a call hears somebody. */
  hearing: 'low' | 'normal' | 'high';
  /** Of a call. Empty is the one that Windows uses. */
  microphone: string;
  /** What is heard while the model thinks in a call. */
  thinkingSound: 'voice' | 'bells' | 'music' | 'typing' | 'off';
  /** In a call the model thinks before it answers, if it can. */
  callThinks: boolean;
  /** Signals and waiting music of a call. */
  callMusic: boolean;
  captions: boolean;
  /** How fast answers are spoken in a call. 1 is as the voice speaks by itself. */
  callPace: number;
  /** The voice of Windows that reads answers in a call. Empty is the usual one. */
  windowsVoice: string;
  /** The last choice of thinking for each model. */
  efforts: Record<string, string>;
  /** Empty is the first voice of the model. */
  voice: string;
  readAloud: boolean;
  theme: 'system' | 'light' | 'dark';
  /** The colour of buttons and of what is chosen: a name from accent.ts, or #rrggbb. */
  accent: string;
  /** Of the logo and the icons of the window. Empty is the same as the app. */
  iconAccent: string;
  /** Of the commands in a terminal. Empty is the same as the app. */
  cliAccent: string;
  /** How much of its colour the window shows. */
  tint: 'little' | 'normal' | 'medium';
  /** The list of chats is shown beside the chat. */
  sidebar: boolean;
  /** Writes in any program what is said while the keys are held. */
  dictation: boolean;
  dictationKeys: 'ctrl+win' | 'right-ctrl' | 'f8' | 'f9';
  /** Empty is a small Whisper, or the first model that writes down speech. */
  dictationModel: string;
  /** Two letters. Empty lets the model find out. */
  dictationLanguage: string;
  /** The app starts with Windows, as the icon next to the clock. */
  startup: boolean;
  /** A request of another app loads the model it names. */
  autoLoad: boolean;
  /** Closing the window leaves the API running, with an icon next to the clock. */
  tray: boolean;
  /** Looks for a new version of the app at the start and once a day. */
  updates: boolean;
}

/** A newer version of the app. 'found' waits for the download, 'ready' for the installation. */
export interface Update {
  state: 'unknown' | 'checking' | 'current' | 'found' | 'downloading' | 'verifying' | 'ready' | 'failed';
  version?: string;
  /** Where its changes are described. */
  page?: string;
  done?: number;
  total?: number;
  error?: string;
}

/** A request to the public API, as another app would send it. */
export interface ApiRequest {
  method: 'GET' | 'POST' | 'DELETE';
  /** Starts with /v1/. */
  path: string;
  /** JSON. For speech to text it holds the fields of the form, and a short recording is added. For live voice it holds the 'events' to send. */
  body?: string;
}
export interface ApiAnswer {
  status: number;
  /** The content type. Live voice gives its events as text/event-stream. */
  type: string;
  body: ReadableStream<Uint8Array>;
}

/** One list of numbers for each text, all of length 1. */
export interface Embeddings {
  vectors: number[][];
  tokens: number;
  ms: number;
}

/** One typed question about a text, in the form of TypeSafe's System One API. */
export type Question =
  | { type: 'noul'; instructions: string }
  | { type: 'choice'; instructions: string; criteria: Record<string, string | null> }
  | { type: 'score'; instructions: string; criteria: string[] };
export interface Decision {
  type: Question['type'];
  /** noul: how likely it is true, from 0 to 1. */
  noul?: number;
  choice?: string;
  /** The place on the scale, counted from 0. Can be between two levels. */
  score?: number;
  legend?: Record<string, string>;
  probabilities?: Record<string, number>;
  confidence?: number;
}
export interface Decisions {
  answers: Record<string, Decision>;
  tokens: number;
  ms: number;
}

export interface ChatRequest {
  modelId: string;
  messages: Message[];
  /** 'off', 'on', or a level of the model. */
  effort: string;
  /** How the model should answer. */
  instructions?: string;
}

export type Delta =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'stats'; stats: Stats }
  | { type: 'shortened' }
  | { type: 'full' };

export type StreamChat = (request: ChatRequest, signal: AbortSignal) => AsyncIterable<Delta>;

export type AppEvent =
  | { type: 'status'; status: Status }
  | { type: 'downloads'; downloads: Download[] }
  | { type: 'models'; models: Model[] }
  | { type: 'update'; update: Update }
  /** They were changed, perhaps by a command in a terminal. */
  | { type: 'settings'; settings: Settings }
  | { type: 'agent'; event: RunEvent };

/** An event of live voice, as OpenAI describes it. 'open' comes from us. */
export interface LiveEvent {
  type: string;
  delta?: string;
  response?: { status?: string; usage?: { output_tokens?: number } };
  error?: { message?: string; code?: string };
}
export interface LiveLine { send(event: Record<string, unknown>): void; close(): void }

/** 'language' is a code such as en-IN. */
export interface WindowsVoice { name: string; language: string }

/** Calls answered by the local service. */
export interface Calls extends AgentCalls {
  /** Only finds models that the engine can run. */
  /** 'fits' leaves out what needs more memory than this PC has. */
  search(query: string, kind?: Repo['kind'], how?: { sort?: 'downloads' | 'updated'; fits?: boolean }): Promise<Repo[]>;
  repoFiles(repo: string): Promise<RepoFiles>;
  download(repo: string, file: string, withHelper: boolean): Promise<void>;
  /** Stops a download, or takes a finished or failed one off the list. */
  cancelDownload(id: string): Promise<void>;
  removeModel(id: string): Promise<void>;
  /** Changes the short name of a model. An empty name brings back the automatic one. */
  nameModel(id: string, name: string): Promise<void>;
  load(id: string): Promise<void>;
  unload(): Promise<void>;
  /** Downloads the engine again after a failure. */
  setUpEngine(): Promise<void>;
  chats(): Promise<ChatSummary[]>;
  chat(id: string): Promise<Chat | null>;
  saveChat(chat: Chat): Promise<void>;
  renameChat(id: string, title: string): Promise<void>;
  removeChat(id: string): Promise<void>;
  settings(): Promise<Settings>;
  /** Only the settings given are changed. */
  saveSettings(settings: Partial<Settings>): Promise<void>;
  newKey(): Promise<string>;
  embed(texts: string[]): Promise<Embeddings>;
  decide(state: string, questions: Record<string, Question>): Promise<Decisions>;
  /** Those installed in Windows, the usual one first. */
  windowsVoices(): Promise<WindowsVoice[]>;
  /** What runs now, for the commands in a terminal. */
  overview(): Promise<{ status: Status; downloads: Download[] }>;
  /** A call begins or ends, so that a small window can stay over other programs. 'show' brings the app to the front. */
  callWindow(what: 'on' | 'off' | 'show'): Promise<void>;
  /** Asks for a new version of the app now. */
  checkUpdate(): Promise<void>;
  /** Fetches its installer. Returns at once, the progress comes as an event. */
  getUpdate(): Promise<void>;
  stopUpdate(): Promise<void>;
  /** Closes the app, installs the version that was downloaded and opens the app again. */
  installUpdate(): Promise<void>;
  /** Shows the model folder in Explorer. */
  openFolder(): Promise<void>;
}

export interface Backend extends Calls {
  onEvent(listener: (event: AppEvent) => void): () => void;
  streamChat: StreamChat;
  /** A line for live voice with the model in use. After close() nothing is reported any more. */
  openLine(onEvent: (event: LiveEvent) => void, onLost: () => void): LiveLine;
  /** Makes a WAV file with a voice of Windows. */
  readAloud(text: string, voice: string): Promise<ArrayBuffer>;
  /** Makes a WAV file from a short text, with the voice of the model. */
  speak(text: string): Promise<Blob>;
  /** Sends a real request to the public address, with the API key. An answer with an error status is an answer too. */
  tryApi(request: ApiRequest, signal: AbortSignal): Promise<ApiAnswer>;
  /** Writes down a WAV file of at most half a minute. */
  transcribe(sound: Blob, signal: AbortSignal): Promise<string>;
}
