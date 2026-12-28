import type { Socket } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { text as readText } from 'node:stream/consumers';
import type { Calls, Download } from '../src/lib/backend/types.ts';
import { Answer } from '../src/lib/answer.ts';
import { gigabytes } from '../src/lib/format.ts';
import { NOT_RUNNING, exactModel, modelDetails, modelList, pageOf, pickFile, pickModel, statusText } from './command.ts';
import { Library } from './models/library.ts';
import { folders, homeFolder } from './service.ts';
import { findSeat } from './single.ts';
import { Store } from './store.ts';

// The commands of a terminal, except "serve". They use the running Lomodo, or only the files when none runs.
type Remote = Calls & { address: string; other: Socket };

/** The app or "lomodo serve" that runs now. */
export async function findRunning(): Promise<Remote | null> {
  const seat = await findSeat(homeFolder());
  return seat && remote(seat.address, seat.other);
}

function remote(address: string, other: Socket): Remote {
  return new Proxy({ address, other } as Remote, {
    get: (known, name) => Reflect.get(known, name) ?? (name === 'then' ? undefined : async (...args: unknown[]) => {
      const response = await fetch(`${address}/app/call/${String(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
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
  return { store, library: new Library(() => store.settings().folder, () => {}, undefined, undefined, store) };
}

export function list() { console.log(modelList(desk().library.models()) || 'There is no model on this PC yet.'); }
export function show(wanted?: string) { console.log(modelDetails(pickModel(desk().library.models(), wanted, 'show'))); }
export function key() { console.log(desk().store.settings().key); }

export async function status() {
  const running = await mustRun();
  const { status, downloads } = await running.overview();
  const { store, library } = desk();
  console.log(statusText(status, store.settings(), library.models(), downloads));
}

export async function load(wanted?: string) {
  const running = await mustRun();
  const model = pickModel(desk().library.models(), wanted, 'load');
  console.log(`Loading ${model.name}`);
  await running.load(model.id);
  const { status } = await running.overview();
  if (status.state !== 'running' || status.modelId !== model.id) throw new Error(status.error ?? 'Another model was chosen in the meantime.');
  console.log(`${model.name} is ready.`);
}

export async function unload() {
  const running = await mustRun();
  const { status: { modelId } } = await running.overview();
  await running.unload();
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
    const line = item.state === 'checking' ? 'Checking the file' : `${live ? percent : percent - (percent % 10)}% of ${gigabytes(item.total)} GB${live && item.speed ? `, ${(item.speed / 1e6).toFixed(1)} MB/s` : ''}`;
    if (item.state !== 'done' && line !== said) { if (live) process.stdout.write(`\r${line.padEnd(40)}`); else console.log(line); said = line; }
    if (item.state === 'done') {
      const name = library.models().find((m) => m.id === item.modelId)?.short ?? item.modelId;
      if (live) process.stdout.write(`\r${' '.repeat(40)}\r`);
      return console.log(`${item.name} is on this PC as ${name}.`);
    }
    await new Promise((done) => setTimeout(done, 300));
  }
}

/** Chats in the terminal, through the same API as other apps. 'open' starts a Lomodo when none runs. */
export async function run([wanted, ...words]: string[], open: () => Promise<{ load(id: string): Promise<void>; close(): void }>) {
  const { store, library } = desk();
  const model = pickModel(library.models(), wanted, 'run');
  if (!model.chats) throw new Error(`${model.name} cannot chat. ${model.embeds ? 'It makes embeddings.' : model.transcribes ? 'It writes down speech.' : 'It answers typed questions.'} Use it in the app or through the API.`);
  const { stdin, stdout } = process;
  const question = words.join(' ') || (stdin.isTTY ? '' : (await readText(stdin)).trim());
  if (!question && !stdin.isTTY) throw new Error('Type a question, for example: lomodo run ' + model.short + ' "Why did my bread come out flat?"');
  const running = await findRunning();
  const at = running ?? await open();
  if (!running || (await running.overview()).status.modelId !== model.id) {
    console.error(`Loading ${model.name}`);
    await at.load(model.id);
  }
  const settings = store.settings();
  const messages: { role: string; content: string }[] = [];
  let reply: AbortController | null = null;

  const ask = async (content: string) => {
    messages.push({ role: 'user', content });
    reply = new AbortController();
    const answer = new Answer(true, () => 0);
    const tell = () => {
      // Thinking is for people. A program that reads the output only wants the answer.
      if (stdout.isTTY && answer.thinking.length > thought) { stdout.write(`\x1b[90m${answer.thinking.slice(thought)}\x1b[0m`); thought = answer.thinking.length; }
      if (answer.text.length > said) { stdout.write(`${!said && thought ? '\n\n' : ''}${answer.text.slice(said)}`); said = answer.text.length; }
    };
    let thought = 0;
    let said = 0;
    try {
      const response = await fetch(`http://127.0.0.1:${settings.port}/v1/chat/completions`, {
        method: 'POST', signal: reply.signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.key}` }, body: JSON.stringify({ model: model.short, messages, stream: true }),
      });
      if (!response.ok) throw new Error(((await response.json()) as { error: { message: string } }).error.message);
      const decoder = new TextDecoder();
      for await (const chunk of response.body!) { answer.add(decoder.decode(chunk, { stream: true })); tell(); }
      if (answer.error) throw new Error(answer.error);
    } catch (error) {
      if (!reply.signal.aborted) throw error;
    } finally {
      reply = null;
    }
    stdout.write('\n');
    messages.push({ role: 'assistant', content: answer.text });
  };

  try {
    if (question) return await ask(question);
    console.log(`${model.name} is ready. Ctrl+C stops an answer, /bye ends the chat.`);
    const lines = createInterface({ input: stdin, output: stdout, prompt: '\n> ' });
    lines.on('SIGINT', () => { if (reply) reply.abort(); else lines.close(); });
    lines.prompt();
    for await (const line of lines) {
      if (/^\/(bye|exit|quit)$/.test(line.trim())) break;
      if (line.trim()) await ask(line.trim()).catch((error: Error) => { messages.pop(); console.error(error.message); });
      lines.prompt();
    }
    lines.close();
  } finally {
    if ('close' in at) at.close();
  }
}
