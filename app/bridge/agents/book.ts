import { DatabaseSync } from 'node:sqlite';
import type { Agent, CodeTool, HttpTool, McpServer, Run, RunSummary } from '../../src/lib/backend/agents.ts';

const RUN_DAYS = 30;
const summary = ({ steps: _, values: __, design: ___, media: ____, given: _____, ...rest }: Run): RunSummary => rest;

/** Agents, their tools and their runs. They share the file of the chats and settings. */
type Table = 'agents' | 'servers' | 'web_requests' | 'functions';
export class AgentBook {
  #db: DatabaseSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file, { timeout: 5000 });
    this.#db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS servers (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS web_requests (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS functions (id TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, agent TEXT NOT NULL, thread TEXT NOT NULL, began INTEGER NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS runs_by_agent ON runs (agent, began);
      CREATE INDEX IF NOT EXISTS runs_by_thread ON runs (thread, began);
    `);
    this.#db.prepare('DELETE FROM runs WHERE began < ?').run(Date.now() - RUN_DAYS * 86_400_000);
  }

  #all<T>(table: Table): T[] { return this.#db.prepare(`SELECT body FROM ${table} ORDER BY rowid`).all().map((r) => JSON.parse(r.body as string) as T); }
  #put(table: Table, item: { id: string }) { this.#db.prepare(`INSERT INTO ${table} VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body`).run(item.id, JSON.stringify(item)); }
  #drop(table: Table | 'runs', id: string) { return this.#db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id).changes > 0; }

  agents() { return this.#all<Agent>('agents'); }
  saveAgent(agent: Agent) { this.#put('agents', agent); }
  /** Its runs stay until their time is over, because they hold the agent as it was. */
  removeAgent(id: string) { return this.#drop('agents', id); }

  servers() { return this.#all<McpServer>('servers'); }
  saveServer(server: McpServer) { this.#put('servers', server); }
  removeServer(id: string) { this.#drop('servers', id); }

  httpTools() { return this.#all<HttpTool>('web_requests'); }
  saveHttpTool(tool: HttpTool) { this.#put('web_requests', tool); }
  removeHttpTool(id: string) { this.#drop('web_requests', id); }

  codeTools() { return this.#all<CodeTool>('functions'); }
  saveCodeTool(tool: CodeTool) { this.#put('functions', tool); }
  removeCodeTool(id: string) { this.#drop('functions', id); }

  saveRun(run: Run) {
    this.#db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET summary = excluded.summary, body = excluded.body')
      .run(run.id, run.agentId, run.thread, run.began, JSON.stringify(summary(run)), JSON.stringify(run));
  }
  run(id: string): Run | null {
    const row = this.#db.prepare('SELECT body FROM runs WHERE id = ?').get(id);
    return row ? JSON.parse(row.body as string) : null;
  }
  /** The newest first. */
  runs(agent?: string, most = 200): RunSummary[] {
    const rows = agent ? this.#db.prepare('SELECT summary FROM runs WHERE agent = ? ORDER BY began DESC LIMIT ?').all(agent, most) : this.#db.prepare('SELECT summary FROM runs ORDER BY began DESC LIMIT ?').all(most);
    return rows.map((r) => JSON.parse(r.summary as string));
  }
  /** The runs of a conversation, the oldest first. */
  thread(id: string): Run[] { return this.#db.prepare('SELECT body FROM runs WHERE thread = ? ORDER BY began').all(id).map((r) => JSON.parse(r.body as string)); }
  removeRun(id: string) { return this.#drop('runs', id); }

  /** Runs that were going on when the app ended can never finish. */
  closeOpenRuns(why: string) {
    for (const { id, state } of this.runs(undefined, 1000)) {
      if (state !== 'running' && state !== 'waiting') continue;
      const run = this.run(id)!;
      for (const step of run.steps) if (step.state === 'running' || step.state === 'waiting') Object.assign(step, { state: 'failed', ended: step.ended ?? step.began, error: why });
      this.saveRun({ ...run, state: 'failed', error: why, ended: run.steps.reduce((last, s) => Math.max(last, s.ended ?? s.began), run.began) });
    }
  }

  close() { this.#db.close(); }
}
