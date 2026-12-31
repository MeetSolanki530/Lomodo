import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { type Duplex, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { AgentCalls } from '../src/lib/backend/agents.ts';
import type { AppEvent, Calls, Character, ChatTool, Download, Settings, Status } from '../src/lib/backend/types.ts';
import { fitOf } from '../src/lib/format.ts';
import { identity } from '../src/lib/identity.ts';
import { version } from '../src/lib/releases.ts';
import { FOR_CHATS, callNames, keyOf, useOf } from '../src/lib/tools.ts';
import { AgentApi } from './agents/api.ts';
import { AgentDesk } from './agents/desk.ts';
import { ownTools } from './agents/own.ts';
import { Awake } from './awake.ts';
import { Engine } from './engine/engine.ts';
import { engineFacts, memoryOf } from './engine/facts.ts';
import { refuse } from './api/live.ts';
import { Files } from './api/files.ts';
import { Box } from './box.ts';
import { Programs } from './programs.ts';
import { neededOf, placeStarters } from './starters.ts';
import { Reader } from './api/reader.ts';
import { Gateway } from './api/gateway.ts';
import { Library, type LocalModel } from './models/library.ts';
import { Setup } from './engine/setup.ts';
import { Updater } from './update.ts';
import { strings } from '../src/lib/strings.ts';
import { write } from './api/whisper.ts';
import { Dictation } from './dictation.ts';
import { Store, checkSettings, createKey } from './store.ts';
import { Skills, filesIn } from './skills.ts';
import { SkillApi } from './api/skills.ts';
import { pack, wishOf } from './api/speech.ts';
import { VOICE_RATE } from './engine/voice.ts';
import { CharacterApi } from './api/characters.ts';
import { checkCharacter, shortFrom } from './characters.ts';
import { briefed } from './briefing.ts';
import { Log } from './log.ts';
import { type Menu, trayMenu } from './tray.ts';
import { forTraining } from './learning.ts';

export const homeFolder = () => process.env.APP_HOME ?? join(homedir(), identity.folder);

/** Everything the app keeps is in one folder of the user, one subfolder per job. */
export function folders(home = homeFolder()) {
  const all = { data: join(home, 'data'), models: join(home, 'models'), engine: join(home, 'engine'), logs: join(home, 'logs'), skills: join(home, 'skills'), box: join(home, 'box') };
  Object.values(all).forEach((folder) => mkdirSync(folder, { recursive: true }));
  return all;
}

/** Skills that other programs on this PC use too. */
export const sharedSkills = () => join(process.env.APP_HOME ?? homedir(), '.agents', 'skills');

/** Only this page may call the service: not other websites, not other hosts. */
export function isOwnPage(headers: IncomingMessage['headers']): boolean {
  const host = headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
  if (headers.origin && headers.origin !== `http://${host}`) return false;
  return !headers['sec-fetch-site'] || ['same-origin', 'none'].includes(String(headers['sec-fetch-site']));
}

async function readBody(request: IncomingMessage, limit = 64 * 1024 * 1024): Promise<Buffer<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new Error('This request is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export interface Service {
  /** Answers the requests under /app, given without that part of the address. */
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
  /** Opens a call with the model, at /live. */
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void;
  close(): void;
  /** Resolves when the engine is installed, or could not be. */
  ready: Promise<void>;
  status(): Status;
  settings(): Settings;
  models(): LocalModel[];
  load(id: string): Promise<void>;
  /** Something was clicked in the menu next to the clock. */
  tray(id: string): Promise<void>;
  /** The folder that was chosen in the window. Empty when nothing was, and '?' when Windows could not ask. */
  chosen(folder: string): void;
  log: Log;
}
export interface Listeners {
  /** The menu next to the clock has other lines now. */
  onMenu?(menu: Menu): void;
  /** This is the app with its window, not a command: it also listens for the keys of the dictation. */
  window?: boolean;
  /** Stands in for the keys and the microphone in tests. */
  keys?: () => string[];
  onStatus?(status: Status): void;
  onSettings?(settings: Settings): void;
  /** A call begins or ends, or its small window was used to come back. */
  onCall?(what: 'on' | 'off' | 'show'): void;
  /** Closes the app and runs this installer. Only the window can do that. */
  onInstall?(file: string): void;
  /** Asks for a folder, in the usual window of Windows. The answer comes with 'chosen'. */
  onFolder?(): void;
}

/** Everything behind the page: models, engine, API, chats and settings. */
export function createService({ onStatus, onSettings, onCall, onInstall, onFolder, onMenu, window = false, keys }: Listeners = {}): Service {
  const home = folders();
  const store = new Store(join(home.data, 'app.db'), { folder: home.models });
  const listeners = new Set<ServerResponse>();
  const visible = ({ file: _, visionFile: __, kind: ___, pooling: ____, decision: _____, added: ______, ...model }: LocalModel) => model;
  const starters = join(home.data, 'starters.txt');
  const withNeeds = (models: LocalModel[]) => { const needed = neededOf(starters, models); return models.map((m) => ({ ...visible(m), ...(needed.has(m.id) ? { needed: true } : {}) })); };
  const make = {
    status: (): AppEvent => ({ type: 'status', status: { ...engine.status, voice: engine.voice.status } }),
    downloads: (): AppEvent => ({ type: 'downloads', downloads: library.downloads() }),
    models: (): AppEvent => ({ type: 'models', models: withNeeds(library.models()) }),
    settings: (): AppEvent => ({ type: 'settings', settings: store.settings() }),
    update: (): AppEvent => ({ type: 'update', update: updater.news }),
    skills: (): AppEvent => ({ type: 'skills', skills: skills.all() }),
    characters: (): AppEvent => ({ type: 'characters', characters: store.characters() }),
    projects: (): AppEvent => ({ type: 'projects', projects: store.projects() }),
  };
  const log = new Log(join(home.logs, 'app.log'), () => store.settings().key);
  if (window) log.add('app', `Lomodo ${version} started`);
  let drawn = '';
  const menu = () => {
    if (!onMenu || !built) return;
    const now = trayMenu({ status: engine.status, models: library.models().filter((m) => !m.reads), settings: store.settings() });
    const text = JSON.stringify(now);
    if (text !== drawn) onMenu(now);
    drawn = text;
  };
  /** What changed since the last time, in words. */
  const before: { state: string; id: string | null; engine: string; began: number; setup: string; downloads: Map<string, Download['state']> } = { state: 'stopped', id: null, engine: '', began: 0, setup: '', downloads: new Map() };
  const tell = () => {
    const { state, modelId, error, engine: name, setup: step, context, resting, onlyCpu } = engine.status;
    const called = (id: string | null) => library.models().find((m) => m.id === id)?.name ?? id ?? '';
    if (name && name !== before.engine) log.add('app', `Engine: ${name}`);
    if (step?.error && step.error !== before.setup) log.add('app', `The engine is not installed. ${step.error}`, 'error');
    if (state !== before.state || modelId !== before.id) {
      if (state === 'loading') { before.began = Date.now(); log.add('app', `Loading ${called(modelId)}`); }
      else if (state === 'running') log.add('app', `${called(modelId)} is loaded after ${((Date.now() - before.began) / 1000).toFixed(1)} s${context ? `, context ${context}` : ''}${onlyCpu ? ', on the processor' : ''}`);
      else if (state === 'failed') log.add('app', `${called(before.id)}: ${error}`, 'error');
      else if (before.id) log.add('app', `${called(before.id)} is unloaded${resting ? ', because nobody used it' : ''}`);
    }
    Object.assign(before, { state, id: modelId, engine: name || before.engine, setup: step?.error ?? '' });
  };
  const tellDownloads = () => {
    for (const { id, name, state, error } of library.downloads()) {
      if (before.downloads.get(id) === state) continue;
      before.downloads.set(id, state);
      if (state === 'downloading') log.add('app', `Downloading ${name}`);
      else if (state === 'done') log.add('app', `${name} is downloaded and checked`);
      else if (state === 'failed') log.add('app', `${name} was not downloaded. ${error ?? ''}`, 'error');
    }
  };
  const send = (what: keyof typeof make) => {
    if (what === 'downloads') tellDownloads();
    if (what === 'models' || what === 'settings') menu();
    if (!listeners.size) return;
    const line = `data: ${JSON.stringify(make[what]())}\n\n`;
    listeners.forEach((listener) => listener.write(line));
  };
  const skills = new Skills(home.skills, sharedSkills(), store, () => send('skills'));
  const programs = new Programs(new Box(home.box), skills);
  /** Programs of skills that run for a chat now. */
  const running = new Map<string, AbortController>();
  const keepFile = (name: string, data: Buffer) => { const [, plain = name, type = 'txt'] = /^(.+)\.([^.]+)$/.exec(name) ?? []; const file = freeFile(plain, type); writeFileSync(file, data); return file; };
  const reader = new Reader();
  const updater = new Updater(join(homeFolder(), 'updates'), () => send('update'), onInstall);
  if (onInstall) updater.watch(() => store.settings().updates);
  let built = false;
  let picking: Promise<string> | undefined;
  let chosen = (_folder: string) => {};
  let dictation: Dictation | undefined;
  const gateway = new Gateway(store, () => store.settings().key, () => library.models(), () => (store.settings().autoLoad ? (id) => load(id, 'bring') : null), new Files(join(home.data, 'files')));
  const engine: Engine = new Engine(() => setup.root, home.data, join(home.logs, 'engine.log'), () => store.settings(), gateway, () => { send('status'); if (built) { tell(); menu(); onStatus?.(engine.status); dictation?.tell(); } });
  engine.said = (text, level) => log.add('engine', text, level);
  gateway.noted = ({ method, path, status, ms, model, error }) => log.add('api', `${method} ${path} ${status || 'no answer'}, ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}${model ? `, ${model}` : ''}${error ? `: ${error}` : ''}`, status >= 500 ? 'error' : error ? 'warn' : 'info');
  gateway.wake = async () => { if (gateway.resting) await load(gateway.resting, 'bring'); };
  const setup: Setup = new Setup(home.engine, (progress) => engine.report(progress));
  const library: Library = new Library(() => store.settings().folder, send, undefined, undefined, store);
  try { for (const name of placeStarters(starters, store.settings().folder, () => library.models().some((m) => m.transcribes))) log.add('app', `Speech model of the installer: ${name}`); } catch (error) { log.add('app', `The speech models of the installer could not be copied: ${(error as Error).message}`, 'warn'); }
  built = true;
  // A command in a terminal such as "lomodo serve" is there for the API, so it always answers.
  if (window && !store.settings().apiStart) engine.pause(true);
  const inside = { 'x-lomodo-inside': gateway.inside };
  // Agents ask the model through the public API of the app, so loading, waking and errors are the same as for everybody.
  const agents = new AgentDesk(join(home.data, 'app.db'), {
    ask: (body, signal) => fetch(`${engine.address()}/v1/chat/completions`, { method: 'POST', signal, headers: { ...inside, 'Content-Type': 'application/json', Authorization: `Bearer ${store.settings().key}` }, body: JSON.stringify(body) })
      .catch((error: Error) => { throw signal.aborted ? error : new Error('The API of the app did not answer. Another program may be using its port.'); }),
    async hear(model, sound, type, signal) {
      const form = new FormData();
      if (model) form.set('model', model);
      form.set('file', new Blob([new Uint8Array(sound)], { type }), `sound.${type === 'audio/mpeg' ? 'mp3' : type.split('/')[1]!.replace('x-', '')}`);
      const answer = await fetch(`${engine.address()}/v1/audio/transcriptions`, { method: 'POST', signal, headers: { ...inside, Authorization: `Bearer ${store.settings().key}` }, body: form });
      const { text, error } = (await answer.json()) as { text?: string; error?: { message: string } };
      if (error) throw new Error(error.message);
      return text ?? '';
    },
    modelName: (id) => library.models().find((m) => m.id === id)?.short ?? null,
    senses: (id) => { const model = library.models().find((m) => m.id === (id || (engine.status.modelId ?? engine.status.resting))); return model ? { sees: model.vision, hears: model.audioIn } : null; },
    context: () => engine.status.context || store.settings().context,
    skills,
    programs,
    keep: keepFile,
  }, (name) => gateway.idOf(name));
  dictation = new Dictation({
    settings: () => store.settings(), models: () => library.models(), current: () => engine.status.modelId ?? engine.status.resting,
    loaded: () => (engine.status.state === 'running' ? engine.status.modelId : null),
    busy: () => gateway.busy || engine.active > 0,
    load: (id) => load(id, 'bring'), leave: (id, next) => engine.leave(id, next),
    async transcribe(wav, language, before) {
      const { target } = gateway;
      // Straight to Whisper, which then does not begin again and again with a word that is cut off. A second is long here.
      if (target && library.find(target.id).whisper) {
        const { text } = await write(target.url, new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), { temperature_inc: '0', no_timestamps: 'true', ...(language ? { language } : {}), ...(before ? { prompt: before } : {}) }, AbortSignal.timeout(12_000));
        return text;
      }
      const form = new FormData();
      form.set('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav');
      if (language) form.set('language', language);
      if (before) form.set('prompt', before);
      const answer = await fetch(`${engine.address()}/v1/audio/transcriptions`, { method: 'POST', headers: { ...inside, Authorization: `Bearer ${store.settings().key}` }, body: form,
        // A piece is short, so an answer that takes this long never comes. It is tried again.
        signal: AbortSignal.timeout(12_000) });
      const { text, error } = (await answer.json()) as { text?: string; error?: { message: string } };
      if (error) throw new Error(error.message);
      return text ?? '';
    },
  }, keys);
  const dictate = dictation;
  engine.keeps = (id) => dictate.keeps(id);
  engine.held = (id = '') => (dictate.speaking && !dictate.keeps(id) ? strings.dictation.inUse : '');
  const contextNow = () => engine.status.context || store.settings().context;
  gateway.voice = engine.voice;
  gateway.skills = new SkillApi(skills, contextNow);
  gateway.characters = new CharacterApi(store, keepCharacter, (id) => { store.removeCharacter(id); send('characters'); }, (id) => library.models().find((m) => m.id === id)?.short ?? null, (name) => gateway.idOf(name));
  gateway.agents = new AgentApi(agents, store, gateway.say);
  agents.runner.on((event) => { if (listeners.size) { const line = `data: ${JSON.stringify({ type: 'agent', event })}\n\n`; listeners.forEach((listener) => listener.write(line)); } });

  const calls: { [K in Exclude<keyof Calls, keyof AgentCalls>]: (...args: Parameters<Calls[K]>) => unknown } & AgentDesk['calls'] = {
    ...agents.calls,
    search: (query, kind, { sort, fits } = {}) => library.search(query, kind, { sort, ...(fits ? { room: (bytes: number) => fitOf(bytes, engine.status.memoryTotal, engine.status.ramTotal) !== 'none' } : {}) }),
    repoFiles: (repo) => library.repoFiles(repo),
    download: (repo, file, helper) => library.download(repo, file, helper),
    cancelDownload: (id) => library.cancel(id),
    async removeModel(id) {
      if (neededOf(starters, library.models()).has(id)) throw new Error(strings.downloads.needed);
      if (engine.status.modelId === id) await engine.stop();
      library.remove(id);
      const settings = store.settings();
      if (settings.startModel === id) { store.saveSettings({ ...settings, startModel: '' }); send('settings'); }
    },
    nameModel: (id, name) => library.rename(id, name),
    load: (id) => load(id),
    async loadVoice(id) {
      const model = library.models().find((m) => m.id === id && m.reads);
      if (!model) throw new Error('This voice is no longer on this PC.');
      await engine.voice.load(model);
      log.add('app', `${model.name} is loaded for reading aloud, ${engine.voice.status.place === 'gpu' ? 'graphics card' : 'processor'}`);
    },
    async stopVoice() {
      // It may still be starting. What is read here was ended by the page, which takes a moment.
      for (let i = 0; i < 200 && engine.voice.status.state === 'starting'; i++) await new Promise((done) => setTimeout(done, 100));
      for (let i = 0; i < 15 && engine.voice.busy; i++) await new Promise((done) => setTimeout(done, 100));
      if (engine.voice.busy) throw new Error('The voice is reading for another program. Try again when it has finished.');
      await engine.voice.stop();
    },
    unload() { const held = engine.held(); if (held) throw new Error(held); return engine.stop(); },
    setUpEngine() { void setup.start().then(() => engine.start()); },
    chats: () => store.chats(),
    chat: (id) => store.chat(id),
    saveChat: (chat) => store.saveChat(chat),
    renameChat: (id, title) => store.renameChat(id, title),
    removeChat: (id) => store.removeChat(id),
    saveFile(name, text) {
      const [, plain = 'file', type = 'txt'] = /^(.*?)(?:\.([a-z0-9]{1,10}))?$/i.exec(name.split(/[\\/]/).at(-1)!) ?? [];
      // A name from a model must not become a program or a place elsewhere.
      const file = freeFile(plain.replace(/[<>:"|?*\u0000-\u001f]/g, ' ').trim().replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '$1-file').replace(/^\.+|[. ]+$/g, '').slice(0, 100) || 'file', /^(exe|dll|com|scr|msi|lnk|pif|cpl|hta|reg)$/i.test(type) ? 'txt' : type);
      writeFileSync(file, text);
      return file;
    },
    ratings: () => store.ratings(),
    rate: (rating) => store.rate(rating),
    removeRating: (id) => store.removeRating(id),
    exportRatings() {
      const file = freeFile('lomodo-ratings', 'jsonl');
      writeFileSync(file, store.ratings().map((r) => `${JSON.stringify(forTraining(r))}\n`).join(''));
      return file;
    },
    moveChat: (id, project) => store.moveChat(id, project),
    projects: () => store.projects(),
    saveProject(project) { store.saveProject(project); send('projects'); },
    removeProject(id, chats) { store.removeProject(id, chats); send('projects'); },
    addProjectFile(project, file) { store.addProjectFile(project, file); send('projects'); },
    removeProjectFile(project, file) { store.removeProjectFile(project, file); send('projects'); },
    characters: () => store.characters(),
    saveCharacter: (character) => keepCharacter(character),
    removeCharacter(id) { store.removeCharacter(id); send('characters'); },
    saveBytes(name, data) { const [, plain, type] = /^([\w -]{1,80})\.(png|json)$/.exec(name) ?? []; if (!plain) throw new Error('This name is not possible for a file.'); const file = freeFile(plain, type!); writeFileSync(file, Buffer.from(data, 'base64')); return file; },
    skills: () => skills.all(),
    saveSkill(before, skill) {
      skills.save(before, skill);
      if (before && before !== skill.name) renamed(before, skill.name);
    },
    setSkill: (name, change) => skills.set(name, change),
    removeSkill(name) {
      const user = agents.book.agents().find((a) => a.tools.some((t) => t.from === 'skill' && t.name === name));
      if (user) throw new Error(`${user.name} uses this skill. Remove it there first.`);
      skills.remove(name);
      renamed(name, null);
    },
    async chatTools(connect): Promise<ChatTool[]> {
      const own = ownTools.filter((t) => FOR_CHATS.includes(t.name)).sort((a, b) => FOR_CHATS.indexOf(a.name) - FOR_CHATS.indexOf(b.name));
      const servers = agents.book.servers();
      // One slow server does not keep the others waiting. Its tools come the next time.
      if (connect) await Promise.race([Promise.allSettled(servers.map((s) => agents.servers.connect(s.id))), new Promise((done) => setTimeout(done, 6000))]);
      return [
        ...own.map(({ name, description, risky }): ChatTool => ({ key: `own/${name}`, name, description, risky, from: 'own' })),
        ...agents.book.httpTools().map(({ name, description, method }): ChatTool => ({ key: `http/${name}`, name, description, risky: method !== 'GET', from: 'http' })),
        ...servers.flatMap((s) => { const live = agents.servers.state(s.id); return live.state === 'ready' ? live.tools.map((t): ChatTool => ({ key: keyOf(t), name: t.name, description: t.description, risky: true, from: 'mcp', server: s.name })) : []; }),
      ];
    },
    lookAtSkill: (files) => skills.look(files),
    async pickSkill() {
      if (!onFolder) return 'browser';
      picking ??= new Promise<string>((resolve) => { chosen = (folder) => { picking = undefined; resolve(folder); }; onFolder(); });
      const folder = await picking;
      return folder === '?' ? 'browser' : folder ? skills.look(filesIn(folder)) : null;
    },
    addSkill: (draft, on) => skills.add(draft, on),
    addSkillFile: (name, { path, data }) => skills.addFile(name, path, Buffer.from(data, 'base64')),
    removeSkillFile: (name, path) => skills.removeFile(name, path),
    async useProgram(id, tool, input, given) {
      const control = new AbortController();
      running.set(id, control);
      try { return await programs.use(tool, (input ?? {}) as Record<string, unknown>, skills.all().filter((s) => s.on).map((s) => s.name), { owner: 'chat', given, save: keepFile }, control.signal); }
      // Without what the program said, because that may be private.
      catch (error) { if (!control.signal.aborted) log.add('app', `A program of a skill failed: ${(error as Error).message.split('\n')[0]}`, 'warn'); throw error; }
      finally { running.delete(id); }
    },
    stopProgram(id) { running.get(id)?.abort(); },
    removePackage: (kind, name) => programs.box.remove(kind, name),
    async clearPackages() { await programs.box.clear(); log.add('app', 'The packages for programs of skills are deleted'); },
    exportSkill(name) {
      const file = freeFile(name, 'zip');
      writeFileSync(file, skills.pack(name));
      return file;
    },
    settings: () => store.settings(),
    async saveSettings(change) {
      const was = store.settings();
      const next = { ...was, ...change };
      checkSettings(next);
      await engine.moveApi(next);
      // Another change may have come in while the address moved.
      const settings = { ...store.settings(), ...change };
      const changed = (Object.keys(change) as (keyof Settings)[]).filter((name) => JSON.stringify(change[name]) !== JSON.stringify(was[name]));
      store.saveSettings(settings);
      // The names only. The key is a secret, and folders are private.
      if (changed.length) log.add('app', `Settings changed: ${changed.join(', ')}`);
      engine.settingsChanged();
      onSettings?.(settings);
      if (window) dictate.follow();
      send('settings');
      send('models');
    },
    newKey: () => createKey(),
    embed: (texts) => engine.embed(texts),
    decide: (state, questions) => engine.decide({ state, questions }),
    windowsVoices: () => reader.voices(),
    downloadHistory: () => store.pastDownloads(),
    forgetDownload: (id) => store.forgetDownload(id),
    engineFacts: () => engineFacts(engine.root(), home.box),
    enginePrograms: () => memoryOf(engine.programs(library.models())),
    openEngine() { spawn('explorer.exe', [engine.root()], { detached: true, stdio: 'ignore' }).unref(); },
    async overview() {
      await engine.measure();
      return { status: engine.status, downloads: library.downloads() };
    },
    callWindow(what) { if (['on', 'off', 'show'].includes(what)) onCall?.(what); },
    checkUpdate: () => updater.check(),
    getUpdate() { void updater.download(); },
    stopUpdate: () => updater.stop(),
    installUpdate: () => updater.start(),
    openLogs() { spawn('explorer.exe', [home.logs], { detached: true, stdio: 'ignore' }).unref(); },
    pauseApi(on) { if (engine.status.paused !== on) log.add('app', on ? 'The API is switched off' : 'The API is switched on'); engine.pause(on); },
    openFolder() { spawn('explorer.exe', [store.settings().folder], { detached: true, stdio: 'ignore' }).unref(); },
  };

  function keepCharacter(given: Character): Character {
    const others = store.characters();
    const character = { ...given, name: given.name.trim(), short: given.short.trim() || shortFrom(given.name, others.filter((c) => c.id !== given.id).map((c) => c.short)), updated: Date.now() };
    checkCharacter(character, others);
    store.saveCharacter(character);
    send('characters');
    return character;
  }

  /** A new file in the folder for downloads. */
  function freeFile(name: string, type: string): string {
    const place = join(homedir(), 'Downloads');
    const to = process.env.APP_HOME || !existsSync(place) ? home.data : place;
    let file = join(to, `${name}.${type}`);
    for (let i = 2; existsSync(file); i++) file = join(to, `${name} (${i}).${type}`);
    return file;
  }

  /** Projects and agents keep a skill that got another name. Null means it is gone. */
  function renamed(before: string, name: string | null) {
    for (const project of store.projects()) if (project.skills.includes(before)) store.saveProject({ ...project, skills: project.skills.flatMap((s) => (s !== before ? [s] : name ? [name] : [])) });
    if (name) for (const agent of agents.book.agents()) if (agent.tools.some((t) => t.from === 'skill' && t.name === before)) agents.book.saveAgent({ ...agent, tools: agent.tools.map((t) => (t.from === 'skill' && t.name === before ? { ...t, name } : t)) });
    send('projects');
  }

  /** Tools as the model gets them. One that is gone or whose server does not start is left out, and the log says so. */
  async function offersOf(body: string): Promise<Record<string, unknown>[]> {
    const { uses = [], must = [] } = JSON.parse(body) as { uses?: string[]; must?: string[] };
    const names = [...callNames(uses)].filter(([, key]) => !must.length || must.includes(key));
    const offers = await Promise.all(names.map(async ([name, key]) => {
      if (key.startsWith('own/') && !FOR_CHATS.includes(useOf(key).name)) return null;
      try { const { description, schema } = await agents.runner.info(useOf(key)); return { type: 'function', function: { name, description, parameters: schema } }; }
      catch (error) { log.add('app', `${name}: ${(error as Error).message}`, 'warn'); return null; }
    }));
    return offers.filter((o) => o !== null);
  }

  // Every second while an answer is written, otherwise every four.
  let tick = 0;
  const awake = new Awake();
  const timer = setInterval(() => {
    const slow = ++tick % 4 === 0;
    // Also when the page is closed, because other apps can still use the API.
    void engine.guard();
    awake.tick(gateway.busy || engine.active > 0 || engine.voice.busy || agents.runner.working || updater.news.state === 'downloading' || library.downloads().some((d) => d.state === 'downloading' || d.state === 'checking'));
    if (!listeners.size) return;
    if (slow || engine.active) void engine.measure();
    if (slow) send('models');
  }, 1000);
  const stop = () => {
    clearInterval(timer);
    awake.close();
    library.close();
    updater.close();
    setup.close();
    reader.close();
    agents.close();
    dictate.close();
    engine.close();
  };
  process.once('exit', stop);
  const prepared = setup.start().then(() => engine.clearLeftover());
  const ready = prepared.then(() => engine.start());
  // The model of the dictation comes at once, when the engine is there.
  if (window) {
    const { startModel } = store.settings();
    const first = library.models().some((m) => m.id === startModel) ? startModel : '';
    // The chat can be written in at once. A model that has no room now says so in its place.
    if (first) engine.rest(first);
    void ready.then(async () => { dictate.follow(); if (first && gateway.resting === first) await load(first, 'bring'); }).catch(() => {});
  }
  /** Until then the right engine for this PC is not known, and a load would lose its engine to the clean-up. */
  async function load(id: string, how: 'load' | 'bring' = 'load') {
    if (!engine.status.setup) await prepared;
    await engine[how](library.find(id));
  }

  /** The page that the menu next to the clock asked for, until a window is there to show it. */
  let asked = '';
  const show = (page: string) => {
    asked = page;
    if (!listeners.size) return;
    listeners.forEach((listener) => listener.write(`data: ${JSON.stringify({ type: 'show', page })}\n\n`));
    asked = '';
  };
  const copy = (text: string) => { const clip = spawn('clip.exe', { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }); clip.on('error', () => {}); clip.stdin!.end(text); };
  const tray = async (id: string) => {
    const [, what = '', about = ''] = /^(\S+) ?(.*)$/.exec(id) ?? [];
    try {
      if (what === 'load') await load(about);
      else if (what === 'unload') await calls.unload();
      else if (what === 'pause' || what === 'resume') await calls.pauseApi(what === 'pause');
      else if (what === 'copy') copy(about === 'key' ? store.settings().key : `${engine.address()}/v1`);
      else if (what === 'network') await calls.saveSettings({ network: !store.settings().network });
      else if (what === 'show') show(about);
    } catch (error) { log.add('app', `Menu next to the clock: ${(error as Error).message}`, 'error'); }
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const reply = (status: number, body: unknown) => {
      if (response.headersSent) return void response.end();
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    };
    try {
      if (!isOwnPage(request.headers)) return reply(403, { error: { message: 'Not allowed.' } });
      if (request.url === '/events') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        for (const event of Object.values(make)) response.write(`data: ${JSON.stringify(event())}\n\n`);
        listeners.add(response);
        request.once('close', () => listeners.delete(response));
        if (asked) show(asked);
        return;
      }
      if (request.url === '/logs') {
        response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        request.once('close', log.watch((lines) => response.write(`data: ${JSON.stringify(lines)}\n\n`)));
        return;
      }
      /** Runs until it is done or the page stops waiting. */
      const whileOpen = async (work: (signal: AbortSignal) => Promise<void>) => {
        const control = new AbortController();
        engine.active++;
        // A test goes through the public API, which counts it by itself.
        const done = request.url === '/try' ? () => {} : gateway.turns.begin();
        const began = Date.now();
        const job = { '/chat': 'Chat answer', '/transcribe': 'Transcription', '/speech': 'Speech' }[request.url!];
        response.once('close', () => { engine.active--; done(); control.abort(); if (job) log.add('app', `${job}, ${((Date.now() - began) / 1000).toFixed(1)} s${response.writableFinished ? '' : ', stopped'}`); });
        await work(control.signal).catch((error) => { if (!control.signal.aborted) throw error; });
      };
      if (request.url === '/transcribe' && request.method === 'POST' && request.headers['content-type'] === 'audio/wav') {
        const sound = await readBody(request);
        return await whileOpen(async (signal) => reply(200, { text: await engine.transcribe(sound, signal, String(request.headers['x-language'] ?? '')) }));
      }
      if (request.url === '/pack' && request.method === 'POST' && request.headers['content-type'] === 'audio/wav') {
        const wav = await readBody(request, 512 * 1024 * 1024);
        return void response.writeHead(200, { 'Content-Type': 'audio/mpeg' }).end(await pack(wav.subarray(44), 'mp3', wav.readUInt32LE(24)));
      }
      if (request.method !== 'POST' || !request.headers['content-type']?.startsWith('application/json')) return reply(405, { error: { message: 'Not allowed.' } });
      const body = (await readBody(request)).toString('utf8');
      if (request.url === '/voice') {
        const { text, voice } = JSON.parse(body);
        const sound = await reader.say(String(text), String(voice));
        return void response.writeHead(200, { 'Content-Type': 'audio/wav' }).end(sound);
      }
      if (request.url === '/try') {
        return await whileOpen(async (signal) => {
          const answer = await engine.tryApi(JSON.parse(body), signal);
          // The status of the API is news for the reader, and not an error of this page.
          response.writeHead(200, { 'Content-Type': answer.headers.get('content-type') ?? 'text/plain', 'X-Api-Status': answer.status });
          if (!answer.body) return void response.end();
          await pipeline(Readable.fromWeb(answer.body as never), response);
        });
      }
      if (request.url === '/read') {
        // It has a process of its own, so it does not count as work of the model in use.
        const control = new AbortController();
        response.once('close', () => control.abort());
        const { model: id, ...wish } = JSON.parse(body) as { model: string; input: string; voice: string; speed: number };
        const model = library.find(id);
        const began = Date.now();
        try {
          for await (const piece of engine.voice.speak(model, wishOf(model, wish), control.signal)) {
            if (!response.headersSent) response.writeHead(200, { 'Content-Type': `audio/pcm;rate=${VOICE_RATE}` });
            response.write(piece);
          }
          log.add('app', `Text to speech, ${((Date.now() - began) / 1000).toFixed(1)} s, ${engine.voice.status.place === 'gpu' ? 'graphics card' : 'processor'}`);
          return void response.end();
        } catch (error) {
          if (control.signal.aborted) return;
          // The sound has begun already. A cut connection tells the page that something is missing.
          if (response.headersSent) { log.add('app', `Text to speech: ${(error as Error).message}`, 'error'); return void response.destroy(); }
          throw error;
        }
      }
      if (request.url === '/chat' || request.url === '/speech') {
        return await whileOpen(async (signal) => {
          const answer = request.url === '/chat' ? await engine.chat(briefed({ store, skills }, body, contextNow(), await offersOf(body)), signal) : await (({ input, voice, live }: { input?: unknown; voice?: unknown; live?: unknown }) => engine.speak(String(input ?? ''), signal, { live: live === true, ...(typeof voice === 'string' && voice ? { voice } : {}) }))(JSON.parse(body));
          response.writeHead(answer.status, { 'Content-Type': answer.headers.get('content-type') ?? 'application/json' });
          await pipeline(Readable.fromWeb(answer.body as never), response);
        });
      }
      const name = request.url?.replace('/call/', '') ?? '';
      if (!Object.hasOwn(calls, name)) return reply(404, { error: { message: 'Unknown call.' } });
      const result = await (calls[name as keyof Calls] as (...args: unknown[]) => unknown)(...JSON.parse(body));
      reply(200, { result: result ?? null });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log.add('app', `${request.url?.replace(/^\/(call\/)?/, '')}: ${message}`, 'error');
      reply(500, { error: { message } });
    }
  };
  const upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!isOwnPage(request.headers)) return refuse(socket, '403 Forbidden');
    if (request.url !== '/live') return refuse(socket, '404 Not Found');
    engine.active++;
    socket.once('close', () => { engine.active--; });
    if (!gateway.target && gateway.resting) return void gateway.wake().then(() => gateway.call(request, socket, head), () => refuse(socket, '503 Service Unavailable'));
    void gateway.call(request, socket, head);
  };
  return {
    handle, upgrade, ready, tray, chosen: (folder) => chosen(folder), log, close() { log.add('app', 'Lomodo ended'); log.close(); built = false; stop(); agents.book.close(); store.close(); },
    status: () => engine.status, settings: () => store.settings(), models: () => library.models(), load,
  };
}
