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
  /** Only reads texts aloud. It runs beside the model in use, and is never loaded in its place. */
  reads?: boolean;
  /** The kind of voice, by the names in src/lib/voices.ts. */
  voice?: string;
  /** Runs with whisper.cpp instead of llama.cpp, and also knows when each word was said. */
  whisper: boolean;
  /** TinyASR. It is asked like Whisper, but runs on the processor in the helper of the app, and only knows its languages. */
  tiny?: boolean;
  /** It came with Lomodo, and is the only kind of model here that writes down speech. So it cannot be deleted now. */
  needed?: boolean;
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
  kind?: 'chat' | 'images' | 'speech' | 'voices' | 'omni' | 'embeddings' | 'decisions';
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
  /** Only reads aloud, which also needs both files. */
  reads?: boolean;
  /** Each file knows other languages, and all run on the processor. */
  tiny?: boolean;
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

/** A download that has ended. */
export interface PastDownload { id: number; name: string; repo: string; file: string; withHelper: boolean; modelId: string; bytes: number; state: 'done' | 'failed' | 'cancelled'; at: number; error?: string }

/** A program of the engine that runs now, with the memory it takes. Null when Windows does not tell. */
export interface EngineProgram { pid: number; program: 'llama' | 'whisper' | 'tiny'; name: string; use: 'model' | 'voice'; card: number | null; ram: number | null }
/** What is installed, and what this PC has. */
export interface EngineFacts {
  app: string; node: string; folder: string;
  /** Empty when the engine only knows the processor. */
  cuda: string;
  parts: { id: 'llama' | 'whisper' | 'tiny' | 'cuda' | 'node' | 'python' | 'npm'; version: string; bytes: number }[];
  /** What was installed for the programs of skills, with versions: 'pyyaml 6.0.5'. */
  packages: { python: string[]; node: string[]; bytes: number };
  /** The Python that programs of skills run with. 'own' came with Lomodo or was got by it. Missing until one was needed. */
  python?: { version: string; own: boolean };
  card: { name: string; driver: string; chip: string; /** The newest CUDA that this driver knows. */ cuda: string; total: number; used: number; load: number | null; heat: number | null; power: number | null } | null;
  processor: { name: string; threads: number }; ram: { total: number; free: number }; windows: string;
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
  /** Where the model in use runs, as its engine said. */
  runs?: { on: 'cuda' | 'both' | 'cpu'; /** On the graphics card, and all. */ layers?: [number, number] };
  /** Tokens that the loaded model can keep in mind. */
  context: number;
  /** Other apps get an error from the API until it goes on. */
  paused?: boolean;
  /** Other apps are answered now. False when it is switched off, or when another program has its port. */
  serves?: boolean;
  /** The model that reads aloud, beside the one in use. */
  voice?: { state: 'off' | 'starting' | 'on'; modelId: string | null; place: 'gpu' | 'cpu' | null };
  error?: string;
}

/** One line of the log. */
export interface LogLine { id: number; at: number; from: 'app' | 'api' | 'engine'; level: 'info' | 'warn' | 'error'; text: string }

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
  /** When it was sent, or when the answer began. Since 1.7.1. */
  at?: number;
  /** How long the whole answer took. */
  tookMs?: number;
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
  /** Skills that this answer followed. */
  skills?: string[];
  /** Texts that came with a question. */
  files?: { name: string; text: string }[];
  /** Files that the model made with this answer. */
  made?: { name: string; text: string }[];
  /** Tools that the model called for it. */
  steps?: Step[];
  /** How many files of its project the model read for it. */
  read?: number;
  /** What the person thought of this answer. */
  rated?: 'good' | 'bad';
}
/** One call of a tool in a chat: what the model sent, and what the app made of it. */
export interface Step {
  tool: string;
  /** As the model wrote it. Long texts are shortened. */
  input: string;
  /** Missing when it did not work. */
  file?: { name: string; lines: number };
  /** What a tool gave back. Long texts are shortened. */
  output?: string;
  /** 'asks' waits until the person agrees, 'runs' is at work, 'unused' was left without an answer. Without a state it is done. */
  state?: 'asks' | 'runs' | 'failed' | 'refused' | 'unused' | 'stopped';
  /** Letters of the answer that were written before it. */
  at?: number;
  ms: number;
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
  /** The id of its project. */
  project?: string;
  /** The id of the character that answers. */
  character?: string;
}

export interface Chat extends ChatSummary {
  messages: Message[];
  /** Skills that it follows, until they are taken off. */
  skills?: string[];
  /** Tools that its model can always use, by the names of src/lib/tools.ts. */
  tools?: string[];
  /** It began as a copy of another chat, until and with the message 'at'. */
  branch?: { chat: string; title: string; at: string };
}

/** Chats that belong together, with what the model should know in all of them. */
export interface Project {
  id: string;
  name: string;
  /** #rrggbb, of its icon. */
  colour: string;
  instructions: string;
  skills: string[];
  /** Tools that the model can use in all of them. */
  tools?: string[];
  files: ProjectFile[];
}
/** The text of a file, kept by the app. The file itself is not touched. */
export interface ProjectFile {
  id: string;
  name: string;
  bytes: number;
  tokens: number;
  /** The model reads it with each question. */
  used: boolean;
}

/** Why an answer was not good. The first three are about the way of all answers, the others about this one. */
export const complaints = ['long', 'short', 'hard', 'wrong', 'missed'] as const;
export type Complaint = (typeof complaints)[number];
/** An answer that a person liked or not. Later questions learn from it. */
export interface Rating {
  /** The id of the answer. */
  id: string;
  chat: string;
  question: string;
  answer: string;
  good: boolean;
  reasons: Complaint[];
  /** What should be different. */
  note: string;
  /** Counts for every answer, and not only for questions like this one. */
  all: boolean;
  created: number;
}

/** Somebody to chat with: a persona for the model. */
export interface Character {
  id: string;
  name: string;
  /** What other apps call it: character/ and this. */
  short: string;
  /** An emoji. Empty shows the letters of the name. */
  face: string;
  /** A data address. It comes before the emoji. */
  picture: string;
  /** #rrggbb, of the tile behind the face. */
  colour: string;
  /** One line for people. The model does not get it. */
  about: string;
  who: string;
  manner: string;
  /** What it does, and never does. */
  rules: string;
  /** What it says at the start of a chat. */
  first: string;
  /** Other beginnings. */
  firsts: string[];
  examples: { you: string; they: string }[];
  /** Things to ask, shown at the start. */
  starters: string[];
  /** Empty is the model in use. */
  model: string;
  temperature: number | null;
  /** Who made it, when it came as a card. */
  maker: string;
  updated: number;
}

/** A tool that chats can use. */
export interface ChatTool { key: string; name: string; /** For the model. */ description: string; /** It reaches other computers, or changes something. */ risky: boolean; from: 'own' | 'http' | 'mcp'; /** The name of its server. */ server?: string }

export interface SkillFile { path: string; bytes: number; /** It could be run. */ program: boolean; /** Lomodo can run it. */ runs?: boolean }
/** Instructions for one kind of work, in the open format of agentskills.io. */
export interface Skill {
  name: string;
  /** What it does and when to use it. */
  description: string;
  licence: string;
  /** What its author says it needs, such as a program. */
  needs: string;
  text: string;
  tokens: number;
  files: SkillFile[];
  /** Kept by this app, or in the folder .agents that other programs use too. */
  from: 'own' | 'shared';
  on: boolean;
  /** The model may choose it by itself. */
  auto: boolean;
  version: number;
  changed: number;
  problem?: 'noHead' | 'noDescription' | 'badName';
}
export type NewSkill = Pick<Skill, 'name' | 'description' | 'text'>;
/** A file of a skill, with its place in it. 'data' is base64. */
export interface SkillUpload { path: string; data: string }
/** A skill from outside that was only looked at. */
export interface SkillDraft extends Omit<Skill, 'from' | 'on' | 'auto' | 'version' | 'changed'> { id: string; /** An own skill has the same name. */ replaces: boolean }

export interface Settings {
  port: number;
  network: boolean;
  key: string;
  folder: string;
  context: number;
  /** Unloads a model that was not used for so long. 0 is never. */
  idleMinutes: number;
  /** What models run on: 'auto' is the graphics card as far as they fit and the processor for the rest, 'gpu' only whole on the card, 'cpu' leaves the card alone. */
  runOn: 'auto' | 'gpu' | 'cpu';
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
  /** Of chats and the message box. */
  textSize: 'small' | 'medium' | 'large' | 'largest';
  chatWidth: 'narrow' | 'wide' | 'full';
  font: 'atkinson' | 'windows' | 'calibri' | 'verdana' | 'georgia' | 'dyslexic';
  /** Text that stands out more. The ground stays as it is. */
  contrast: boolean;
  messageStyle: 'standard' | 'bubbles' | 'plain';
  /** Shows when a message was sent, and how long an answer took. */
  times: boolean;
  /** Tools that the model may use by itself in every chat. */
  chatTools: string[];
  /** A person agrees before the model uses the internet by itself. */
  toolsAsk: boolean;
  /** The screens of the first start were seen or skipped. */
  welcomed: boolean;
  /** The first name of the person, for the greeting. Empty is a greeting without a name. */
  userName: string;
  /** The model that is loaded when the app starts, so that the chat need not ask. Empty is none. */
  startModel: string;
  /** The list of chats is shown beside the chat. */
  sidebar: boolean;
  /** Writes in any program what is said while the keys are held. */
  dictation: boolean;
  dictationKeys: 'ctrl+win' | 'right-ctrl' | 'f8' | 'f9';
  /** Empty is a small Whisper, or the first model that writes down speech. */
  dictationModel: string;
  /** Two letters. Empty lets the model find out. */
  dictationLanguage: string;
  /** On the page Transcribe. Empty means that the model finds it. */
  transcribeLanguage?: string;
  /** The app starts with Windows, as the icon next to the clock. */
  startup: boolean;
  /** The API answers other apps as soon as the app opens. Otherwise it waits until it is switched on. */
  apiStart: boolean;
  /** A request of another app loads the model it names. */
  autoLoad: boolean;
  /** Closing the window leaves the API running, with an icon next to the clock. */
  tray: boolean;
  /** Later answers in chats follow what was rated. */
  learn: boolean;
  /** Snow in winter, on an empty chat. */
  season: boolean;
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
  /** The service adds their text. */
  skills?: string[];
  project?: string;
  /** The id of a character, or one that is not saved yet. */
  character?: string | Character;
  /** The model may open more skills: 'auto' those that it may take by itself, 'all' also the others, because the question speaks of one. With 'names' it only knows that they are there. */
  choose?: 'names' | 'auto' | 'all';
  /** The model may make files. */
  makes?: boolean;
  /** Follows what earlier answers were rated. */
  learn?: boolean;
  /** Tools that the model can call, by the names of src/lib/tools.ts. */
  uses?: string[];
  /** Tools that the person chose for this question. The model begins with one of them. */
  must?: string[];
  /** The skills with programs that the page can run. */
  programs?: string[];
  /** A small model decides about tools without thinking, and thinks about the answer afterwards. While it thinks, it talks itself into searching for what it knows. */
  small?: boolean;
  /** Does what the model called. Gives its result, or null when the person refused. */
  run?: (key: string, input: Record<string, unknown>, step: (change: Partial<Step>) => void) => Promise<string | null>;
  /** Tokens that the model can keep in mind. */
  context?: number;
}

export type Delta =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'stats'; stats: Stats }
  /** The model writes a file, which is not shown until it is done. */
  | { type: 'writing'; letters: number }
  | { type: 'file'; file: { name: string; text: string } }
  | { type: 'step'; step: Step }
  /** The last step went on, or is done. */
  | { type: 'stepped'; change: Partial<Step> }
  /** A long text is read in parts. */
  | { type: 'reading'; part: number; of: number }
  /** The model chose a skill, and answers with it. */
  | { type: 'skill'; name: string }
  | { type: 'shortened' }
  | { type: 'full' };

/** A text for the page Text to speech. */
export interface ReadRequest { model: string; input: string; voice: string; speed: number }

export type StreamChat = (request: ChatRequest, signal: AbortSignal) => AsyncIterable<Delta>;

export type AppEvent =
  | { type: 'status'; status: Status }
  | { type: 'downloads'; downloads: Download[] }
  | { type: 'models'; models: Model[] }
  | { type: 'update'; update: Update }
  /** They were changed, perhaps by a command in a terminal. */
  | { type: 'settings'; settings: Settings }
  | { type: 'skills'; skills: Skill[] }
  | { type: 'projects'; projects: Project[] }
  | { type: 'characters'; characters: Character[] }
  /** Something in the menu next to the clock opens this page. */
  | { type: 'show'; page: string }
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
  /** Opens the folder with the files of the log. */
  openLogs(): Promise<void>;
  /** While it is paused, other apps get an error from the API. */
  pauseApi(on: boolean): Promise<void>;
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
  /** Loads a model that reads aloud, beside the one in use. By itself it only comes when there is something to read. */
  loadVoice(id: string): Promise<void>;
  /** Ends the model that reads aloud. The next text starts it again. */
  stopVoice(): Promise<void>;
  /** Downloads the engine again after a failure. */
  setUpEngine(): Promise<void>;
  chats(): Promise<ChatSummary[]>;
  chat(id: string): Promise<Chat | null>;
  saveChat(chat: Chat): Promise<void>;
  renameChat(id: string, title: string): Promise<void>;
  removeChat(id: string): Promise<void>;
  /** Saves a text in the folder for downloads, and tells where. */
  saveFile(name: string, text: string): Promise<string>;
  /** The newest first. */
  ratings(): Promise<Rating[]>;
  /** Keeps what was thought of an answer. One for the same answer is replaced. */
  rate(rating: Omit<Rating, 'created'>): Promise<void>;
  removeRating(id: string): Promise<void>;
  /** Saves all of them for training a model elsewhere, one JSON object on each line, and tells where. */
  exportRatings(): Promise<string>;
  /** Null takes it out of its project. */
  moveChat(id: string, project: string | null): Promise<void>;
  projects(): Promise<Project[]>;
  /** Makes one, or changes its name, colour, instructions, skills and which files are read. */
  saveProject(project: Project): Promise<void>;
  /** Its chats go away with it, or to the other chats. */
  removeProject(id: string, chats: 'keep' | 'delete'): Promise<void>;
  addProjectFile(project: string, file: { name: string; bytes: number; text: string }): Promise<void>;
  removeProjectFile(project: string, file: string): Promise<void>;
  characters(): Promise<Character[]>;
  /** Gives it back as it was saved. Without a name for apps it gets one. */
  saveCharacter(character: Character): Promise<Character>;
  /** Its chats stay, and go on without it. */
  removeCharacter(id: string): Promise<void>;
  /** Saves a file in the folder for downloads, and tells where. 'data' is base64. */
  saveBytes(name: string, data: string): Promise<string>;
  skills(): Promise<Skill[]>;
  /** 'before' is the name it had, or null for a new one. */
  saveSkill(before: string | null, skill: NewSkill): Promise<void>;
  setSkill(name: string, change: { on?: boolean; auto?: boolean }): Promise<void>;
  removeSkill(name: string): Promise<void>;
  /** Tools for chats. 'connect' also starts the servers of the person, which can take a moment. */
  chatTools(connect: boolean): Promise<ChatTool[]>;
  /** Looks into a ZIP file, a SKILL.md or the files of a folder. Nothing is kept yet. */
  lookAtSkill(files: SkillUpload[]): Promise<SkillDraft>;
  /** Lets a person choose the folder of a skill. Null when they chose none, and 'browser' when only the browser can ask. */
  pickSkill(): Promise<SkillDraft | null | 'browser'>;
  addSkill(draft: string, on: boolean): Promise<string>;
  addSkillFile(name: string, file: SkillUpload): Promise<void>;
  removeSkillFile(name: string, path: string): Promise<void>;
  /** Runs a program of a skill, or installs a package for one, after the person agreed. 'id' is there to stop it. 'given' are the text files of the chat. */
  useProgram(id: string, tool: string, input: unknown, given: { name: string; text: string }[]): Promise<string>;
  stopProgram(id: string): Promise<void>;
  /** Deletes all packages that were installed for programs of skills. */
  clearPackages(): Promise<void>;
  /** Deletes one of them. */
  removePackage(kind: 'python' | 'node', name: string): Promise<void>;
  /** Saves it as a ZIP file in the folder for downloads, and tells where. */
  exportSkill(name: string): Promise<string>;
  settings(): Promise<Settings>;
  /** Only the settings given are changed. */
  saveSettings(settings: Partial<Settings>): Promise<void>;
  newKey(): Promise<string>;
  embed(texts: string[]): Promise<Embeddings>;
  decide(state: string, questions: Record<string, Question>): Promise<Decisions>;
  /** Those installed in Windows, the usual one first. */
  windowsVoices(): Promise<WindowsVoice[]>;
  /** The newest first. */
  downloadHistory(): Promise<PastDownload[]>;
  /** Forgets one line, or all of them. No file is deleted. */
  forgetDownload(id: number | null): Promise<void>;
  engineFacts(): Promise<EngineFacts>;
  /** Takes some seconds, because Windows counts it. */
  enginePrograms(): Promise<EngineProgram[]>;
  openEngine(): Promise<void>;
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
  /** All lines of the log at first, and then the new ones. */
  logs(listener: (lines: LogLine[]) => void): () => void;
  streamChat: StreamChat;
  /** A line for live voice with the model in use. After close() nothing is reported any more. */
  openLine(onEvent: (event: LiveEvent) => void, onLost: () => void): LiveLine;
  /** Makes a WAV file with a voice of Windows. */
  readAloud(text: string, voice: string): Promise<ArrayBuffer>;
  /** Speaks a sentence with a voice of the model, and gives the sound while it is being made. */
  /** The model for reading aloud. The sound comes in pieces while it is made. */
  readText(wish: ReadRequest, signal: AbortSignal): AsyncIterable<{ samples: Float32Array; rate: number }>;
  /** Makes an MP3 of a WAV file. */
  pack(wav: Blob): Promise<Blob>;
  speakLive(text: string, voice: string, signal: AbortSignal): AsyncIterable<{ samples: Float32Array; rate: number }>;
  /** Makes a WAV file from a short text, with the voice of the model. */
  speak(text: string): Promise<Blob>;
  /** Sends a real request to the public address, with the API key. An answer with an error status is an answer too. */
  tryApi(request: ApiRequest, signal: AbortSignal): Promise<ApiAnswer>;
  /** Writes down a WAV file of at most half a minute. */
  /** Without a language the model finds it. */
  transcribe(sound: Blob, signal: AbortSignal, language?: string): Promise<string>;
}
