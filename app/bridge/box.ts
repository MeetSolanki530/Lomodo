import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { program as helperOf } from './api/decode.ts';
import { packs } from './packs.ts';

/**
 * The place where programs of skills run. Windows gives them its low level of trust (core/cli/src/boxed.rs): they can read, but change nothing
 * outside of this folder. Packages are installed here too, so Python and Node.js of the PC stay as they are.
 * They can use the internet, and read what the user can read. So a person agrees before one runs.
 */
export interface Job {
  /** The folder of the skill. The program gets a copy of it. */
  skill: string; path: string; args: string[];
  /** On standard input, and as input.txt. */
  input: string; given: { name: string; text: string }[];
  /** The main folder of an agent. Its files can be named in the arguments. */
  folder?: string;
  /** Keeps a file that the program made, and gives its place. */
  save(name: string, data: Buffer): string;
}
export type Kind = 'python' | 'node';

export const canRun = (path: string) => /\.(py|js|mjs|cjs|ps1)$/i.test(path) && !/(^|\/)__init__\.py$/i.test(path);
/** What can start by a double click stays in the box. */
const STARTS = /\.(exe|dll|com|scr|msi|bat|cmd|ps1|psm1|vbs|vbe|jse?|wsf|wsh|hta|lnk|reg|pif|cpl|jar|url|scf|chm)$/i;
const PRIVATE = /^(APP|ENGINE|HF|NODE|PYTHON|CONDA|NPM)_|^PYTHON(PATH|HOME)$|KEY|TOKEN|SECRET|PASSW|CREDENTIAL/i;
const RUN_TIME = 120_000;
const INSTALL_TIME = 600_000;
const MOST_OUTPUT = 400_000;
const MOST_FILES = 20;
const MOST_BYTES = 100 * 1024 ** 2;
/** Packages whose name is not the name in the code. */
const PACKAGES: Record<string, string> = { PIL: 'pillow', cv2: 'opencv-python', yaml: 'pyyaml', bs4: 'beautifulsoup4', sklearn: 'scikit-learn', docx: 'python-docx', pptx: 'python-pptx', fitz: 'pymupdf', dotenv: 'python-dotenv', dateutil: 'python-dateutil', Crypto: 'pycryptodome', skimage: 'scikit-image', serial: 'pyserial' };
export const NO_PYTHON = 'Python is missing on this PC. Lomodo can get it for the programs of skills (16 MB).';
const run = promisify(execFile);
const system = (name: string) => join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);
interface Ended { code: number; out: string; err: string }

export class Box {
  #ready?: Promise<void>;
  #python?: Promise<string>;

  /** 'find' gives the places of a program on this PC. */
  constructor(
    readonly folder: string, readonly helper: string = helperOf(),
    readonly find: (name: string) => Promise<string[]> = (name) => run(system('where.exe'), [name], { windowsHide: true }).then(({ stdout }) => stdout.split(/\r?\n/).filter(Boolean), () => []),
    /** Where the installer put the packed Python and npm. */
    readonly shelf: string = join(import.meta.dirname, 'packs'),
  ) {}

  async #download(url: string, signal: AbortSignal): Promise<Buffer> {
    const answer = await fetch(url, { signal }).catch((error: Error) => { throw signal.aborted ? error : new Error(`${new URL(url).host} could not be reached. Look at the internet connection.`); });
    if (!answer.ok) throw new Error(`${new URL(url).host} answered with status ${answer.status}.`);
    return Buffer.from(await answer.arrayBuffer());
  }

  /** Python or npm for the box. Gives the place of its program. */
  async #fetch(what: keyof typeof packs, signal: AbortSignal): Promise<string> {
    const { url, sha256, folder, file, name } = packs[what];
    const home = join(this.folder, folder);
    const program = join(home, ...file.split('/'));
    if (existsSync(program)) return program;
    const data = existsSync(join(this.shelf, name)) ? await readFile(join(this.shelf, name)) : await this.#download(url, signal);
    if (createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`The packed ${what} is damaged or was changed, so it is not used.`);
    const packed = join(this.folder, 'temp', `${randomUUID()}.pack`);
    try {
      await rm(home, { recursive: true, force: true });
      await mkdir(home, { recursive: true });
      await writeFile(packed, data);
      await run(system('tar.exe'), ['-xf', packed, '-C', home], { windowsHide: true, timeout: 120_000 });
    } finally { await rm(packed, { force: true }); }
    return program;
  }

  /** Marks the folder for the low level. All that is made in it later gets the mark too. */
  #open() {
    return (this.#ready ??= (async () => {
      if (!this.helper) throw new Error('The part of Lomodo that runs programs safely is missing. Install Lomodo again.');
      rmSync(join(this.folder, 'run'), { recursive: true, force: true });
      mkdirSync(this.folder, { recursive: true });
      await run(system('icacls.exe'), [this.folder, '/setintegritylevel', '(OI)(CI)low'], { windowsHide: true });
      for (const name of ['run', 'temp']) mkdirSync(join(this.folder, name), { recursive: true });
    })().catch((error) => { this.#ready = undefined; throw error; }));
  }

  /** Without the keys and settings of the app. */
  #env() {
    const temp = join(this.folder, 'temp');
    const kept = Object.entries(process.env).filter(([name]) => !PRIVATE.test(name));
    return { ...Object.fromEntries(kept), TEMP: temp, TMP: temp, PYTHONUTF8: '1', PYTHONNOUSERSITE: '1', PYTHONDONTWRITEBYTECODE: '1' };
  }

  /** Starts it with the low level, and ends it with all that it started when the time is over or the user stops. */
  #start(command: string[], folder: string, input: string, signal: AbortSignal, time: number): Promise<Ended> {
    this.#busy++;
    return new Promise<Ended>((done, fail) => {
      signal.throwIfAborted();
      const child = spawn(this.helper, ['--box', ...command], { cwd: folder, env: this.#env(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const said: [Buffer[], Buffer[]] = [[], []];
      const size = [0, 0];
      [child.stdout, child.stderr].forEach((from, i) => from.on('data', (part: Buffer) => { if (size[i]! < MOST_OUTPUT) said[i]!.push(part); size[i]! += part.length; }));
      let why = '';
      // The helper holds the others, so they end with it.
      const end = (reason: string) => { why ||= reason; child.kill(); };
      const timer = setTimeout(() => end(`It took longer than ${time / 60_000} minutes and was stopped.`), time);
      const stop = () => end('Stopped.');
      signal.addEventListener('abort', stop, { once: true });
      // One that does not read its input closes it.
      child.stdin.on('error', () => {});
      child.stdin.end(input);
      child.once('error', fail);
      child.once('close', (code) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
        if (why) return fail(new Error(why));
        const [out, err] = said.map((parts) => Buffer.concat(parts).toString('utf8').replace(/\r\n/g, '\n').trim()) as [string, string];
        done({ code: code ?? 1, out, err });
      });
    }).finally(() => { this.#busy--; });
  }

  /**
   * Python in the box, with packages of its own. It is made from the Python of this PC, which stays as it is, or from one that was fetched.
   * All of it starts with the low level. A program could have changed what lies in the box, and must not get out that way.
   */
  #pythonHere(signal: AbortSignal, get = false): Promise<string> {
    return (this.#python ??= (async () => {
      const home = join(this.folder, 'python');
      const own = join(home, 'Scripts', 'python.exe');
      const work = join(this.folder, 'temp');
      const works = (...command: string[]) => this.#start([...command, '-I', '-c', 'import sys, venv; print(sys.executable)'], work, '', signal, 30_000).then(({ code, out }) => (code ? '' : out), () => '');
      // The Python that it was made from may be gone since then.
      if (existsSync(own) && await works(own)) return own;
      const fetched = join(this.folder, packs.python.folder, ...packs.python.file.split('/'));
      // Windows has a python.exe that only opens its shop. It gives no answer here.
      for (const command of [...(await this.find('python')).map((f) => [f]), ...(await this.find('py')).map((f) => [f, '-3']), ...(existsSync(fetched) || existsSync(join(this.shelf, packs.python.name)) || get ? [[fetched]] : [])]) {
        if (command[0] === fetched) await this.#fetch('python', signal);
        const base = await works(...command);
        signal.throwIfAborted();
        if (!base) continue;
        await rm(home, { recursive: true, force: true });
        const made = await this.#start([base, '-m', 'venv', '--without-pip', home], work, '', signal, RUN_TIME);
        if (made.code) throw new Error(failure(made.err, made.code));
        return own;
      }
      throw new Error(NO_PYTHON);
    })().catch((error) => { this.#python = undefined; throw error; }));
  }

  /** What the program says. Throws with the reason when it did not work. */
  async run(job: Job, signal: AbortSignal): Promise<string> {
    if (!canRun(job.path)) throw new Error(`${job.path} cannot run here. Programs in Python, JavaScript and PowerShell can.`);
    await this.#open();
    const type = job.path.split('.').at(-1)!.toLowerCase();
    const python = type === 'py' ? await this.#pythonHere(signal) : '';
    const place = join(this.folder, 'run', randomUUID());
    const [skill, work] = [join(place, 'skill'), join(place, 'work')];
    try {
      await mkdir(work, { recursive: true });
      // A link could lead out of the skill.
      await cp(job.skill, skill, { recursive: true, filter: async (from) => !(await lstat(from)).isSymbolicLink() || from === job.skill });
      const before = new Map<string, Buffer>();
      for (const { name, text } of [...job.given, ...(job.input ? [{ name: 'input.txt', text: job.input }] : [])]) before.set(plainName(name), Buffer.from(text));
      for (const [name, data] of before) await writeFile(join(work, name), data);
      const args = await Promise.all(job.args.map((arg) => this.#placeOf(arg, skill, job.folder)));
      const file = join(skill, ...job.path.split('/'));
      const start = type === 'py' ? [python, file] : type === 'ps1' ? [system('WindowsPowerShell\\v1.0\\powershell.exe'), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file] : [process.execPath, file];
      // Small models give the text as an argument when the program wants it as input. One that reads its arguments does not look at this.
      const input = job.input || job.args.filter((arg, i) => !arg.startsWith('-') && args[i] === arg).join(' ');
      const ended = await this.#start([...start, ...args], work, input, signal, RUN_TIME);
      // Its whole address says nothing to a reader, and is gone a moment later.
      const short = (text: string) => text.replaceAll(place + sep, '').replaceAll(`${place}${sep}`.replaceAll('\\', '/'), '');
      const [out, err] = [short(ended.out), short(ended.err)];
      // A program that checks something often ends with 1 because it found something. Then its findings are the result.
      if (ended.code && (err || !out)) throw new Error([failure(err, ended.code), out && `Before that it said:\n${out}`].filter(Boolean).join('\n'));
      const made = await this.#made(work, before, job.save);
      return [out || (made ? '' : err), ended.code ? `(It ended with code ${ended.code}.)` : '', made].filter(Boolean).join('\n\n') || 'Done, without output.';
    } finally { await rm(place, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); }
  }

  /** A file of the skill, or of the main folder of the agent, gets its whole address. */
  async #placeOf(arg: string, skill: string, folder?: string): Promise<string> {
    if (!arg || isAbsolute(arg) || arg.startsWith('-')) return arg;
    for (const root of [skill, folder]) {
      if (!root) continue;
      const at = resolve(root, arg);
      const real = await realpath(at).catch(() => '');
      if (real.startsWith((await realpath(root)) + sep) && (await stat(at)).isFile()) return at;
    }
    return arg;
  }

  /** Files that are new or changed. They are saved, and short texts are told too. */
  async #made(work: string, before: Map<string, Buffer>, save: Job['save']): Promise<string> {
    const told: string[] = [];
    let bytes = 0;
    for (const entry of await readdir(work, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const at = join(entry.parentPath, entry.name);
      const path = at.slice(work.length + 1).replaceAll('\\', '/');
      const { size } = await stat(at);
      if (told.length >= MOST_FILES || (bytes += size) > MOST_BYTES) { told.push('It made more files, which were not kept.'); break; }
      const data = await readFile(at);
      if (before.get(path)?.equals(data)) continue;
      if (STARTS.test(entry.name)) { told.push(`It made ${path}. A file that can start by itself is not kept.`); continue; }
      const text = size < 20_000 && !data.includes(0) ? data.toString('utf8') : '';
      told.push(`It made ${path}, saved as ${save(entry.name, data)}${text ? `:\n${text}` : ''}`);
    }
    return told.join('\n\n');
  }

  /** Empties the folder for passing things: what npm and pip kept, and what programs left. */
  async #sweep() {
    if (this.#busy) return;
    const temp = join(this.folder, 'temp');
    await rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    mkdirSync(temp, { recursive: true });
  }

  #busy = 0;
  /** Takes out all packages. Python itself stays, and makes a new place for them when it is needed. */
  async clear() {
    if (this.#busy) throw new Error('A program of a skill is running. Try again when it is done.');
    this.#python = undefined;
    for (const name of ['python', 'node_modules', 'package.json', 'package-lock.json', 'temp']) await rm(join(this.folder, name), { recursive: true, force: true, maxRetries: 3 });
    mkdirSync(join(this.folder, 'temp'), { recursive: true });
  }

  /** Takes out one package. A skill that still needs it asks for it again. */
  async remove(kind: Kind, name: string) {
    if (this.#busy) throw new Error('A program of a skill is running. Try again when it is done.');
    if (!/^(@[\w.-]+\/)?\w[\w.-]*$/.test(name)) throw new Error('This is not the name of a package.');
    await this.#open();
    const signal = AbortSignal.timeout(RUN_TIME);
    const work = join(this.folder, 'temp');
    const command = kind === 'python' ? [await this.#pythonHere(signal), '-m', 'pip', 'uninstall', '-y', '--disable-pip-version-check', name] : [process.execPath, await this.#npm(signal), 'uninstall', '--prefix', this.folder, '--cache', join(work, 'npm'), '--no-audit', '--no-fund', '--ignore-scripts', name];
    const { code, out, err } = await this.#start(command, work, '', signal, RUN_TIME);
    await this.#sweep();
    if (code) throw new Error(`${name} could not be removed. ${(err || out).slice(-500)}`);
  }

  /** Node.js itself comes with Lomodo, but not its npm. */
  async #npm(signal: AbortSignal) { return (await this.find('npm.cmd')).map((f) => join(dirname(f), 'node_modules', 'npm', 'bin', 'npm-cli.js')).find(existsSync) ?? await this.#fetch('npm', signal); }

  /** Gets packages from pypi.org or npmjs.com. Their own programs run with the low level too. */
  async install(kind: Kind, names: string[], signal: AbortSignal): Promise<string> {
    if (kind !== 'python' && kind !== 'node') throw new Error('Packages are for python or node.');
    const good = kind === 'python' ? /^[a-z0-9][\w.-]*(\[[\w,-]+\])?((==|>=|<=|~=)[\w.]+)?$/i : /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.^~-]+)?$/i;
    if (!names.length || names.length > 20) throw new Error('Name between 1 and 20 packages.');
    for (const name of names) if (!good.test(name) || name.length > 120) throw new Error(`'${name.slice(0, 80)}' is not the name of a package.`);
    await this.#open();
    const work = join(this.folder, 'temp');
    let command: string[];
    if (kind === 'python') {
      const python = await this.#pythonHere(signal, true);
      // Python itself was all that was wanted.
      names = names.filter((name) => name.toLowerCase() !== 'python');
      if (!names.length) return 'Python is ready for the programs of skills.';
      const has = await this.#start([python, '-m', 'pip', '--version'], work, '', signal, RUN_TIME);
      if (has.code) { const made = await this.#start([python, '-m', 'ensurepip'], work, '', signal, RUN_TIME); if (made.code) throw new Error(failure(made.err, made.code)); }
      command = [python, '-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', '--no-cache-dir', '--progress-bar', 'off', '--retries', '1', '--timeout', '20', ...names];
    } else {
      command = [process.execPath, await this.#npm(signal), 'install', '--prefix', this.folder, '--cache', join(work, 'npm'), '--ignore-scripts', '--no-audit', '--no-fund', '--fetch-retries', '1', '--fetch-retry-mintimeout', '1000', '--fetch-retry-maxtimeout', '5000', ...names];
    }
    // Nothing of the download stays behind, neither here nor in the caches of the PC.
    const { code, out, err } = await this.#start(command, work, '', signal, INSTALL_TIME).finally(() => this.#sweep());
    if (code) throw new Error(notInstalled(kind, names, `${out}\n${err}`));
    return `Installed for the programs of skills: ${names.join(', ')}.`;
  }
}

const plainName = (name: string) => basename(name.replaceAll('\\', '/')).replace(/[<>:"|?*\u0000-\u001f]/g, ' ').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '$1-file').replace(/[. ]+$/, '').slice(0, 120) || 'file.txt';

/** Why a package could not be installed: first in plain words, then what the installer said. */
export function notInstalled(kind: Kind, names: string[], said: string): string {
  const site = kind === 'python' ? 'pypi.org' : 'npmjs.com';
  const [, absent] = /No matching distribution found for (\S+)|404 {1,2}'?((?:@[\w.-]+\/)?[\w.-]+)@/.exec(said) ?? [];
  const name = absent ?? names.join(', ');
  const reason = /No space left|ENOSPC|not enough space/i.test(said) ? 'The disk is full.'
    // Without internet, pip also says that it found nothing. So this is looked at first.
    : /getaddrinfo|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ProxyError|ConnectionError|NewConnectionError|Failed to establish|Max retries|Connection (?:broken|refused|reset)/i.test(said) ? `${site} could not be reached. Look at the internet connection.`
      : /No matching distribution|E404|404 Not Found/i.test(said) ? `There is no package ${name} for this ${kind === 'python' ? 'version of Python' : 'version of Node.js'} on ${site}. Its name may be wrong.`
        : /Microsoft Visual C\+\+|Failed building wheel|failed-wheel-build|metadata-generation-failed|gyp ERR/i.test(said) ? `${name} is not offered ready-made for this PC, and would have to be built with developer tools.` : '';
  const lines = said.split('\n').filter((l) => l.trim() && !/^\s*(\[notice\]|npm notice|WARNING: Retrying|Collecting|Downloading)/.test(l));
  return `${names.join(', ')} could not be installed. ${reason}`.trim() + `\n${lines.slice(-8).join('\n').slice(-1000)}`;
}

/** Why it failed. A missing package is named so that it can be installed. */
export function failure(err: string, code: number): string {
  const python = /ModuleNotFoundError: No module named '([\w.]+)'/.exec(err)?.[1]?.split('.')[0];
  const node = /Cannot find (?:module|package) '((?:@[\w.-]+\/)?[\w-][\w.-]*)/.exec(err)?.[1];
  const missing = python ? `The Python package ${PACKAGES[python] ?? python} is missing.` : node ? `The Node package ${node} is missing.` : '';
  // PowerShell writes its errors as XML when nobody watches the console.
  const plain = err.replace(/#< CLIXML[\s\S]*?<\/Objs>/g, (xml) => [...xml.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]!.replaceAll('_x000D__x000A_', '\n').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')).join('')).trim();
  return [missing || `The program ended with code ${code}.`, plain.slice(-2500)].filter(Boolean).join('\n');
}
