import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { lookOf } from '../../src/lib/looks.ts';
import type { Made, MadeFile, MadeKind, Shown } from '../../src/lib/backend/types.ts';

/** What was made in the Playground or through the API, with what went in. The files lie in folders by month, so that they can be found without the app. */
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'text/html': 'html', 'text/markdown': 'md', 'text/csv': 'csv', 'image/svg+xml': 'svg', 'text/plain': 'txt' };
/** Everything else, such as code, lies there as plain text, so that a double click never starts it. */
export const typeOf = (name: string) => ({ html: 'text/html', htm: 'text/html', md: 'text/markdown', markdown: 'text/markdown', csv: 'text/csv', svg: 'image/svg+xml' })[/\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? ''] ?? 'text/plain';
export const KINDS: MadeKind[] = ['image', 'artifact'];
export interface Bytes { type: string; data: Uint8Array; /** As the person called it. Only shown, never used for a path. */ name?: string }
export interface Who { at?: number; by?: string; mine?: boolean }
export type Entry = Pick<Made, 'kind' | 'prompt' | 'model' | 'settings' | 'by' | 'ms' | 'chat'>;
const PAGE = 60;
/** So many versions of one thing are kept. */
const VERSIONS = 50;
/** What the search looks in. */
const wordsOf = ({ prompt, model, files }: Pick<Made, 'prompt' | 'model' | 'files'>) => [prompt, model, files.at(-1)?.name ?? ''].join(' ').toLowerCase();

export class Shelf {
  readonly #db: DatabaseSync;

  constructor(readonly folder: string, file: string, readonly changed: () => void = () => {}) {
    this.#db = new DatabaseSync(file, { timeout: 5000 });
    this.#db.exec('CREATE TABLE IF NOT EXISTS made (id TEXT PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, star INTEGER NOT NULL DEFAULT 0, look TEXT NOT NULL, of TEXT, words TEXT NOT NULL, body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS made_at ON made (at DESC); CREATE INDEX IF NOT EXISTS made_of ON made (of)');
  }

  #put(id: string, at: number, files: Bytes[], mark: string): MadeFile[] {
    const month = new Date(at).toISOString().slice(0, 7);
    mkdirSync(join(this.folder, month), { recursive: true });
    return files.map(({ type, data, name, by, mine }: Bytes & Who, i) => {
      const ending = TYPES[type];
      if (!ending) throw new Error(`Files of the type ${type} aren’t kept.`);
      const path = `${month}/${id}${mark}${i ? `-${i + 1}` : ''}.${ending}`;
      const whole = join(this.folder, path);
      // Under another name first, so that half a file never counts.
      writeFileSync(`${whole}.new`, data);
      renameSync(`${whole}.new`, whole);
      return { path, type, bytes: data.length, ...(name ? { name: name.slice(0, 200) } : {}), ...(by ? { by } : {}), ...(mine ? { mine } : {}) };
    });
  }

  /** Keeps what was made. Nothing stays behind when that fails. */
  add(entry: Entry, files: Bytes[], inputs: Bytes[] = [], of: string | null = null): Made {
    if (!KINDS.includes(entry.kind)) throw new Error(`There is no place for '${String(entry.kind)}'.`);
    if (!files.length) throw new Error('There is no file to keep.');
    const id = randomUUID();
    const at = Date.now();
    const made: Made = { ...entry, id, at, began: at, star: false, files: [], inputs: [] };
    try {
      made.files = this.#put(id, at, files, '');
      made.inputs = this.#put(id, at, inputs, '-in');
      const { star: _, ...body } = made;
      this.#db.prepare('INSERT INTO made (id, at, kind, look, of, words, body) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, at, entry.kind, entry.kind === 'artifact' ? lookOf(made.files[0]!.name ?? '') : 'image', of, wordsOf(made), JSON.stringify(body));
    } catch (error) { this.#drop(id, at); throw error; }
    this.changed();
    return made;
  }

  /** Keeps a file that may come again with changes. Then it is the next version of the same thing, and the same text again is nothing new. */
  keep(entry: Entry, file: Bytes & { name: string } & Who, inputs: Bytes[], of: string, id = ''): Made {
    const row = this.#db.prepare('SELECT id FROM made WHERE of = ?').get(of) as { id: string } | undefined;
    // One that was opened from the library goes on there, now with the chat it is changed in.
    const known = (id && this.find(id)) || (row && this.find(row.id));
    if (!known) return this.add(entry, [file], inputs, of);
    const last = this.open(known.id, known.files.at(-1)!.path);
    if (last && readFileSync(last.whole).equals(file.data)) return known;
    const at = Date.now();
    // Files of a version that is gone do not give their name to a new one.
    const number = 1 + Math.max(1, ...known.files.map((f) => Number(/-v(\d+)\.\w+$/.exec(f.path)?.[1] ?? 1)));
    const files = [...known.files, ...this.#put(known.id, at, [file], `-v${number}`).map((f) => ({ ...f, at }))];
    for (const old of files.splice(0, Math.max(0, files.length - VERSIONS))) this.#erase(old.path);
    const { star: _, ...body }: Made = { ...known, at, model: entry.model, files, ...(entry.chat ? { chat: entry.chat } : {}) };
    this.#db.prepare('UPDATE made SET at = ?, of = ?, words = ?, body = ? WHERE id = ?').run(at, of, wordsOf(body), JSON.stringify(body), known.id);
    this.changed();
    return { ...body, star: known.star };
  }
  /** Another name for something in the library. Its files stay where they are. */
  rename(id: string, name: string) {
    const known = this.find(id);
    if (!known) throw new Error('This file is no longer in the library.');
    const { star: _, ...body }: Made = { ...known, files: known.files.map((f) => ({ ...f, name })) };
    this.#db.prepare('UPDATE made SET words = ?, body = ? WHERE id = ?').run(wordsOf(body), JSON.stringify(body), id);
    this.changed();
  }
  #erase(path: string) { const whole = join(this.folder, path); rmSync(whole, { force: true }); try { rmdirSync(dirname(whole)); } catch { /* Others are in this month. */ } }

  /** Newest first. 'before' is the time of the last one that is shown already. */
  list({ kind, look, search = '', star = false, before = Number.MAX_SAFE_INTEGER, most = PAGE }: Shown = {}): Made[] {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const rows = this.#db.prepare(`SELECT star, body FROM made WHERE at < ? ${kind ? 'AND kind = ?' : ''} ${look ? 'AND look = ?' : ''} ${star ? 'AND star = 1' : ''} ${words.map(() => "AND words LIKE ? ESCAPE '\\'").join(' ')} ORDER BY at DESC, id LIMIT ?`)
      .all(before, ...(kind ? [kind] : []), ...(look ? [look] : []), ...words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`), Math.max(1, Math.min(200, most))) as { star: number; body: string }[];
    return rows.map(({ star: starred, body }) => ({ ...(JSON.parse(body) as Omit<Made, 'star'>), star: starred === 1 }));
  }
  find(id: string): Made | null {
    const row = this.#db.prepare('SELECT star, body FROM made WHERE id = ?').get(id) as { star: number; body: string } | undefined;
    return row ? { ...(JSON.parse(row.body) as Omit<Made, 'star'>), star: row.star === 1 } : null;
  }
  setStar(id: string, on: boolean) { this.#db.prepare('UPDATE made SET star = ? WHERE id = ?').run(on ? 1 : 0, id); this.changed(); }

  /** Only files that this shelf wrote down itself can be read, whatever is asked for. */
  open(id: string, path: string): { type: string; bytes: number; whole: string; stream: () => ReturnType<typeof createReadStream> } | null {
    const made = this.find(id);
    const file = made && [...made.files, ...made.inputs].find((f) => f.path === path);
    const whole = file ? join(this.folder, file.path) : '';
    if (!file || !existsSync(whole)) return null;
    return { type: file.type, bytes: statSync(whole).size, whole, stream: () => createReadStream(whole) };
  }

  remove(ids: string[]) {
    for (const id of ids) {
      const made = this.find(id);
      if (!made) continue;
      for (const { path } of [...made.files, ...made.inputs]) this.#erase(path);
      this.#db.prepare('DELETE FROM made WHERE id = ?').run(id);
    }
    this.changed();
  }
  #drop(id: string, at: number) {
    const folder = join(this.folder, new Date(at).toISOString().slice(0, 7));
    for (const mark of ['', '-in']) for (let i = 0; i < 20; i++) for (const ending of new Set(Object.values(TYPES))) for (const half of ['', '.new']) rmSync(join(folder, `${id}${mark}${i ? `-${i + 1}` : ''}.${ending}${half}`), { force: true });
  }

  /** How many there are, and what they take. */
  sizes(): { count: number; bytes: number } {
    const rows = this.#db.prepare('SELECT body FROM made').all() as { body: string }[];
    return { count: rows.length, bytes: rows.reduce((total, { body }) => { const { files, inputs } = JSON.parse(body) as Made; return total + [...files, ...inputs].reduce((n, f) => n + f.bytes, 0); }, 0) };
  }
  close() { this.#db.close(); }
}
