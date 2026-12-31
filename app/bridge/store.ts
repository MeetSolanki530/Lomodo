import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { ApiResponse, Item, ResponseLog } from './api/gateway.ts';
import type { NameBook } from './models/names.ts';
import type { SkillMemory, SkillState } from './skills.ts';
import { tokensIn } from '../src/lib/format.ts';
import { FOR_CHATS } from '../src/lib/tools.ts';
import type { Character, Chat, ChatSummary, Message, PastDownload, Project, ProjectFile, Rating, Settings } from '../src/lib/backend/types.ts';

export const createKey = () => `sk-${randomBytes(24).toString('hex')}`;

export function checkSettings({ port, key }: Settings) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('The port must be from 1024 to 65535.');
  if (!key) throw new Error('The API key cannot be empty.');
}

const RESPONSE_DAYS = 30;
const summary = ({ call, project, character, ...row }: Record<string, unknown>) => ({ ...row, ...(call ? { call: JSON.parse(String(call)) } : {}), ...(project ? { project } : {}), ...(character ? { character } : {}) }) as unknown as ChatSummary;

/** Chats, projects, settings, model names and API responses in one SQLite file. */
export class Store implements ResponseLog, NameBook, SkillMemory {
  #db: DatabaseSync;

  constructor(file: string, defaults: Pick<Settings, 'folder'>) {
    this.#db = new DatabaseSync(file, { timeout: 5000 });
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (
        chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (chat_id, position)
      );
      CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS responses (
        id TEXT PRIMARY KEY, previous TEXT, created INTEGER NOT NULL, input TEXT NOT NULL, body TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS names (model TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS skills (name TEXT PRIMARY KEY, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, colour TEXT NOT NULL, instructions TEXT NOT NULL, skills TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS characters (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS project_files (
        id TEXT PRIMARY KEY, project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL, bytes INTEGER NOT NULL, tokens INTEGER NOT NULL, used INTEGER NOT NULL, text TEXT NOT NULL
      );
    `);
    this.#db.exec('CREATE TABLE IF NOT EXISTS ratings (id TEXT PRIMARY KEY, chat TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE, created INTEGER NOT NULL, body TEXT NOT NULL)');
    // Since 1.7.3.
    this.#db.exec('CREATE TABLE IF NOT EXISTS past_downloads (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, body TEXT NOT NULL)');
    // Calls are chats that know how they went. Since 1.6.
    const columns = this.#db.prepare('PRAGMA table_info(chats)').all().map((c) => c.name);
    if (!columns.includes('call')) this.#db.exec('ALTER TABLE chats ADD COLUMN call TEXT');
    // Since 1.7.1. An older version of the app still reads the rest.
    if (!columns.includes('project')) this.#db.exec('ALTER TABLE chats ADD COLUMN project TEXT REFERENCES projects(id) ON DELETE SET NULL');
    if (!columns.includes('character')) this.#db.exec('ALTER TABLE chats ADD COLUMN character TEXT REFERENCES characters(id) ON DELETE SET NULL');
    if (!columns.includes('skills')) this.#db.exec('ALTER TABLE chats ADD COLUMN skills TEXT');
    // Since 1.7.3.
    if (!columns.includes('tools')) this.#db.exec('ALTER TABLE chats ADD COLUMN tools TEXT');
    if (!this.#db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'tools')) this.#db.exec('ALTER TABLE projects ADD COLUMN tools TEXT');
    if (!columns.includes('branch')) this.#db.exec('ALTER TABLE chats ADD COLUMN branch TEXT');
    this.#db.prepare('DELETE FROM responses WHERE created < ?').run(Date.now() - RESPONSE_DAYS * 86_400_000);
    // Whoever had the app before knows it already.
    const known = this.#db.prepare('SELECT 1 FROM settings LIMIT 1').get() !== undefined;
    const initial: Settings = {
      welcomed: known,
      port: 8080, network: false, key: createKey(), context: 8192, idleMinutes: 5, runOn: 'auto', thinkTokens: 1024, efforts: {}, hearing: 'normal', microphone: '', thinkingSound: 'voice', callThinks: false, callMusic: true, captions: true, callPace: 1, windowsVoice: '', voice: '', readAloud: false, theme: 'system', accent: 'green', iconAccent: '', cliAccent: '', tint: 'normal', textSize: 'medium', chatWidth: 'narrow', font: 'atkinson', contrast: false, messageStyle: 'standard', times: false, userName: 'User', chatTools: FOR_CHATS.map((name) => `own/${name}`), toolsAsk: true, startModel: '', sidebar: false, dictation: false, dictationKeys: 'ctrl+win', dictationModel: '', dictationLanguage: '', startup: false, apiStart: true, autoLoad: true, tray: false, learn: true, season: true, updates: true, ...defaults,
    };
    // Up to 1.4 the first value was 10 minutes. Whoever chose another one keeps it.
    if (!this.#db.prepare('PRAGMA user_version').get()!.user_version) this.#db.exec("UPDATE settings SET value = '5' WHERE name = 'idleMinutes' AND value = '10'; PRAGMA user_version = 1;");
    // The menu begins folded, also once for those who had the app before. Whoever opens it keeps it open.
    if (Number(this.#db.prepare('PRAGMA user_version').get()!.user_version) < 2) this.#db.exec("DELETE FROM settings WHERE name = 'sidebar'; PRAGMA user_version = 2;");
    const add = this.#db.prepare('INSERT OR IGNORE INTO settings VALUES (?, ?)');
    for (const [name, value] of Object.entries(initial)) add.run(name, JSON.stringify(value));
  }

  chats(): ChatSummary[] {
    return this.#db.prepare('SELECT id, title, updated, call, project, character FROM chats ORDER BY updated DESC').all().map(summary);
  }

  chat(id: string): Chat | null {
    const row = this.#db.prepare('SELECT id, title, updated, call, project, character, skills, branch, tools FROM chats WHERE id = ?').get(id);
    if (!row) return null;
    const messages = this.#db.prepare('SELECT body FROM messages WHERE chat_id = ? ORDER BY position').all(id);
    const { skills, branch, tools, ...rest } = row;
    return { ...summary(rest), ...(skills ? { skills: JSON.parse(String(skills)) as string[] } : {}), ...(tools ? { tools: JSON.parse(String(tools)) as string[] } : {}), ...(branch ? { branch: JSON.parse(String(branch)) as Chat['branch'] } : {}), messages: messages.map((m) => JSON.parse(m.body as string) as Message) };
  }

  saveChat(chat: Chat) {
    this.#transaction(() => {
      this.#db.prepare(`INSERT INTO chats (id, title, updated, call, skills, branch, tools, project, character) VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT id FROM projects WHERE id = ?), (SELECT id FROM characters WHERE id = ?))
        ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated = excluded.updated, call = excluded.call, skills = excluded.skills, branch = excluded.branch, tools = excluded.tools, project = excluded.project, character = excluded.character`)
        .run(chat.id, chat.title, chat.updated, chat.call ? JSON.stringify(chat.call) : null, chat.skills?.length ? JSON.stringify(chat.skills) : null, chat.branch ? JSON.stringify(chat.branch) : null, chat.tools?.length ? JSON.stringify(chat.tools) : null, chat.project ?? null, chat.character ?? null);
      this.#db.prepare('DELETE FROM messages WHERE chat_id = ?').run(chat.id);
      const add = this.#db.prepare('INSERT INTO messages VALUES (?, ?, ?)');
      chat.messages.forEach((message, i) => add.run(chat.id, i, JSON.stringify(message)));
    });
  }

  /** Keeps the place in the list, because nothing was said. */
  renameChat(id: string, title: string) {
    this.#db.prepare('UPDATE chats SET title = ? WHERE id = ?').run(title.trim().slice(0, 100), id);
  }

  removeChat(id: string) {
    this.#db.prepare('DELETE FROM chats WHERE id = ?').run(id);
  }

  /** Keeps the place in the list too. */
  moveChat(id: string, project: string | null) {
    if (project && !this.#db.prepare('SELECT 1 FROM projects WHERE id = ?').get(project)) throw new Error('This project does not exist any more.');
    this.#db.prepare('UPDATE chats SET project = ? WHERE id = ?').run(project, id);
  }

  projects(): Project[] {
    const files = this.#db.prepare('SELECT id, project, name, bytes, tokens, used FROM project_files ORDER BY rowid').all();
    return this.#db.prepare('SELECT id, name, colour, instructions, skills, tools FROM projects ORDER BY name COLLATE NOCASE').all().map(({ skills, tools, ...row }) => ({
      ...row, skills: JSON.parse(String(skills)), tools: tools ? JSON.parse(String(tools)) : [], files: files.filter((f) => f.project === row.id).map(({ project: _, used, ...f }) => ({ ...f, used: Boolean(used) }) as unknown as ProjectFile),
    }) as unknown as Project);
  }

  saveProject({ id, name, colour, instructions, skills, tools = [], files }: Project) {
    if (!name.trim()) throw new Error('The project needs a name.');
    if (!/^#[\da-f]{6}$/i.test(colour)) throw new Error('This is no colour.');
    this.#transaction(() => {
      this.#db.prepare(`INSERT INTO projects (id, name, colour, instructions, skills, tools) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, colour = excluded.colour, instructions = excluded.instructions, skills = excluded.skills, tools = excluded.tools`)
        .run(id, name.trim().slice(0, 60), colour, instructions, JSON.stringify([...new Set(skills)]), JSON.stringify([...new Set(tools)]));
      const use = this.#db.prepare('UPDATE project_files SET used = ? WHERE id = ? AND project = ?');
      for (const file of files) use.run(Number(file.used), file.id, id);
    });
  }

  removeProject(id: string, chats: 'keep' | 'delete') {
    this.#transaction(() => {
      if (chats === 'delete') this.#db.prepare('DELETE FROM chats WHERE project = ?').run(id);
      this.#db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    });
  }

  addProjectFile(project: string, { name, bytes, text }: { name: string; bytes: number; text: string }) {
    if (!text.trim()) throw new Error(`There is no text in ${name}.`);
    if (text.length > 20_000_000) throw new Error(`${name} is too long.`);
    // The same name again is a newer version of the file.
    this.#transaction(() => {
      this.#db.prepare('DELETE FROM project_files WHERE project = ? AND name = ?').run(project, name);
      this.#db.prepare('INSERT INTO project_files VALUES (?, ?, ?, ?, ?, ?, ?)').run(crypto.randomUUID(), project, name.slice(0, 200), bytes, tokensIn(text), 1, text);
    });
  }
  removeProjectFile(project: string, file: string) { this.#db.prepare('DELETE FROM project_files WHERE id = ? AND project = ?').run(file, project); }
  /** The files that the model reads. */
  projectTexts(id: string): { name: string; text: string }[] {
    return this.#db.prepare('SELECT name, text FROM project_files WHERE project = ? AND used = 1 ORDER BY rowid').all(id) as unknown as { name: string; text: string }[];
  }

  characters(): Character[] { return this.#db.prepare('SELECT body FROM characters').all().map((r) => JSON.parse(r.body as string) as Character).sort((a, b) => a.name.localeCompare(b.name)); }
  saveCharacter(character: Character) { this.#db.prepare('INSERT INTO characters VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body').run(character.id, JSON.stringify(character)); }
  removeCharacter(id: string) { this.#db.prepare('DELETE FROM characters WHERE id = ?').run(id); }

  /** The newest first. They go away with their chat. */
  ratings(): Rating[] { return this.#db.prepare('SELECT body FROM ratings ORDER BY created DESC, rowid DESC').all().map((r) => JSON.parse(r.body as string)); }
  rate(rating: Omit<Rating, 'created'>) {
    const created = Date.now();
    this.#db.prepare('INSERT OR REPLACE INTO ratings SELECT ?, id, ?, ? FROM chats WHERE id = ?').run(rating.id, created, JSON.stringify({ ...rating, note: rating.note.trim().slice(0, 500), created }), rating.chat);
  }
  removeRating(id: string) { this.#db.prepare('DELETE FROM ratings WHERE id = ?').run(id); }

  skillStates(): Record<string, SkillState> { return Object.fromEntries(this.#db.prepare('SELECT name, state FROM skills').all().map((r) => [r.name, JSON.parse(r.state as string)])); }
  setSkill(name: string, state: SkillState) { this.#db.prepare('INSERT OR REPLACE INTO skills VALUES (?, ?)').run(name, JSON.stringify(state)); }
  dropSkill(name: string) { this.#db.prepare('DELETE FROM skills WHERE name = ?').run(name); }

  settings(): Settings {
    const rows = this.#db.prepare('SELECT name, value FROM settings').all();
    return Object.fromEntries(rows.map((r) => [r.name, JSON.parse(r.value as string)])) as unknown as Settings;
  }

  saveSettings(settings: Settings) {
    checkSettings(settings);
    const known = this.settings();
    this.#transaction(() => {
      const set = this.#db.prepare('UPDATE settings SET value = ? WHERE name = ?');
      for (const name of Object.keys(known)) {
        const value = settings[name as keyof Settings];
        if (value !== undefined) set.run(JSON.stringify(value), name);
      }
    });
  }

  names(): Record<string, string> {
    return Object.fromEntries(this.#db.prepare('SELECT model, name FROM names').all().map((r) => [r.model, r.name]));
  }

  setName(id: string, name: string) {
    this.#db.prepare('INSERT OR REPLACE INTO names VALUES (?, ?)').run(id, name);
  }

  /** The last 500. Older lines are of no use any more. */
  addDownload(past: Omit<PastDownload, 'id'>) {
    const { at, ...body } = past;
    this.#db.prepare('INSERT INTO past_downloads (at, body) VALUES (?, ?)').run(at, JSON.stringify(body));
    this.#db.exec('DELETE FROM past_downloads WHERE id NOT IN (SELECT id FROM past_downloads ORDER BY id DESC LIMIT 500)');
  }
  pastDownloads(): PastDownload[] {
    return this.#db.prepare('SELECT id, at, body FROM past_downloads ORDER BY at DESC, id DESC').all().map(({ id, at, body }) => ({ ...JSON.parse(String(body)) as Omit<PastDownload, 'id' | 'at'>, id: Number(id), at: Number(at) }));
  }
  forgetDownload(id: number | null) {
    if (id === null) this.#db.exec('DELETE FROM past_downloads'); else this.#db.prepare('DELETE FROM past_downloads WHERE id = ?').run(Number(id));
  }
  removeName(id: string) {
    this.#db.prepare('DELETE FROM names WHERE model = ?').run(id);
  }

  addResponse(input: Item[], response: ApiResponse) {
    this.#db.prepare('INSERT OR REPLACE INTO responses VALUES (?, ?, ?, ?, ?)')
      .run(response.id, response.previous_response_id ?? null, Date.now(), JSON.stringify(input), JSON.stringify(response));
  }

  response(id: string): ApiResponse | null {
    const row = this.#db.prepare('SELECT body FROM responses WHERE id = ?').get(id);
    return row ? JSON.parse(row.body as string) : null;
  }

  removeResponse(id: string): boolean {
    return this.#db.prepare('DELETE FROM responses WHERE id = ?').run(id).changes > 0;
  }

  /** Every turn up to this response, or null when a part is gone. Old thinking is left out to save context. */
  history(id: string): Item[] | null {
    const turns: Item[][] = [];
    const find = this.#db.prepare('SELECT previous, input, body FROM responses WHERE id = ?');
    for (let next: string | null = id; next; ) {
      const row = find.get(next);
      if (!row) return null;
      const { output } = JSON.parse(row.body as string) as ApiResponse;
      turns.unshift([...JSON.parse(row.input as string), ...output.filter((item) => item.type !== 'reasoning')]);
      next = row.previous as string | null;
    }
    return turns.flat();
  }

  close() {
    this.#db.close();
  }

  #transaction(work: () => void) {
    this.#db.exec('BEGIN');
    try {
      work();
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }
}
