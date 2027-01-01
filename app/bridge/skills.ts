import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { NewSkill, Skill, SkillDraft, SkillFile, SkillUpload } from '../src/lib/backend/types.ts';
import { tokensIn } from '../src/lib/format.ts';
import { RUN } from '../src/lib/tools.ts';
import { canRun } from './box.ts';
import { type Entry, readZip, writeZip } from '../src/lib/zip.ts';

/**
 * Skills in the open format of agentskills.io: a folder with a SKILL.md, which has a name and a description on top, and instructions below.
 * Nothing in a skill is run here. Its text goes to a model, and its programs run in the box (box.ts) after the person agreed.
 */
export interface SkillState { on: boolean; auto: boolean; version: number }
export interface SkillMemory {
  skillStates(): Record<string, SkillState>;
  setSkill(name: string, state: SkillState): void;
  dropSkill(name: string): void;
}

export const LIMITS = { files: 500, bytes: 30 * 1024 ** 2 };
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROGRAM = /\.(py|js|mjs|cjs|ts|sh|bash|ps1|psm1|bat|cmd|exe|dll|com|scr|msi|vbs|jse?|wsf|rb|pl|php|lua|jar|lnk|reg)$/i;
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.DS_Store', '__MACOSX']);
/** Names that Windows keeps for devices, and letters that no file name can have. */
const NO_FILE = /[<>:"|?*\u0000-\u001f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)|[. ]$/i;
/** What only holds data, wherever it lies. Any other file in scripts/ counts as a program, also one without an ending. */
const DATA = /\.(md|txt|json|ya?ml|xml|xsd|csv|tsv|html?|css|svg|png|jpe?g|gif|webp|pdf|ttf|otf|woff2?|toml|ini|lock)$/i;
const isProgram = (path: string) => PROGRAM.test(path) || (path.startsWith('scripts/') && !DATA.test(path));
const wrong = (message: string): never => { throw new Error(message); };

export function checkName(name: string) {
  if (!NAME.test(name) || name.length > 64) wrong('The name needs small letters and digits, with dashes between the words, such as short-mail.');
}

/** The lines between --- at the top, and the text below. Reads what people write, not all of YAML. */
export function readHead(text: string): { head: Record<string, string>; rest: string[]; body: string } | null {
  const [, top, body = ''] = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/.exec(text) ?? [];
  if (top === undefined) return null;
  const head: Record<string, string> = {};
  /** What the app does not know stays as it was written. */
  const rest: string[] = [];
  const lines = top.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const [, name, first = ''] = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/.exec(lines[i]!) ?? [];
    if (!name) { rest.push(lines[i]!); continue; }
    const more: string[] = [];
    while (i + 1 < lines.length && (/^[ \t]+\S/.test(lines[i + 1]!) || (!lines[i + 1]!.trim() && /^[|>]/.test(first)))) more.push(lines[++i]!);
    const start = first.trim();
    let value = start;
    if (/^[|>][+-]?\d?$/.test(start)) value = more.map((l) => l.trim()).join(start[0] === '|' ? '\n' : ' ').trim();
    else if (more.length && (start || name === 'description')) value = [start, ...more.map((l) => l.trim())].join(' ').trim();
    if (/^".*"$/s.test(value)) { try { value = JSON.parse(value); } catch { value = value.slice(1, -1); } } else if (/^'.*'$/s.test(value)) value = value.slice(1, -1).replaceAll("''", "'");
    else value = value.replace(/\s+#.*$/, '');
    head[name.toLowerCase()] = value;
    if (!['name', 'description'].includes(name.toLowerCase())) rest.push(`${name}:${first ? ` ${first}` : ''}`, ...more);
  }
  return { head, rest, body: body.trim() };
}

/** Puts a SKILL.md together. Lines that somebody else wrote on top stay. */
export const writeHead = ({ name, description, text }: NewSkill, rest: string[] = []) => `---\nname: ${name}\ndescription: ${JSON.stringify(description.trim())}\n${rest.filter((l) => l.trim()).map((l) => `${l}\n`).join('')}---\n\n${text.trim()}\n`;

function facts(text: string, folder: string): Pick<Skill, 'name' | 'description' | 'licence' | 'needs' | 'text' | 'tokens' | 'problem'> {
  const found = readHead(text);
  const { head = {}, body = text.trim() } = found ?? {};
  const name = head.name?.trim() || folder;
  const problem = !found ? 'noHead' : !head.description?.trim() ? 'noDescription' : !NAME.test(name) || name.length > 64 ? 'badName' : undefined;
  return { name, description: (head.description ?? '').trim().slice(0, 1024).trim(), licence: (head.license ?? '').slice(0, 200), needs: (head.compatibility ?? '').slice(0, 500), text: body, tokens: tokensIn(body), ...(problem ? { problem } : {}) };
}

/** Files of a folder, without links. */
function filesOf(folder: string): SkillFile[] {
  const found: SkillFile[] = [];
  const look = (at: string, depth: number) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (SKIP.has(entry.name) || found.length >= LIMITS.files) continue;
      const file = join(at, entry.name);
      if (entry.isDirectory() && depth < 6) look(file, depth + 1);
      if (!entry.isFile()) continue;
      const path = relative(folder, file).split(sep).join('/');
      if (path !== 'SKILL.md') found.push({ path, bytes: statSync(file).size, program: isProgram(path), ...(isProgram(path) && canRun(path) ? { runs: true } : {}) });
    }
  };
  look(folder, 0);
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

export class Skills {
  readonly #drafts = new Map<string, { files: Entry[]; name: string; at: number }>();
  /** 'shared' is the folder that other programs use too. It is read, and never changed. */
  constructor(readonly own: string, readonly shared: string, readonly memory: SkillMemory, readonly onchange: () => void = () => {}) {}

  #folder({ name, from }: Pick<Skill, 'name' | 'from'>) {
    const home = from === 'own' ? this.own : this.shared;
    return readdirSync(home, { withFileTypes: true }).filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => join(home, e.name)).find((at) => { try { return facts(readFileSync(join(at, 'SKILL.md'), 'utf8'), at.split(sep).at(-1)!).name === name; } catch { return false; } }) ?? wrong(`There is no skill '${name}'.`);
  }

  /** Read from the disk each time, because these are few small files that a person may change. */
  all(): Skill[] {
    const states = this.memory.skillStates();
    const found = new Map<string, Skill>();
    for (const from of ['own', 'shared'] as const) {
      const home = from === 'own' ? this.own : this.shared;
      if (!existsSync(home)) continue;
      for (const entry of readdirSync(home, { withFileTypes: true })) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        try {
          const at = join(home, entry.name);
          const file = join(at, 'SKILL.md');
          if (statSync(file).size > 1024 ** 2) continue;
          const known = facts(readFileSync(file, 'utf8'), entry.name);
          if (found.has(known.name)) continue;
          // What other programs brought is off until somebody has looked at it.
          const { on, auto, version } = states[known.name] ?? { on: from === 'own', auto: from === 'own', version: 1 };
          found.set(known.name, { ...known, from, on: on && !known.problem, auto, version, changed: Math.floor(statSync(file).mtimeMs), files: filesOf(at) });
        } catch { /* No skill, or a file that cannot be read now. */ }
      }
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** One that is switched on. */
  use(name: string): Skill {
    const skill = this.all().find((s) => s.name === name) ?? wrong(`There is no skill '${name}' on this PC.`);
    if (!skill.on) wrong(`The skill '${name}' is switched off. Switch it on in Lomodo, on the Skills page.`);
    return skill;
  }

  /** The place of a file in a skill, which must be inside of it. */
  #inside(folder: string, path: string): string {
    const root = realpathSync(folder);
    let at: string;
    try { at = realpathSync(join(root, clean(path))); } catch { return wrong(`There is no '${path}' in this skill.`); }
    if (!at.startsWith(root + sep)) wrong(`'${path}' is outside the skill.`);
    return at;
  }
  /** A text file of a skill, for a model. */
  read(name: string, path: string): string {
    const data = readFileSync(this.#inside(this.#folder(this.use(name)), path));
    if (data.length > 1024 ** 2) wrong(`'${path}' is too long.`);
    if (data.subarray(0, 4096).includes(0)) wrong(`'${path}' is not a text file.`);
    return data.toString('utf8');
  }
  folderOf(name: string) { return this.#folder(this.use(name)); }

  /** What a model reads of the skills with these names. 'room' for their files is in tokens. */
  brief(names: string[], room: number, runs: boolean | 'done' = false): string {
    return briefOf([...new Set(names)].map((name) => { const skill = this.use(name); return { ...skill, read: (path: string) => this.read(name, path) }; }), room, runs);
  }

  #free(without: string[]) { return this.all().filter((s) => s.on && !s.problem && !without.includes(s.name)); }
  /** So that a model knows of all skills that are on, also of those that it does not open by itself. */
  shelf(without: string[]): string {
    const free = this.#free(without).map((s) => s.name);
    return free.length ? `The user has ${without.length ? 'more ' : ''}skills, which are instructions for some kinds of work: ${free.slice(0, 40).join(', ')}. One is used when the user names it. Mention them only when the user asks about skills.` : '';
  }
  /** Those that a model may open, as a tool for it: some by itself, and with 'all' the others too, when the person asks for them. Null when there are none. */
  chooser(without: string[], all = false): Record<string, unknown> | null {
    const free = this.#free(without).filter((s) => all || s.auto);
    return free.length ? chooserOf(free) : null;
  }

  /** Makes a new one, or changes one of the own. */
  save(before: string | null, next: NewSkill) {
    checkName(next.name);
    if (!next.description.trim()) wrong('Say what the skill does and when to use it.');
    if (next.description.length > 1024) wrong('This description is too long. 1024 characters are possible.');
    if (!next.text.trim()) wrong('Write the instructions.');
    const all = this.all();
    const old = before === null ? null : all.find((s) => s.name === before && s.from === 'own') ?? wrong('Only skills of your own can be changed.');
    if (next.name !== before && all.some((s) => s.name === next.name)) wrong(`There is already a skill called ${next.name}.`);
    let folder = old ? this.#folder(old) : join(this.own, next.name);
    if (old && next.name !== before) { const to = join(this.own, next.name); if (existsSync(to)) wrong(`There is already a folder ${next.name}.`); renameSync(folder, to); folder = to; }
    const rest = old ? readHead(readFileSync(join(folder, 'SKILL.md'), 'utf8'))?.rest : [];
    this.#write(folder, [{ path: 'SKILL.md', data: Buffer.from(writeHead(next, rest)) }]);
    this.memory.setSkill(next.name, { on: old?.on ?? true, auto: old?.auto ?? true, version: (old?.version ?? 0) + 1 });
    if (before && before !== next.name) this.memory.dropSkill(before);
    this.onchange();
  }

  /** Switches it on or off, or lets a model choose it. */
  set(name: string, change: { on?: boolean; auto?: boolean }) {
    const skill = this.all().find((s) => s.name === name) ?? wrong(`There is no skill '${name}'.`);
    if (change.on && skill.problem) wrong('This skill has no description, or a name that is not possible.');
    this.memory.setSkill(name, { on: change.on ?? skill.on, auto: change.auto ?? skill.auto, version: skill.version });
    this.onchange();
  }

  remove(name: string) {
    const skill = this.all().find((s) => s.name === name) ?? wrong(`There is no skill '${name}'.`);
    if (skill.from !== 'own') wrong('This skill belongs to a folder that other programs use too. Switch it off instead.');
    rmSync(this.#folder(skill), { recursive: true, force: true });
    this.memory.dropSkill(name);
    this.onchange();
  }

  addFile(name: string, path: string, data: Buffer) {
    const skill = this.all().find((s) => s.name === name && s.from === 'own') ?? wrong('Only skills of your own can be changed.');
    if (skill.files.reduce((n, f) => n + f.bytes, data.length) > LIMITS.bytes) wrong('A skill can have 30 MB.');
    if (clean(path).toLowerCase() === 'skill.md') wrong('SKILL.md holds the instructions, which you change on the page.');
    this.#write(this.#folder(skill), [{ path, data }]);
    this.onchange();
  }
  removeFile(name: string, path: string) {
    const skill = this.all().find((s) => s.name === name && s.from === 'own') ?? wrong('Only skills of your own can be changed.');
    if (!skill.files.some((f) => f.path === path)) wrong(`There is no '${path}' in this skill.`);
    rmSync(this.#inside(this.#folder(skill), path));
    this.onchange();
  }

  #write(folder: string, files: { path: string; data: Uint8Array }[]) {
    for (const { path, data } of files) {
      const at = join(folder, clean(path));
      // A folder in it can be a link to another place.
      let known = dirname(at);
      while (!existsSync(known)) known = dirname(known);
      if (existsSync(folder)) { const root = realpathSync(folder); const real = realpathSync(known); if (real !== root && !real.startsWith(root + sep)) wrong(`'${path}' is outside the skill.`); }
      mkdirSync(dirname(at), { recursive: true });
      // First beside it, so that a full disk never leaves half a file.
      writeFileSync(`${at}.new`, data);
      renameSync(`${at}.new`, at);
    }
  }

  /** Looks into a file or folder from outside. Nothing is kept until 'add'. */
  async look(uploads: SkillUpload[]): Promise<SkillDraft> {
    const files = await entriesOf(uploads.map(({ path, data }) => ({ path, data: new Uint8Array(Buffer.from(data, 'base64')) })));
    const main = files.find((f) => f.path === 'SKILL.md')!;
    const folder = main.from.split('/').at(-1) || (uploads.length === 1 ? uploads[0]!.path.replace(/^.*\//, '').replace(/\.(zip|skill|md)$/i, '') : '');
    const known = facts(new TextDecoder().decode(main.data), folder.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    if (known.problem === 'badName') wrong(`'${known.name}' is not possible as a name. Small letters, digits and dashes are.`);
    if (known.problem === 'noHead') wrong('This SKILL.md has no name and description between --- lines at its top.');
    if (known.problem) wrong('This SKILL.md has no description. A skill needs one, so that people and models know when to use it.');
    for (const [id, { at }] of this.#drafts) if (Date.now() - at > 3_600_000) this.#drafts.delete(id);
    const id = randomUUID();
    this.#drafts.set(id, { files: files.map(({ path, data }) => ({ path, data })), name: known.name, at: Date.now() });
    const same = this.all().find((s) => s.name === known.name);
    return { ...known, id, replaces: same?.from === 'own', files: files.filter((f) => f !== main).map(({ path, data }) => ({ path, bytes: data.length, program: isProgram(path) })) };
  }

  /** Keeps what was looked at. One with the same name is replaced. */
  add(id: string, on: boolean): string {
    const draft = this.#drafts.get(id) ?? wrong('This took too long. Choose the file again.');
    const old = this.all().find((s) => s.name === draft.name);
    const folder = old?.from === 'own' ? this.#folder(old) : join(this.own, draft.name);
    const fresh = join(this.own, `.new-${id}`);
    try {
      this.#write(fresh, draft.files);
      rmSync(folder, { recursive: true, force: true });
      renameSync(fresh, folder);
    } finally { rmSync(fresh, { recursive: true, force: true }); }
    this.#drafts.delete(id);
    this.memory.setSkill(draft.name, { on, auto: old?.auto ?? true, version: (old?.version ?? 0) + 1 });
    this.onchange();
    return draft.name;
  }

  /** The whole skill as a ZIP file. */
  pack(name: string): Uint8Array<ArrayBuffer> {
    const skill = this.all().find((s) => s.name === name) ?? wrong(`There is no skill '${name}'.`);
    const folder = this.#folder(skill);
    return writeZip(['SKILL.md', ...skill.files.map((f) => f.path)].map((path) => ({ path: `${name}/${path}`, data: readFileSync(join(folder, path)) })));
  }
}

/** A skill whose files can be read. */
export type Source = Pick<Skill, 'name' | 'text' | 'tokens' | 'files'> & { read(path: string): string };
/** The instructions, and the files they name while there is room for them. */
export function briefOf(skills: Source[], room: number, runs: boolean | 'done' = false): string {
  let left = room;
  const parts = skills.map(({ name, text, files, read }) => {
    const texts = files.filter((f) => !f.program && f.bytes < 200_000 && text.includes(f.path)).flatMap((f) => {
      let inside: string;
      try { inside = read(f.path).trim(); } catch { return []; }
      const size = tokensIn(inside);
      if (size > left) return [`(The file ${f.path} is too long to be shown here.)`];
      left -= size;
      return [`<file path="${f.path}">\n${inside}\n</file>`];
    });
    const programs = !files.some((f) => f.program) ? '' : runs && files.some((f) => f.runs) ? (runs === 'done' ? '(The program of this skill has run already. Its result stands in the last message. Only do what comes after that.)' : howToRun(name, files)) : '(You cannot run the programs of this skill here. Do the work yourself, and say so when that is not possible.)';
    return `<skill name="${name}">\n${[text, ...texts, programs].filter(Boolean).join('\n\n')}\n</skill>`;
  });
  return parts.length ? `${parts.length > 1 ? 'The user chose these skills. Follow the one that fits the request' : 'The user chose this skill. Follow its instructions'}, and do not mention it.\n\n${parts.join('\n\n')}` : '';
}

/** For the model, below the text of a skill. */
export const howToRun = (name: string, files: SkillFile[]) => `(You can run these programs of this skill with the tool ${RUN}: ${files.filter((f) => f.runs).slice(0, 20).map((f) => `${name}/${f.path}`).join(', ')}. Where the instructions say to run one, call the tool, and use what it really says.)`;

/** A skill in a ZIP file that is used once and not kept. */
export async function sourceOf(name: string, data: Uint8Array<ArrayBuffer>): Promise<Source> {
  const files = await entriesOf([{ path: 'skill.zip', data }]);
  const { text, tokens } = facts(textOf(files.find((f) => f.path === 'SKILL.md')!.data), name);
  return { name, text, tokens, files: files.filter((f) => f.path !== 'SKILL.md').map(({ path, data: d }) => ({ path, bytes: d.length, program: isProgram(path) })), read: (path) => textOf(files.find((f) => f.path === path)!.data) };
}
const textOf = (data: Uint8Array) => { if (data.subarray(0, 4096).includes(0)) throw new Error('This isn’t a text file.'); return new TextDecoder().decode(data); };

/**
 * Skills name their programs by a short path, such as scripts/check.py. Here it gets its whole address, so that it runs from any folder,
 * and so that a person sees what will run before agreeing. Windows blocks .ps1 files at first, so those get the switch for this one run.
 */
/** How a program is started. Models copy this, so it must fit the program that is really there. */
export function startOf(path: string): string {
  const by = { py: 'python', js: 'node', mjs: 'node', cjs: 'node', ps1: 'powershell -File', sh: 'bash' }[path.split('.').at(-1)!.toLowerCase()];
  return by ? `${by} ${path}` : `./${path}`;
}
export function withPlaces(command: string, folder: string, files: Pick<SkillFile, 'path'>[]): string {
  let next = command;
  for (const { path } of files) {
    // A file such as "run" is only meant when ./ stands before it.
    const pattern = path.split('/').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]');
    next = next.replace(new RegExp(`(^|[\\s"'&;|(=])(?:\\.[\\\\/])${/[/.]/.test(path) ? '?' : ''}${pattern}(?=$|[\\s"';|)])`, 'gi'), (_, before: string) => {
      const place = join(folder, path);
      return before === '"' || before === "'" ? `${before}${place}` : `${before}"${place}"`;
    });
  }
  if (next === command) return command;
  const bare = next.trim().replace(/^&\s*/, '');
  if (/^["'][^"']+\.ps1["']/i.test(bare)) return `powershell -NoProfile -ExecutionPolicy Bypass -File ${bare}`;
  if (/^["']/.test(bare)) return `& ${bare}`;
  return /-ExecutionPolicy|-ep\b/i.test(next) ? next : next.replace(/\b(powershell(?:\.exe)?|pwsh(?:\.exe)?)(?=\s)/i, '$1 -ExecutionPolicy Bypass');
}

const lineOf = ({ name, description }: Pick<Skill, 'name' | 'description'>, most: number) => `- ${name}: ${description.replace(/\s+/g, ' ').slice(0, most)}`;
export const chooserOf = (skills: (Pick<Skill, 'name' | 'description'> & { auto?: boolean })[]): Record<string, unknown> => ({
  type: 'function',
  function: {
    name: 'use_skill', description: `Opens instructions that were written for one kind of work. ${[skills.filter((s) => s.auto !== false).map((s) => lineOf(s, 300)), skills.filter((s) => s.auto === false).map((s) => lineOf(s, 120))].map((lines, i) => (!lines.length ? '' : `${i ? 'Open one of these only when the user asks for it by its name, and never by yourself' : 'Call it first when the request fits one of these, and then follow them'}:\n${lines.join('\n')}`)).filter(Boolean).join('\n')}`,
    parameters: { type: 'object', properties: { name: { type: 'string', enum: skills.map((s) => s.name) } }, required: ['name'] },
  },
});

/** A path inside a skill, or an error when it would lead out of it. */
function clean(path: string): string {
  const parts = path.replaceAll('\\', '/').split('/').filter((p) => p && p !== '.');
  if (!parts.length || /^([a-z]:|\/)/i.test(path) || path.startsWith('\\') || parts.some((p) => p === '..' || NO_FILE.test(p))) wrong(`'${path}' is not possible as the place of a file.`);
  return parts.join('/');
}

/** Everything in a folder that a person chose. It stops at the limits, because it may be the wrong folder, or a whole disk. */
export function filesIn(folder: string): SkillUpload[] {
  const found: SkillUpload[] = [];
  let bytes = 0;
  const visit = (at: string, path: string) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const file = join(at, entry.name);
      const inside = path ? `${path}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(file, inside);
      else if (entry.isFile()) {
        if (found.length === LIMITS.files) wrong(`${LIMITS.files} files are possible.`);
        if ((bytes += statSync(file).size) > LIMITS.bytes) wrong('A skill can have 30 MB.');
        found.push({ path: inside, data: readFileSync(file, 'base64') });
      }
    }
  };
  visit(folder, basename(folder));
  return found;
}

/** Files of one skill, wherever it lies in a ZIP file or folder. */
export async function entriesOf(uploads: Entry[]): Promise<(Entry & { from: string })[]> {
  const [only] = uploads;
  if (!only) return wrong('There is no file.');
  let files = uploads;
  if (uploads.length === 1 && /\.(zip|skill)$/i.test(only.path)) files = await readZip(only.data, LIMITS);
  else if (uploads.length === 1 && /\.md$/i.test(only.path)) files = [{ path: 'SKILL.md', data: only.data }];
  if (files.length > LIMITS.files) wrong(`${LIMITS.files} files are possible.`);
  if (files.reduce((n, f) => n + f.data.length, 0) > LIMITS.bytes) wrong('A skill can have 30 MB.');
  const paths = files.map((f) => ({ ...f, path: clean(f.path) })).filter((f) => !f.path.split('/').some((p) => SKIP.has(p)));
  const mains = paths.filter((f) => f.path.split('/').at(-1)!.toLowerCase() === 'skill.md').sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  const [main] = mains;
  if (!main) return wrong('There is no SKILL.md in it, so this is no skill.');
  if (mains[1] && mains[1].path.split('/').length === main.path.split('/').length) wrong('There are several skills in it. Add them one by one.');
  const from = main.path.split('/').slice(0, -1).join('/');
  return paths.filter((f) => !from || f.path.startsWith(`${from}/`)).map((f) => ({ data: f.data, path: f === main ? 'SKILL.md' : f.path.slice(from ? from.length + 1 : 0), from }));
}
