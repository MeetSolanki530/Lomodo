import type { Agent, AgentCalls, HttpTool, McpServer, ToolUse, Toolbox } from '../../src/lib/backend/agents.ts';
import { AgentBook } from './book.ts';
import { checkAgent, checkHttpTool, checkServer } from './check.ts';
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

  /** A changed server or tool must not leave agents with something that is gone. */
  #free(from: (use: { from: string; name: string }) => boolean) {
    const user = this.book.agents().find((a) => a.tools.some(from));
    if (user) throw new Error(`${user.name} uses this. Remove it there first.`);
  }

  readonly calls: { [K in keyof AgentCalls]: (...args: Parameters<AgentCalls[K]>) => unknown } = {
    agents: () => this.book.agents(),
    saveAgent: (agent) => this.save(agent),
    removeAgent: (id) => { this.remove(id); },
    toolbox: (): Toolbox => ({ own: ownTools, http: this.book.httpTools(), servers: this.book.servers().map((s) => ({ ...s, live: this.servers.state(s.id) })), skills: this.runner.deps.skills?.all().filter((s) => s.on).map(({ name, description, text, files }) => ({ name, description, text, ...(files.some((f) => f.runs) ? { programs: true } : {}) })) ?? [] }),
    saveServer: async (server: McpServer) => { checkServer(server); this.book.saveServer(server); await this.servers.drop(server.id); },
    removeServer: async (id) => { this.#free((u) => u.from === `mcp:${id}`); await this.servers.drop(id); this.book.removeServer(id); },
    connectServer: (id) => this.servers.connect(id),
    saveHttpTool: (tool: HttpTool) => {
      const all = this.book.httpTools();
      checkHttpTool(tool, all);
      const before = all.find((t) => t.id === tool.id);
      this.book.saveHttpTool(tool);
      if (before && before.name !== tool.name) for (const a of this.book.agents()) if (a.tools.some((u) => u.from === 'http' && u.name === before.name)) this.book.saveAgent({ ...a, tools: a.tools.map((u) => (u.from === 'http' && u.name === before.name ? { ...u, name: tool.name } : u)) });
    },
    removeHttpTool: (id) => { const name = this.book.httpTools().find((t) => t.id === id)?.name; this.#free((u) => u.from === 'http' && u.name === name); this.book.removeHttpTool(id); },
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
