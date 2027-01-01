import type { Agent, AgentCalls, CodeTool, HttpTool, McpServer, ToolUse, Toolbox } from '../../src/lib/backend/agents.ts';
import { AgentBook } from './book.ts';
import { valuesIn } from '../../src/lib/agents/functions.ts';
import { checkCode } from './code.ts';
import { checkAgent, checkCodeTool, checkHttpTool, checkServer } from './check.ts';
import { Servers } from './mcp.ts';
import { ownTools } from './own.ts';
import { type Deps, Runner } from './runner.ts';

/** Everything about agents in one place: what is saved, the servers, and the runs. */
export class AgentDesk {
  readonly book: AgentBook;
  readonly servers: Servers;
  readonly runner: Runner;

  /** 'modelId' finds a model by any of its names. */
  constructor(file: string, deps: Pick<Deps, 'ask' | 'hear' | 'modelName' | 'senses' | 'context' | 'skills' | 'programs' | 'keep'>, readonly modelId: (name: string) => string | null) {
    this.book = new AgentBook(file);
    this.book.closeOpenRuns('Lomodo was closed before this was done.');
    this.servers = new Servers(() => this.book.servers());
    this.runner = new Runner({ ...deps, book: this.book, servers: this.servers });
  }

  /** By its name or id. */
  find(wanted: string): Agent | undefined {
    const all = this.book.agents();
    return all.find((a) => a.name === wanted.toLowerCase()) ?? all.find((a) => a.id === wanted);
  }

  /** Whether a tool usually asks first. Null when there is none of this name. A server that is not connected yet cannot be asked. */
  isRisky({ from, name }: Pick<ToolUse, 'from' | 'name'>): boolean | null {
    if (from === 'own') return ownTools.find((t) => t.name === name)?.risky ?? null;
    if (from === 'skill') return this.runner.deps.skills?.all().some((s) => s.name === name && !s.problem) ? false : null;
    if (from === 'code') return this.book.codeTools().some((t) => t.name === name) || null;
    if (from === 'http') { const tool = this.book.httpTools().find((t) => t.name === name); return tool ? tool.method !== 'GET' : null; }
    return true;
  }

  save(agent: Agent) {
    const all = this.book.agents();
    checkAgent(agent, all);
    this.book.saveAgent({ ...agent, updated: Date.now() });
  }
  remove(id: string) {
    const user = this.book.agents().find((a) => a.id !== id && a.agents.some((o) => o.id === id));
    if (user) throw new Error(`${user.name} uses this agent. Remove it there first.`);
    return this.book.removeAgent(id);
  }

  /** What else keeps tools: tasks, projects and the settings. The service tells it, because they are not kept here. 'user' names a task that needs one. */
  outside: { user(key: string): string | undefined; moved(before: string, after: string | null): void } = { user: () => undefined, moved: () => {} };

  /** A changed server or tool must not leave agents with something that is gone. */
  #free(from: (use: { from: string; name: string }) => boolean) {
    const user = this.book.agents().find((a) => a.tools.some(from));
    if (user) throw new Error(`${user.name} uses this. Remove it there first.`);
  }

  /** Checks a tool of the user against all others, because otherwise it would depend on the way which of the two runs. */
  #fits(name: string) {
    if ([...ownTools.map((t) => t.name), 'create_file', 'edit_file', 'use_skill'].includes(name.trim().toLowerCase())) throw new Error(`Lomodo has a tool called ${name.trim()} already. Choose another name.`);
  }
  /** Agents keep a tool that gets another name. */
  #renamed(from: 'http' | 'code', before: string | undefined, name: string) {
    if (before && before !== name) for (const a of this.book.agents()) if (a.tools.some((u) => u.from === from && u.name === before)) this.book.saveAgent({ ...a, tools: a.tools.map((u) => (u.from === from && u.name === before ? { ...u, name } : u)) });
    if (before && before !== name) this.outside.moved(`${from}/${before}`, `${from}/${name}`);
  }
  /** Only a tool that nobody needs any more goes away. */
  #drop(from: 'http' | 'code', name: string | undefined, remove: () => void) {
    this.#free((u) => u.from === from && u.name === name);
    const user = name && this.outside.user(`${from}/${name}`);
    if (user) throw new Error(`The task ${user} uses this. Remove it there first.`);
    remove();
    if (name) this.outside.moved(`${from}/${name}`, null);
  }
  #tools() { return [...this.book.httpTools(), ...this.book.codeTools()]; }

  readonly calls: { [K in keyof AgentCalls]: (...args: Parameters<AgentCalls[K]>) => unknown } = {
    agents: () => this.book.agents(),
    saveAgent: (agent) => this.save(agent),
    removeAgent: (id) => { this.remove(id); },
    toolbox: (): Toolbox => ({ own: ownTools, http: this.book.httpTools(), code: this.book.codeTools(), servers: this.book.servers().map((s) => ({ ...s, live: this.servers.state(s.id) })), skills: this.runner.deps.skills?.all().filter((s) => s.on).map(({ name, description, text, files }) => ({ name, description, text, ...(files.some((f) => f.runs) ? { programs: true } : {}) })) ?? [] }),
    saveServer: async (server: McpServer) => { checkServer(server); this.book.saveServer(server); await this.servers.drop(server.id); },
    removeServer: async (id) => { this.#free((u) => u.from === `mcp:${id}`); await this.servers.drop(id); this.book.removeServer(id); },
    connectServer: (id) => this.servers.connect(id),
    saveHttpTool: (tool: HttpTool) => {
      checkHttpTool(tool, this.#tools());
      this.#fits(tool.name);
      const before = this.book.httpTools().find((t) => t.id === tool.id);
      this.book.saveHttpTool(tool);
      this.#renamed('http', before?.name, tool.name);
    },
    saveCodeTool: async (given: CodeTool) => {
      const tool = { ...given, packages: [...new Set(given.packages.map((p) => p.trim()).filter(Boolean))], values: valuesIn(given) };
      checkCodeTool(tool, this.#tools());
      this.#fits(tool.name);
      const fault = await checkCode(this.runner.deps.programs!.box, tool.language, tool.code, AbortSignal.timeout(30_000));
      if (fault) throw new Error(`Line ${fault.line}: ${fault.message}`);
      const before = this.book.codeTools().find((t) => t.id === tool.id);
      const fresh = tool.packages.filter((p) => before?.language !== tool.language || !before.packages.includes(p));
      if (fresh.length) await this.runner.deps.programs!.box.install(tool.language, fresh, AbortSignal.timeout(600_000));
      this.book.saveCodeTool(tool);
      this.#renamed('code', before?.name, tool.name);
    },
    checkCode: (language, code) => checkCode(this.runner.deps.programs!.box, language === 'node' ? 'node' : 'python', String(code).slice(0, 200_000), AbortSignal.timeout(30_000)),
    removeCodeTool: (id) => this.#drop('code', this.book.codeTools().find((t) => t.id === id)?.name, () => this.book.removeCodeTool(id)),
    removeHttpTool: (id) => this.#drop('http', this.book.httpTools().find((t) => t.id === id)?.name, () => this.book.removeHttpTool(id)),
    tryTool: (use, input, folder) => this.runner.useTool(use, (input ?? {}) as Record<string, unknown>, folder, AbortSignal.timeout(120_000)),
    startRun: (request) => this.runner.start(request),
    stopRun: (id) => this.runner.stop(id),
    decideStep: (run, step, decision) => this.runner.decide(run, step, decision),
    runs: (agent) => this.runner.runs(agent),
    run: (id) => this.runner.run(id),
    removeRun: (id) => { this.runner.remove(id); },
  };

  close() {
    this.runner.close();
    this.servers.close();
  }
}
