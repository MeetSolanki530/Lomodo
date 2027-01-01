import type { Socket } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { buffer } from 'node:stream/consumers';
import type { Calls, Character, Download, Skill, Status } from '../src/lib/backend/types.ts';
import { accents, isOwn } from '../src/lib/accent.ts';
import { strings } from '../src/lib/strings.ts';
import { Answer } from '../src/lib/answer.ts';
import { httpChat, httpVoice, readEvents } from '../src/lib/backend/sse.ts';
import { gigabytes } from '../src/lib/format.ts';
import { AgentBook } from './agents/book.ts';
import { NOT_RUNNING, agentsText, charactersText, pickCharacter, skillsText, exactModel, modelDetails, modelList, onCpu, pageOf, pickAgent, pickFile, pickModel, statusText } from './command.ts';
import { Prose } from './prose.ts';
import { bar, bold, field, grey, inked, main, red, seen, sign, typed, useColour, wordsFrom } from './ink.ts';
import { pick } from './picker.ts';
import { Library, type LocalModel } from './models/library.ts';
import { folders, homeFolder, sharedSkills } from './service.ts';
import { Skills } from './skills.ts';
import { HEADER, takeKey } from './door.ts';
import { findSeat } from './single.ts';
import { Store } from './store.ts';

// The commands of a terminal, except "serve". They use the running Lomodo, or only the files when none runs.
type Remote = Calls & { address: string; other: Socket; ask: typeof fetch };

/** Asks the service like its own page, for what the public API does not have. 'told' is the address with the key. */
export function pageFetch(told: string): typeof fetch {
  const { address, key } = takeKey(told);
  return (path, init) => fetch(`${address}${String(path)}`, { ...init, headers: { ...(init?.headers as Record<string, string>), [HEADER]: key } });
}

/** The app or "lomodo serve" that runs now. */
export async function findRunning(): Promise<Remote | null> {
  const seat = await findSeat(homeFolder());
  return seat && remote(seat.address, seat.other);
}

function remote(told: string, other: Socket): Remote {
  const { address, key } = takeKey(told);
  return new Proxy({ address, other, ask: pageFetch(told) } as Remote, {
    get: (known, name) => Reflect.get(known, name) ?? (name === 'then' ? undefined : async (...args: unknown[]) => {
      const response = await fetch(`${address}/app/call/${String(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', [HEADER]: key }, body: JSON.stringify(args) })
        .catch(() => { throw new Error('Lomodo was closed.'); });
      const { result, error } = (await response.json()) as { result: unknown; error?: { message: string } };
      if (error) throw new Error(error.message);
      return result;
    }),
  });
}
async function mustRun(): Promise<Remote> {
  const running = await findRunning();
  if (!running) throw new Error(NOT_RUNNING);
  return running;
}

/** Settings and model files, which need no running Lomodo. */
export function desk() {
  const { data, models } = folders();
  const store = new Store(join(data, 'app.db'), { folder: models });
  const { accent, cliAccent } = store.settings();
  useColour(cliAccent || accent);
  return { store, library: new Library(() => store.settings().folder, () => {}, undefined, undefined, store) };
}

export function list() { console.log(modelList(desk().library.models()) || 'There is no model on this PC yet.'); }
function agentsHere() {
  const book = new AgentBook(join(folders().data, 'app.db'));
  try { return book.agents(); } finally { book.close(); }
}
export function agents() { console.log(agentsText(agentsHere(), desk().library.models())); }
const skillsHere = (store: Store) => new Skills(folders().skills, sharedSkills(), store).all().filter((s) => !s.problem);
export function characters() { console.log(charactersText(desk().store.characters())); }
export function skills() { console.log(skillsText(skillsHere(desk().store))); }
export function show(wanted?: string) { console.log(modelDetails(pickModel(desk().library.models(), wanted, 'show'))); }
export function key() { console.log(desk().store.settings().key); }

/** The colour of the text in a terminal. The app and its icons have their own, in Settings. */
export async function colour(wanted?: string) {
  const { store } = desk();
  const names = accents as readonly string[];
  const { accent, cliAccent } = store.settings();
  const now = cliAccent || accent;
  const choice = wanted?.toLowerCase().replace(/^(?=[\da-f]{6}$)/, '#') ?? (typed() && seen() ? await pick(now) : null);
  if (!choice) {
    if (!wanted && !process.stdin.isTTY) console.log(`${[...names, ...(isOwn(now) ? [now] : [])].map((name) => `${inked() ? `${field(name)} ` : ''}${name === now ? bold(name) : name}`).join('\n')}\n\n${grey('Change it with, for example: lomodo colour blue, or: lomodo colour "#c2571a"')}`);
    return;
  }
  if (choice !== 'app' && !names.includes(choice) && !isOwn(choice)) throw new Error(`There is no colour "${wanted}". Choose ${names.join(', ')}, a number such as "#c2571a", or app for the colour of the app.`);
  const next = { cliAccent: choice === 'app' ? '' : choice };
  const running = await findRunning();
  if (running) await running.saveSettings({ ...await running.settings(), ...next });
  else store.saveSettings({ ...store.settings(), ...next });
  useColour(next.cliAccent || accent);
  console.log(`The text in a terminal is now ${main(choice === 'app' ? 'like the app' : choice)}.`);
}

export async function status() {
  const { store, library } = desk();
  const running = await mustRun();
  const { status, downloads, image } = await running.overview();
  console.log(statusText(status, store.settings(), library.models(), downloads, image));
}

export async function load(wanted?: string) {
  const running = await mustRun();
  const model = pickModel(desk().library.models(), wanted, 'load');
  console.log(`Loading ${model.name}`);
  await running.load(model.id);
  const { status } = await running.overview();
  if (status.state !== 'running' || status.modelId !== model.id) throw new Error(status.error ?? 'Another model was chosen in the meantime.');
  console.log(`${main(model.name)} is ready.`);
}

export async function unload() {
  const running = await mustRun();
  const { status: { modelId }, image } = await running.overview();
  await running.unload();
  if (image) { await running.unloadImageModel(); console.log(`${image.name} is unloaded.`); if (!modelId) return; }
  console.log(modelId ? `${desk().library.models().find((m) => m.id === modelId)?.name ?? modelId} is unloaded.` : 'No model was loaded.');
}

export async function remove(wanted?: string) {
  const { library } = desk();
  const model = exactModel(library.models(), wanted);
  const running = await findRunning();
  if (running) await running.removeModel(model.id);
  else library.remove(model.id);
  console.log(`${model.name} is deleted. ${gigabytes(model.bytes)} GB are free again.`);
}

/** The app does the download when it runs, so it also shows there. */
export async function pull(wanted?: string) {
  const { repo, size } = pageOf(wanted);
  const { library } = desk();
  const { files, helper } = await library.repoFiles(repo);
  const file = pickFile(files, repo, size, helper?.bytes);
  const running = await findRunning();
  const at = running ?? { download: library.download.bind(library), overview: async () => ({ downloads: library.downloads() }), cancelDownload: async (id: string) => library.cancel(id) };
  const id = `${repo}/${file.path}`;
  process.once('SIGINT', () => {
    void at.cancelDownload(id).finally(() => { console.log('\nStopped. The same command goes on where it ended.'); process.exit(1); });
  });
  await at.download(repo, file.path, helper !== null);
  const live = process.stdout.isTTY;
  let said = '';
  for (;;) {
    const item: Download | undefined = (await at.overview()).downloads.find((d) => d.id === id);
    if (!item) throw new Error('The download was cancelled.');
    if (item.state === 'failed') throw new Error(item.error);
    const percent = Math.floor((100 * item.done) / item.total);
    const line = item.state === 'checking' ? 'Checking the file' : `${live ? `${bar(item.done / item.total)}  ` : ''}${live ? percent : percent - (percent % 10)}% of ${gigabytes(item.total)} GB${live && item.speed ? `, ${(item.speed / 1e6).toFixed(1)} MB/s` : ''}`;
    if (item.state !== 'done' && line !== said) { if (live) process.stdout.write(`\r${line}\x1b[K`); else console.log(line); said = line; }
    if (item.state === 'done') {
      const name = library.models().find((m) => m.id === item.modelId)?.short ?? item.modelId;
      if (live) process.stdout.write('\r\x1b[K');
      return console.log(`${item.name} is on this PC as ${name}.`);
    }
    await new Promise((done) => setTimeout(done, 300));
  }
}

interface Opened { load(id: string): Promise<void>; close(): void; status(): Status; ask: typeof fetch }
type Ask = (words: string, signal: AbortSignal, question: (text: string) => Promise<string>) => Promise<void>;

/** Asks once, or goes on line by line until /bye. */
async function converse(name: string, question: string, ask: Ask, skills: string[] = []) {
  const { stdin, stdout } = process;
  const lines = typed() ? createInterface({ input: stdin, output: stdout, terminal: Boolean(stdin.isTTY && stdout.isTTY), prompt: `\n${main('>')} `,
    // Tab fills in the name of a skill, or shows those that begin like this.
    completer: (line: string) => (/^\/[\w-]*$/.test(line) ? [skills.map((s) => `/${s} `).filter((s) => s.startsWith(line)), line] : [[], line]) }) : null;
  const answer = (text: string) => (lines ? new Promise<string>((done) => lines.question(text, done)) : Promise.resolve(''));
  let reply: AbortController | null = null;
  const turn = async (words: string) => {
    reply = new AbortController();
    try { await ask(words, reply.signal, answer); } catch (error) { if (!reply.signal.aborted) throw error; } finally { reply = null; }
    stdout.write('\n');
  };
  lines?.on('SIGINT', () => { if (reply) reply.abort(); else lines.close(); });
  try {
    if (question || !lines) return await turn(question);
    console.log(`${sign()} ${bold(name)} is ready. ${grey(`Ctrl+C stops an answer, /bye ends the chat.${skills.length ? ' Type / and Tab for your skills.' : ''}`)}`.trimStart());
    lines.prompt();
    for await (const line of lines) {
      if (/^\/(bye|exit|quit)$/.test(line.trim())) break;
      if (line.trim()) await turn(line.trim()).catch((error: Error) => console.error(red(error.message)));
      lines.prompt();
    }
  } finally { lines?.close(); }
}

/** Its own model, or the first one that chats. */
function characterModel(character: Character, models: LocalModel[]): LocalModel {
  if (character.model) return models.find((m) => m.id === character.model) ?? (() => { throw new Error(`The model of ${character.name} is no longer on this PC. Choose another one in the app.`); })();
  const chatty = models.filter((m) => m.chats);
  if (!chatty.length) throw new Error('There is no chat model on this PC yet. Open Lomodo to find one, or use "lomodo pull".');
  return chatty[0]!;
}

/** Chats in the terminal, through the same API as other apps. 'open' starts a Lomodo when none runs. */
export async function run([wanted, ...words]: string[], open: () => Promise<Opened>) {
  const { store, library } = desk();
  const models = library.models();
  const agent = /^agent\//i.test(wanted ?? '') ? pickAgent(agentsHere(), models, wanted!) : null;
  const character = /^character\//i.test(wanted ?? '') ? pickCharacter(store.characters(), wanted!) : null;
  const model = agent ? null : character ? characterModel(character, models) : pickModel(models, wanted, 'run');
  if (model && !model.chats) throw new Error(`${model.name} can’t chat. ${model.embeds ? 'It makes embeddings.' : model.transcribes ? 'It writes down speech.' : model.reads ? 'It reads texts aloud.' : 'It answers typed questions.'} Use it in the app or through the API.`);
  const { stdin } = process;
  const name = agent ? `agent/${agent.name}` : character ? `character/${character.short}` : model!.short;
  const question = words.join(' ') || (typed() ? '' : wordsFrom(await buffer(stdin)).trim());
  if (!question && !typed()) throw new Error(`Type a question, for example: lomodo run ${name} "Why did my bread come out flat?"`);
  // A wrong name is said before the model is loaded.
  if (!agent && question.startsWith('/')) skillIn(question, skillsHere(store));
  const running = await findRunning();
  const at = running ?? await open();
  if (model && (!running || (await running.overview()).status.modelId !== model.id)) {
    console.error(`Loading ${model.name}`);
    await at.load(model.id);
  }
  if (model && running) { const { status } = await running.overview(); if (seen() && onCpu(status)) console.error(grey('It runs on the processor, so answers are slower.')); }
  const { port, key } = store.settings();
  const send = async (path: string, body: object, signal?: AbortSignal) => {
    const response = await fetch(`http://127.0.0.1:${port}/v1${path}`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(((await response.json()) as { error: { message: string } }).error.message);
    return response;
  };
  try {
    if (character?.first && !question && seen()) console.error(new Prose().add(character.first.replace(/\{\{char\}\}/gi, character.name).replace(/\{\{user\}\}/gi, 'you'), true));
    await converse(agent?.name ?? character?.name ?? model!.name, question, agent ? withAgent(agent.name, send) : withModel(name, send, () => skillsHere(store)), agent ? [] : skillsHere(store).filter((s) => s.on).map((s) => s.name));
  } finally {
    if ('close' in at) at.close();
  }
}

/** A call in the terminal, with the same code as in the app. */
export async function talk(wanted: string | undefined, open: () => Promise<Opened>) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(strings.cli.noTerminal);
  const { store, library } = desk();
  const settings = store.settings();
  const able = library.models().filter((m) => m.chats && m.audioIn);
  const running = await findRunning();
  const current = running && (await running.overview()).status.modelId;
  const model = wanted ? pickModel(library.models(), wanted, 'talk') : able.find((m) => m.id === current) ?? able.find((m) => m.audioOut) ?? pickModel(able, wanted, 'talk');
  if (!able.includes(model)) throw new Error(strings.cli.cannotTalk(model.name));
  const at = running ?? await open();
  try {
    if (current !== model.id) { console.error(`Loading ${model.name}`); await at.load(model.id); }
    const { status } = running ? await running.overview() : { status: (at as Opened).status() };
    console.log(`${sign()} ${bold(model.name)}`.trimStart());
    // Only this command needs the code of calls.
    const { talk: begin } = await import('./talk.ts');
    await begin({
      model, context: status.context || settings.context, settings, voices: status.voices, streamChat: httpChat('/app/chat', at.ask), speakLive: httpVoice('/app/speech', at.ask),
      openLine(onEvent, onLost) {
        const Socket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket;
        const line = new Socket(`ws://127.0.0.1:${settings.port}/v1/realtime?model=${encodeURIComponent(model.short)}`, { headers: { Authorization: `Bearer ${settings.key}` } });
        let live = true;
        const lost = () => { if (live) { live = false; onLost(); } };
        line.onopen = () => onEvent({ type: 'open' });
        line.onmessage = ({ data }) => { if (live) onEvent(JSON.parse(String(data))); };
        line.onclose = line.onerror = lost;
        return { send(event) { if (line.readyState === WebSocket.OPEN) line.send(JSON.stringify(event)); }, close() { live = false; line.close(); } };
      },
    });
  } finally { if ('close' in at) at.close(); }
}

/** The skill that a line begins with. Null when it does not begin with a slash and a name. 'near' are those that look like it. */
function skillIn(line: string, all: Skill[]): { found?: Skill; near: Skill[]; rest: string } | null {
  // A path such as /etc/hosts is no skill.
  const [, name, rest = ''] = /^\/([\w-]*)(?:\s+([\s\S]*))?$/.exec(line) ?? [];
  if (name === undefined) return null;
  const found = all.find((s) => s.name === name.toLowerCase());
  if (found && !found.on) throw new Error(`The skill ${found.name} is switched off. Switch it on in Lomodo, on the Skills page.`);
  const near = all.filter((s) => s.on && s.name.includes(name.toLowerCase()));
  if (!found && !near.length && all.length && name) throw new Error(`There is no skill "${name}". Type "lomodo skills" to see them.`);
  return { found, near: near.length ? near : all, rest };
}

type Send = (path: string, body: object, signal?: AbortSignal) => Promise<Response>;

function withModel(model: string, send: Send, known: () => Skill[]): Ask {
  const { stdout } = process;
  const messages: { role: string; content: string }[] = [];
  /** They stay for the whole chat, as in the app. */
  const skills: string[] = [];
  return async (typedIn, signal) => {
    let content = typedIn;
    const asked = skillIn(typedIn, known());
    if (asked) {
      const { found, near, rest } = asked;
      if (!found) return void stdout.write(skillsText(near));
      if (!skills.includes(found.name)) { skills.push(found.name); if (seen()) console.error(`${grey('Skill')}  ${main(found.name)}\n`); }
      if (!rest.trim()) return;
      content = rest.trim();
    }
    messages.push({ role: 'user', content });
    const answer = new Answer(true, () => 0);
    const ink = new Prose();
    let [thought, said] = [0, 0];
    const tell = () => {
      // Thinking is for people. A program that reads the output only wants the answer.
      if (seen() && answer.thinking.length > thought) { stdout.write(grey(answer.thinking.slice(thought))); thought = answer.thinking.length; }
      if (answer.text.length > said) { stdout.write(`${!said && thought ? '\n\n' : ''}${ink.add(answer.text.slice(said))}`); said = answer.text.length; }
    };
    try {
      const response = await send('/chat/completions', { model, messages, stream: true, ...(skills.length ? { skills } : {}) }, signal);
      const decoder = new TextDecoder();
      for await (const chunk of response.body!) { answer.add(decoder.decode(chunk, { stream: true })); tell(); }
      stdout.write(ink.add('', true));
      if (answer.error) throw new Error(answer.error);
      const speed = /"predicted_n":(\d+)(?:.*?)"predicted_per_second":([\d.]+)/.exec(answer.raw);
      if (seen() && speed) stdout.write(grey(`\n${Number(speed[2]).toFixed(1)} tokens/s, ${speed[1]} tokens`));
    } catch (error) {
      if (!signal.aborted) { messages.pop(); throw error; }
    }
    messages.push({ role: 'assistant', content: answer.text });
  };
}

/** Shows the tools an agent uses, and asks before those that wait for a yes. The steps go to the error output, so that a program only reads the answer. */
function withAgent(name: string, send: Send): Ask {
  let thread: string | undefined;
  const short = (value: unknown) => { const text = JSON.stringify(value) ?? ''; return text.length > 300 ? `${text.slice(0, 300)}…` : text; };
  return async (input, signal, question) => {
    const response = await send(`/agents/${name}/runs`, { input, stream: true, ...(thread ? { thread_id: thread } : {}) }, signal);
    let id = '';
    for await (const line of readEvents(response.body!)) {
      const event = JSON.parse(line);
      const { step, run: whole } = event;
      if (event.type === 'run.created') { id = whole.id; thread = whole.thread_id; }
      else if (event.type === 'run.requires_approval') {
        console.error(`${step.agent} wants to use ${step.name} ${short(step.input)}`);
        const said = (await question('Allow it? y = yes, a = always in this run, n = no: ')).trim().toLowerCase();
        if (!typed()) console.error('Nobody can be asked here, so it is refused.');
        await send(`/runs/${id}/approve`, { step_id: step.id, approve: /^(y|yes|a)$/.test(said), always: said === 'a' });
      } else if (event.type === 'step.completed' && step.type === 'handoff') console.error(grey(`${step.agent} hands over to ${step.name}`));
      else if (event.type === 'step.completed' && step.type === 'tool') console.error(grey(`${step.name} ${short(step.input)}${step.status === 'completed' ? '' : `: ${step.error?.message ?? step.status}`}`));
      else if (event.type === 'run.completed') process.stdout.write(new Prose().add(whole.output, true));
      else if (event.type === 'run.failed') throw new Error(whole.error.message);
    }
  };
}
