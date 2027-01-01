import { DatabaseSync } from 'node:sqlite';
import type { Task, TaskRun } from '../../src/lib/backend/types.ts';

const RUN_DAYS = 90;
/** Tasks and how they went. They share the file of the chats. */
export class TaskBook {
  #db: DatabaseSync;
  constructor(file: string) {
    this.#db = new DatabaseSync(file, { timeout: 5000 });
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, handled INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS task_runs (id TEXT PRIMARY KEY, task TEXT NOT NULL, due INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS task_runs_by_time ON task_runs (due);
    `);
    this.#db.prepare('DELETE FROM task_runs WHERE due < ?').run(Date.now() - RUN_DAYS * 86_400_000);
  }
  tasks(): Task[] { return this.#db.prepare('SELECT body FROM tasks ORDER BY rowid').all().map((r) => JSON.parse(r.body as string) as Task); }
  task(id: string): Task | null { return this.tasks().find((t) => t.id === id) ?? null; }
  /** Up to this moment all its times are dealt with. */
  handled(id: string): number { return Number(this.#db.prepare('SELECT handled FROM tasks WHERE id = ?').get(id)?.handled ?? 0); }
  setHandled(id: string, at: number) { this.#db.prepare('UPDATE tasks SET handled = ? WHERE id = ?').run(at, id); }
  /** 'handled' begins again when its time was changed. */
  save(task: Task, handled?: number) {
    this.#db.prepare('INSERT INTO tasks VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body').run(task.id, handled ?? Date.now(), JSON.stringify(task));
    if (handled !== undefined) this.setHandled(task.id, handled);
  }
  remove(id: string) { this.#db.prepare('DELETE FROM tasks WHERE id = ?').run(id); this.#db.prepare('DELETE FROM task_runs WHERE task = ?').run(id); }
  saveRun(run: TaskRun) { this.#db.prepare('INSERT INTO task_runs VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET due = excluded.due, body = excluded.body').run(run.id, run.task, run.due, JSON.stringify(run)); }
  run(id: string): TaskRun | null { const row = this.#db.prepare('SELECT body FROM task_runs WHERE id = ?').get(id); return row ? JSON.parse(row.body as string) as TaskRun : null; }
  /** The newest first. */
  runs(most = 500): TaskRun[] { return this.#db.prepare('SELECT body FROM task_runs ORDER BY due DESC LIMIT ?').all(most).map((r) => JSON.parse(r.body as string) as TaskRun); }
  removeRun(id: string) { this.#db.prepare('DELETE FROM task_runs WHERE id = ?').run(id); }
  close() { this.#db.close(); }
}
