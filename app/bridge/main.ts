import { execFile } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import type { EngineSetup, Settings } from '../src/lib/backend/types.ts';
import type { Menu } from './tray.ts';
import { brandOf } from '../src/lib/accent.ts';
import { version } from '../src/lib/releases.ts';
import { capOn } from '../src/lib/season/days.ts';
import * as actions from './actions.ts';
import { pickModel, served, usage, usageText, waiting } from './command.ts';
import { type Listeners, type Service, createService, folders, homeFolder } from './service.ts';
import { program } from './api/decode.ts';
import { Setup } from './engine/setup.ts';
import { NOTICE, atDoor, cookieFor, newPageKey, withKey } from './door.ts';
import { red } from './ink.ts';
import { takeSeat } from './single.ts';

// The service of the installed app. The window starts it and reads the address from its output.
// In a terminal, "lomodo" starts it with a command (core/cli).
const here = import.meta.dirname;
process.env.APP_RUNTIME ??= existsSync(join(here, 'runtime')) ? join(here, 'runtime') : '';

process.env.APP_ENGINES ??= join(here, 'engine');

/** Always the same when free, because Windows remembers the microphone permission for each address. */
const PORT = 41_734;
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
};
const rules = "default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

/** One line for the installer: 100 to 200 for the progress and a text, "done", or "fail" and the reason. */
export function progressLine(setup: EngineSetup | undefined): string {
  if (!setup) return 'done';
  if (setup.state === 'failed') return `fail ${setup.error}`;
  const mb = (bytes: number) => Math.round(bytes / 1_000_000);
  const percent = 100 + Math.floor((100 * setup.done) / setup.total);
  return setup.state === 'unpacking' ? `${percent} Installing the engine for this PC`
    : `${percent} Downloading the engine: ${mb(setup.done)} of ${mb(setup.total)} MB`;
}

/** The installer may be reading the file at this moment, and Windows then refuses to write. */
function writeLine(file: string, line: string) {
  for (let left = 50; left; left--) {
    try { return writeFileSync(file, `${line}\r\n`); } catch { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }
  }
}

/** With a key, only who knows it gets anything. */
export function servePage(page: string, service: Pick<Service, 'handle' | 'upgrade'>, key = ''): Server {
  const root = resolve(page) + sep;
  const server = createServer((request, response) => {
    // Such as '//', which is no address and would end the service.
    if (!URL.canParse(request.url ?? '/', 'http://app')) return void response.writeHead(400).end();
    const { pathname } = new URL(request.url ?? '/', 'http://app');
    const door = atDoor(request, key);
    // The key does not stay in the address.
    if (door === 'enter') return void response.writeHead(303, { Location: pathname, 'Set-Cookie': cookieFor(key), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end();
    if (door === 'out') return void response.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }).end(NOTICE);
    if (pathname.startsWith('/app/')) {
      request.url = request.url!.slice('/app'.length);
      return void service.handle(request, response);
    }
    const wanted = resolve(root, `.${pathname}`);
    const isFile = wanted.startsWith(root) && existsSync(wanted) && statSync(wanted).isFile();
    // Each screen has its own address, and all of them are the same page.
    if (!isFile && extname(pathname)) return void response.writeHead(404).end();
    const file = isFile ? wanted : join(root, 'index.html');
    response.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': rules, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    }).end(readFileSync(file));
  });
  return server.on('upgrade', (request, socket, head) => {
    if (!URL.canParse(request.url ?? '/', 'http://app') || atDoor(request, key) !== 'in') return void socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    request.url = request.url!.replace(/^\/app(?=\/)/, '');
    service.upgrade(request, socket, head);
  });
}

async function listen(server: Server, port: number) {
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => { server.off('error', fail); done(); });
  });
}

/** The service and its page, on the usual port or any free one. */
async function open(listeners: Listeners) {
  const service = createService(listeners);
  const key = newPageKey();
  const server = servePage(join(here, 'page'), service, key);
  await listen(server, Number(process.env.APP_PORT ?? PORT)).catch(() => listen(server, 0));
  return { service, address: withKey(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, key) };
}

async function prepared(service: Service) {
  await service.ready;
  const failed = service.status().setup?.error;
  if (failed) throw new Error(`The engine isn’t installed. ${failed}`);
}

/** For "lomodo run" while no Lomodo runs: one that ends with the chat. */
async function openForChat() {
  const seat = await takeSeat(homeFolder());
  if (!seat.first) throw new Error('Lomodo has just started. Try again.');
  const { service, address } = await open({});
  seat.tell(address);
  for (const signal of ['SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.once(signal, () => process.exit(0));
  await prepared(service);
  return { load: service.load, close: service.close, status: service.status, ask: actions.pageFetch(address) };
}

/** "lomodo serve": the API without the window, until Ctrl+C. */
async function serve(wanted?: string) {
  const seat = await takeSeat(homeFolder());
  if (!seat.first) throw new Error('Lomodo is already running. Use its API, or quit it first.');
  let running = '';
  const { service, address } = await open({
    onStatus({ state, error, modelId }) {
      if (running && state === 'failed') console.error(`${error}\nStart again with: lomodo serve`);
      if (running && state === 'running' && modelId !== running) console.log(`Now running: ${modelId}`);
      if (running && state !== 'loading') running = modelId ?? '-';
    },
  });
  seat.tell(address);
  const stop = () => { service.close(); process.exit(0); };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.once(signal, stop);
  const models = service.models();
  // With several models and none named, the requests choose.
  const model = !wanted && models.length > 1 && service.settings().autoLoad ? null : pickModel(models, wanted);
  await prepared(service);
  if (!model) {
    running = '-';
    return console.log(waiting(service.settings()));
  }
  console.log(`Loading ${model.name}`);
  await service.load(model.id);
  running = model.id;
  console.log(served(model, service.settings()));
}

/** Commands typed by a person. False when there is none. */
async function command([name, ...rest]: string[]): Promise<boolean> {
  const wanted = rest.join(' ') || undefined;
  switch (name) {
    case 'serve': await serve(wanted); return true;
    case 'run': await actions.run(rest, openForChat); break;
    case 'talk': case 'call': await actions.talk(wanted, openForChat); break;
    case 'status': case 'ps': await actions.status(); break;
    case 'load': await actions.load(wanted); break;
    case 'unload': case 'stop': await actions.unload(); break;
    case 'list': case 'ls': actions.list(); break;
    case 'agents': actions.agents(); break;
    case 'skills': actions.skills(); break;
    case 'characters': actions.characters(); break;
    case 'show': actions.show(wanted); break;
    case 'pull': await actions.pull(wanted); break;
    case 'rm': await actions.remove(wanted); break;
    case 'colour': case 'color': await actions.colour(wanted); break;
    case 'key': actions.key(); break;
    case 'version': case '--version': case '-v': console.log(version); break;
    case 'help': case '--help': case '-h': actions.desk(); console.log(usageText()); break;
    default: return false;
  }
  process.exit(0);
}

/** The installer leaves one word, which counts once. */
export function chosenAtInstall(folder: string): boolean | null {
  const file = join(folder, 'startup');
  if (!existsSync(file)) return null;
  try { return readFileSync(file, 'utf8').trim() === 'on'; } finally { rmSync(file, { force: true }); }
}

async function main() {
  const [mode, file] = process.argv.slice(2);
  if (mode === '--setup' && file) {
    let last: EngineSetup | undefined;
    const tell = (setup: EngineSetup | undefined) => { last = setup; writeLine(file, progressLine(setup)); };
    await new Setup(folders().engine, tell).start();
    process.exit(last ? 1 : 0);
  }
  // The installer asks this first, and then unpacks only that engine.
  if (mode === '--which') {
    process.stdout.write((await new Setup(folders().engine, () => {}).missing()) || 'none');
    process.exit(0);
  }
  if (mode) {
    const done = await command(process.argv.slice(2)).catch((error) => { console.error(red(error instanceof Error ? error.message : String(error))); process.exit(1); });
    if (!done) { console.error(`Unknown command: ${mode}\n\n${usage}`); process.exit(1); }
    return;
  }
  // The window holds the other end of the input, so this also ends when the window crashes.
  const untilClosed = (stop: () => void) => process.stdin.on('end', stop).on('error', stop).resume();
  const seat = await takeSeat(homeFolder());
  if (!seat.first) {
    // "lomodo serve" is running. The window shows that one, and closing the window leaves it running.
    seat.other.once('close', () => process.exit(1));
    untilClosed(() => process.exit(0));
    console.log(`ready ${seat.address}`);
    return;
  }
  let painted = '';
  let begins: boolean | null = null;
  let running: Service | undefined;
  const tray = ({ tray, accent, iconAccent, dictation, startup, season }: Settings) => {
    const colour = brandOf(iconAccent || accent);
    const cap = capOn(season);
    const look = `${colour}${cap ? ' cap' : ''}`;
    if (look !== painted) {
      console.log(`colour ${look}`);
      // The shortcuts too, which Windows shows while the app is closed. Without the helper they stay as they are.
      const helper = program();
      if (helper) execFile(helper, ['--icon', look], { windowsHide: true, timeout: 20_000 }, () => {});
    }
    painted = look;
    if (startup !== begins) console.log(`startup ${startup ? 'on' : 'off'}`);
    begins = startup;
    // The keys only work while the app runs.
    console.log(`tray ${tray || dictation || running?.waits() ? 'on' : 'off'}`);
  };
  // The window reads these lines (core/src/service.rs). The first one must be the address.
  let told = false;
  // The app may stay open over the first or the last day of a season.
  setInterval(() => tray(service.settings()), 30 * 60_000).unref();
  let drawn: Menu | undefined;
  const { service, address } = await open({ window: true, onSettings: tray, onTasks: () => { if (told) tray(service.settings()); }, onNotice: (notice) => console.log(`notice ${JSON.stringify(notice)}`), onCall: (what) => console.log(`call ${what}`), onInstall: (file) => console.log(`install ${file}`), onFolder: () => console.log('folder'), onPrint: (job) => console.log(`print ${JSON.stringify(job)}`), onMenu: (menu) => { drawn = menu; if (told) console.log(`menu ${JSON.stringify(menu)}`); } });
  running = service;
  // What was ticked in the installer.
  const choice = chosenAtInstall(here);
  if (choice !== null && choice !== service.settings().startup) service.saveStartup(choice);
  seat.tell(address);
  untilClosed(() => { service.close(); process.exit(0); });
  // The window writes back what was clicked in the menu next to the clock (core/src/tray.rs), and which folder was chosen (core/src/folder.rs).
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.startsWith('tray ')) void service.tray(line.slice(5));
    if (line.startsWith('folder ')) service.chosen(line.slice(7));
    if (line.startsWith('printed ')) service.printed(line.slice(8));
  });
  // The reason of a crash is in the log too, and not only in service.log.
  process.on('uncaughtExceptionMonitor', (error) => { service.log.add('app', `Crash: ${error.stack ?? error}`, 'error'); service.log.flush(); });
  console.log(`ready ${address}`);
  told = true;
  if (drawn) console.log(`menu ${JSON.stringify(drawn)}`);
  tray(service.settings());
}

if (process.argv[1] === import.meta.filename) await main();
