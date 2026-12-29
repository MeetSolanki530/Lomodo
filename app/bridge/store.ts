import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { ApiResponse, Item, ResponseLog } from './api/gateway.ts';
import type { NameBook } from './models/names.ts';
import type { Chat, ChatSummary, Message, Settings } from '../src/lib/backend/types.ts';

export const createKey = () => `sk-${randomBytes(24).toString('hex')}`;

export function checkSettings({ port, key }: Settings) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('The port must be from 1024 to 65535.');
  if (!key) throw new Error('The API key cannot be empty.');
}

const RESPONSE_DAYS = 30;
const summary = ({ call, ...row }: Record<string, unknown>) => ({ ...row, ...(call ? { call: JSON.parse(String(call)) } : {}) }) as unknown as ChatSummary;

/** Chats, settings, model names and API responses in one SQLite file. */
export class Store implements ResponseLog, NameBook {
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
    `);
    // Calls are chats that know how they went. Since 1.6.
    if (!this.#db.prepare('PRAGMA table_info(chats)').all().some((c) => c.name === 'call')) this.#db.exec('ALTER TABLE chats ADD COLUMN call TEXT');
    this.#db.prepare('DELETE FROM responses WHERE created < ?').run(Date.now() - RESPONSE_DAYS * 86_400_000);
    const initial: Settings = {
      port: 8080, network: false, key: createKey(), context: 8192, idleMinutes: 5, thinkTokens: 1024, efforts: {}, hearing: 'normal', microphone: '', thinkingSound: 'voice', callThinks: false, callMusic: true, captions: true, callPace: 1, windowsVoice: '', voice: '', readAloud: false, theme: 'system', accent: 'green', iconAccent: '', cliAccent: '', tint: 'normal', sidebar: true, dictation: false, dictationKeys: 'ctrl+win', dictationModel: '', dictationLanguage: '', startup: false, autoLoad: true, tray: false, updates: true, ...defaults,
    };
    // Up to 1.4 the first value was 10 minutes. Whoever chose another one keeps it.
    if (!this.#db.prepare('PRAGMA user_version').get()!.user_version) this.#db.exec("UPDATE settings SET value = '5' WHERE name = 'idleMinutes' AND value = '10'; PRAGMA user_version = 1;");
    const add = this.#db.prepare('INSERT OR IGNORE INTO settings VALUES (?, ?)');
    for (const [name, value] of Object.entries(initial)) add.run(name, JSON.stringify(value));
  }

  chats(): ChatSummary[] {
    return this.#db.prepare('SELECT id, title, updated, call FROM chats ORDER BY updated DESC').all().map(summary);
  }

  chat(id: string): Chat | null {
    const row = this.#db.prepare('SELECT id, title, updated, call FROM chats WHERE id = ?').get(id);
    if (!row) return null;
    const messages = this.#db.prepare('SELECT body FROM messages WHERE chat_id = ? ORDER BY position').all(id);
    return { ...summary(row), messages: messages.map((m) => JSON.parse(m.body as string) as Message) };
  }

  saveChat(chat: Chat) {
    this.#transaction(() => {
      this.#db.prepare(`INSERT INTO chats (id, title, updated, call) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated = excluded.updated, call = excluded.call`).run(chat.id, chat.title, chat.updated, chat.call ? JSON.stringify(chat.call) : null);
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
