import type { App } from '../app.svelte.ts';
import type { Agent, Decision, Note, Run, RunEvent, RunRequest, RunSummary, Step, Toolbox, ToolInfo, ToolUse, Use } from '../backend/agents.ts';
import { strings } from '../strings.ts';
import type { Kit } from './code.ts';
import { schemaOf } from './config.ts';
import { START, agentNode, nodeOf, noteNode, toolNode } from './graph.ts';

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const blank = (name: string, more: Partial<Agent> = {}): Agent => ({
  id: crypto.randomUUID(), name, description: '', kind: 'model', model: '', instructions: '', effort: '', temperature: null, tools: [], agents: [], folder: '', schema: null, saveAs: '', mustUse: false, maxTurns: 10, rounds: 3, place: {}, updated: Date.now(), ...more,
});

/** The Agents page: what is saved, what is open, and the run that is shown. */
export class Studio {
  agents = $state<Agent[]>([]);
  toolbox = $state.raw<Toolbox | null>(null);
  /** The agent whose graph is shown. */
  root = $state<string | null>(null);
  /** The chosen part of the graph. */
  node = $state(START);
  /** The part whose input, settings and output are open. */
  opened = $state<string | null>(null);
  view = $state<'editor' | 'runs'>('editor');
  /** The code for other apps, beside the graph. */
  code = $state(false);
  /** Chat and logs, below the graph. */
  logs = $state(false);
  /** Why the last change of an agent was not saved. */
  refused = $state<{ agent: string; why: string } | null>(null);
  runs = $state<RunSummary[]>([]);
  /** The runs of the open conversation, the oldest first. */
  talk = $state<Run[]>([]);
  step = $state<string | null>(null);
  /** The run that is chosen on the page of all runs. */
  past = $state<Run | null>(null);
  /** An agent of the graph that ran alone, to test it. */
  trial = $state<Run | null>(null);
  stepwise = $state(false);
  kit = $state<Kit>('openai');
  /** The open graph has the room of the side panel, until the reader opens that again. */
  wide = $state(true);
  /** The list for adding is open: for which agent, and at which place of its order. */
  adding = $state<{ agent: string; at?: number; agents?: boolean } | null>(null);
  /** Agents before and after each change, to go back and forth. */
  #past = $state.raw<{ id: string; before: Agent; after: Agent }[]>([]);
  #future = $state.raw<{ id: string; before: Agent; after: Agent }[]>([]);
  #lastChange = 0;
  canUndo = $derived(this.#past.length > 0);
  canRedo = $derived(this.#future.length > 0);
  #timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** A change is not written down yet. */
  pending = $state(false);
  #loading = 0;

  open = $derived(this.agents.find((a) => a.id === this.root) ?? null);
  run = $derived<Run | null>(this.talk.find((r) => r.steps.some((s) => s.id === this.step)) ?? this.talk.at(-1) ?? null);
  shownStep = $derived<Step | null>(this.run?.steps.find((s) => s.id === this.step) ?? null);
  busy = $derived(this.talk.at(-1)?.state === 'running' || this.talk.at(-1)?.state === 'waiting');
  /** Runs of any agent that wait for a yes, also those that other apps started. */
  waiting = $derived(this.runs.filter((r) => r.state === 'waiting'));

  constructor(readonly app: App) {}

  async load() {
    await this.app.attempt(async () => {
      const [agents, toolbox, runs] = await Promise.all([this.app.backend.agents(), this.app.backend.toolbox(), this.app.backend.runs()]);
      // What is typed at the moment is newer than what is saved.
      this.agents = agents.map((a) => (this.#timers.has(a.id) ? this.agents.find((m) => m.id === a.id) ?? a : a));
      this.toolbox = toolbox;
      this.runs = runs;
      // What was refused is no longer there, so nothing is left to be saved.
      if (this.refused && !this.#timers.has(this.refused.agent)) this.refused = null;
    });
  }
  async reloadTools() { this.toolbox = await this.app.backend.toolbox(); }

  onEvent(event: RunEvent) {
    if (event.type === 'run') {
      const known = this.runs.findIndex((r) => r.id === event.run.id);
      if (known < 0) this.runs.unshift(event.run); else this.runs[known] = event.run;
      for (const mine of this.#shown(event.run.id)) Object.assign(mine, event.run, { values: event.values });
      return;
    }
    for (const run of this.#shown(event.run)) this.#grow(run, event);
  }
  #shown(id: string) { return [...this.talk, this.past, this.trial].filter((r) => r?.id === id) as Run[]; }
  #grow(run: Run, event: Exclude<RunEvent, { type: 'run' }>) {
    if (event.type === 'step') {
      const at = run.steps.findIndex((s) => s.id === event.step.id);
      if (at < 0) run.steps.push(event.step); else run.steps[at] = event.step;
      return;
    }
    const output = run.steps.find((s) => s.id === event.step)?.output as { thinking: string; text: string } | undefined;
    if (!output) return;
    output.thinking += event.thinking ?? '';
    output.text += event.text ?? '';
  }

  show(id: string) {
    this.root = id;
    this.node = agentNode(id);
    this.wide = true;
    this.adding = null;
    this.#past = [];
    this.#future = [];
    this.opened = null;
    this.view = 'editor';
    this.code = false;
    this.past = null;
    this.trial = null;
    this.newTalk();
    this.logs = false;
    // Goes on with the last conversation, which is what one usually comes back for.
    const last = this.runs.find((r) => r.agentId === id);
    if (last) void this.openTalk(last);
  }
  close() { this.flush(); this.root = null; this.newTalk(); }

  newTalk() { this.#loading++; this.talk = []; this.step = null; }
  /** Shows a conversation from its first run to its last. */
  async openTalk({ thread }: Pick<RunSummary, 'thread'>) {
    const turn = ++this.#loading;
    await this.app.attempt(async () => {
      const ids = this.runs.filter((r) => r.thread === thread).map((r) => r.id).reverse();
      const all = await Promise.all(ids.map((id) => this.app.backend.run(id)));
      if (turn !== this.#loading) return;
      this.step = null;
      this.talk = all.filter((r) => r !== null);
    });
  }

  /** Changes an agent on the page at once, and saves it a moment later. */
  change(id: string, update: Partial<Agent>) {
    const agent = this.agents.find((a) => a.id === id);
    if (!agent) return;
    const before = $state.snapshot(agent) as Agent;
    Object.assign(agent, update);
    const after = $state.snapshot(agent) as Agent;
    const last = this.#past.at(-1);
    // Typing is one change, and not one for each letter.
    const typed = last?.id === id && Date.now() - this.#lastChange < 900 && Object.values(update).every((v) => typeof v !== 'object');
    this.#past = [...this.#past.slice(typed ? 0 : -99, typed ? -1 : undefined), { id, before: typed ? last.before : before, after }];
    this.#future = [];
    this.#lastChange = Date.now();
    this.#later(id);
  }
  #later(id: string) {
    this.pending = true;
    clearTimeout(this.#timers.get(id));
    this.#timers.set(id, setTimeout(() => void this.save(id), 350));
  }
  async save(id: string): Promise<boolean> {
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
    const agent = this.agents.find((a) => a.id === id);
    if (!agent) return false;
    try {
      await this.app.backend.saveAgent($state.snapshot(agent) as Agent);
      if (this.refused?.agent === id) this.refused = null;
      return true;
    } catch (error) {
      this.refused = { agent: id, why: reason(error) };
      return false;
    } finally { this.pending = this.#timers.size > 0; }
  }
  /** Saves everything that is still waiting. */
  async flush(): Promise<boolean> { return (await Promise.all([...this.#timers.keys()].map((id) => this.save(id)))).every(Boolean); }

  needsFolder(name: string) { return ['list_folder', 'read_file', 'open_media', 'search_files', 'write_file'].includes(name); }
  /** What a tool is for and what it takes. */
  infoOf({ from, name }: Pick<ToolUse, 'from' | 'name'>): Pick<ToolInfo, 'description' | 'schema'> | undefined {
    if (from === 'own') return this.toolbox?.own.find((t) => t.name === name);
    if (from === 'skill') { const skill = this.toolbox?.skills?.find((s) => s.name === name); return skill && { description: skill.description, schema: {} }; }
    if (from === 'code') { const made = this.toolbox?.code.find((t) => t.name === name); return made && { description: made.description, schema: schemaOf(made.values) }; }
    if (from !== 'http') return this.toolbox?.servers.find((s) => `mcp:${s.id}` === from)?.live.tools.find((t) => t.name === name);
    const tool = this.toolbox?.http.find((t) => t.name === name);
    return tool && { description: tool.description, schema: schemaOf(tool.values) };
  }

  freeName(wanted: string): string {
    for (let i = 1; ; i++) { const name = i === 1 ? wanted : `${wanted}-${i}`; if (!this.agents.some((a) => a.name === name)) return name; }
  }
  /** Saves new agents and opens the first. The others come before it, because it names them. */
  async create(all: Agent[]) {
    const saved = await this.app.attempt(async () => { for (const agent of [...all].reverse()) await this.app.backend.saveAgent(agent); });
    this.agents = await this.app.backend.agents();
    if (saved) this.show(all[0]!.id);
  }
  async remove(id: string) {
    const name = this.agents.find((a) => a.id === id)?.name ?? '';
    if (!(await this.app.attempt(() => this.app.backend.removeAgent(id)))) return;
    this.app.toasts.tell(strings.toasts.removed(name));
    this.agents = this.agents.filter((a) => a.id !== id);
    if (this.root === id) { this.root = null; this.newTalk(); }
  }

  #turn(from: 'past' | 'future') {
    const [list, other] = from === 'past' ? [this.#past, this.#future] : [this.#future, this.#past];
    const step = list.at(-1);
    const agent = step && this.agents.find((a) => a.id === step.id);
    const [rest, more] = [list.slice(0, -1), step ? [...other, step] : other];
    if (from === 'past') { this.#past = rest; this.#future = more; } else { this.#future = rest; this.#past = more; }
    if (!step || !agent) return;
    // Agents that were deleted in the meantime do not come back.
    const back = structuredClone(from === 'past' ? step.before : step.after);
    Object.assign(agent, { ...back, agents: back.agents.filter((a) => this.agents.some((o) => o.id === a.id)) });
    this.#lastChange = 0;
    this.#later(agent.id);
  }
  undo() { this.#turn('past'); }
  redo() { this.#turn('future'); }
  /** The Delete key: a tool goes away from its agent, an agent from the one that uses it. The agent itself stays in the list. */
  removeChosen() {
    const note = this.open?.notes?.find((n) => noteNode(n.id) === this.node);
    if (note) { this.change(this.open!.id, { notes: this.open!.notes!.filter((n) => n !== note) }); this.node = agentNode(this.open!.id); return; }
    for (const agent of this.agents) {
      const use = agent.tools.find((t) => toolNode(agent.id, t) === this.node);
      if (use) return this.removeTool(agent, use);
    }
    if (this.node === (this.root && agentNode(this.root))) return;
    const [user] = this.agents.filter((a) => a.agents.some((o) => agentNode(o.id) === this.node));
    if (user) this.unlink(user, user.agents.findIndex((o) => agentNode(o.id) === this.node));
    if (this.root) this.node = agentNode(this.root);
  }

  addTool(agent: Agent, use: ToolUse) {
    if (agent.tools.some((t) => t.from === use.from && t.name === use.name)) return;
    this.change(agent.id, { tools: [...agent.tools, use] });
    this.node = toolNode(agent.id, use);
  }
  changeTool(agent: Agent, use: ToolUse, update: Partial<ToolUse>) { this.change(agent.id, { tools: agent.tools.map((t) => (t.from === use.from && t.name === use.name ? { ...t, ...update } : t)) }); }
  removeTool(agent: Agent, use: ToolUse) {
    this.change(agent.id, { tools: agent.tools.filter((t) => t.from !== use.from || t.name !== use.name) });
    this.node = agentNode(agent.id);
  }
  /** 'at' is a place in the order. */
  link(from: Agent, to: string, how: Use, at = from.agents.length) {
    if (how !== 'step' && from.agents.some((a) => a.id === to)) return;
    this.change(from.id, { agents: from.agents.toSpliced(at, 0, { id: to, how }) });
  }
  unlink(from: Agent, at: number) { this.change(from.id, { agents: from.agents.filter((_, i) => i !== at) }); }
  async addAgent(from: Agent, wanted: string, how: Use, at?: number) {
    const agent = blank(this.freeName(wanted));
    if (!(await this.app.attempt(() => this.app.backend.saveAgent(agent)))) return;
    this.agents.push(agent);
    this.link(this.agents.find((a) => a.id === from.id)!, agent.id, how, at);
    this.node = agentNode(agent.id);
  }

  async start(request: Omit<RunRequest, 'agentId'>) {
    if (!this.open || this.busy) return;
    const agentId = this.open.id;
    if (!(await this.flush())) return;
    // A step that is done again starts a conversation of its own, so the old one stays as it was.
    const thread = request.from ? undefined : this.talk.at(-1)?.thread;
    if (request.from) this.newTalk();
    this.step = null;
    this.logs = true;
    await this.app.attempt(async () => {
      const run = await this.app.backend.startRun({ ...request, agentId, stepwise: this.stepwise, ...(thread ? { thread } : {}) });
      const now = await this.#caughtUp(run);
      if (this.root === agentId) this.talk.push(now);
    });
  }
  /** The first steps, or even the end, may have been told before the page knew of the run. */
  async #caughtUp(run: Run): Promise<Run> {
    let now = run;
    do now = (await this.app.backend.run(run.id)) ?? run;
    while (now.ended === null && this.runs.find((r) => r.id === run.id)?.ended);
    return now;
  }
  stop() { const run = this.talk.at(-1); if (run) void this.app.attempt(() => this.app.backend.stopRun(run.id)); }
  decide(run: string, step: string, decision: Decision) { return this.app.attempt(() => this.app.backend.decideStep(run, step, decision)); }
  /** Shows a step, and where in the graph it happened. */
  pick(id: string) {
    const step = [this.past, ...this.talk].flatMap((r) => r?.steps ?? []).find((s) => s.id === id);
    if (!step) return;
    this.step = id;
    this.node = nodeOf(step);
  }

  /** One agent of the graph alone, with a question of its own. */
  async tryAgent(id: string, input: string, images: string[] = []) {
    if (!(await this.flush())) return;
    await this.app.attempt(async () => {
      const run = await this.app.backend.startRun({ agentId: id, input, images });
      this.trial = await this.#caughtUp(run);
    });
  }
  async openPast({ id }: Pick<RunSummary, 'id'>) {
    this.step = null;
    await this.app.attempt(async () => { this.past = await this.app.backend.run(id); });
  }
  /** Shows an earlier run on the canvas, with its conversation. */
  async toEditor(run: Run) {
    await this.openTalk(run);
    this.view = 'editor';
    this.logs = true;
  }
  async repeat(run: Run) {
    this.newTalk();
    this.view = 'editor';
    const files = run.given.map((ref) => run.media[Number(ref.slice('media:'.length))] ?? '').map((f) => (/^(data|https?):/.test(f) ? f : `data:audio/wav;base64,${f}`));
    await this.start({ input: run.input, images: files.filter((f) => !f.startsWith('data:audio/')), audio: files.filter((f) => f.startsWith('data:audio/')) });
  }

  /** The agent and the tool that a part of the graph stands for. */
  partOf(node: string | null): { agent?: Agent; use?: ToolUse } {
    for (const agent of this.agents) {
      if (agentNode(agent.id) === node) return { agent };
      const use = agent.tools.find((t) => toolNode(agent.id, t) === node);
      if (use) return { agent, use };
    }
    return {};
  }
  /** Keeps the last result of a tool as its answer for tests, or lets it run again. */
  flipPin(node: string) {
    const { agent, use } = this.partOf(node);
    if (!agent || !use) return;
    const last = this.run?.steps.findLast((s) => s.kind === 'tool' && nodeOf(s) === node && s.state === 'done')?.output;
    this.changeTool(agent, use, { pinned: use.pinned === undefined ? String(last ?? '') : undefined });
  }
  isOff(node: string): boolean {
    const { agent, use } = this.partOf(node);
    if (use) return use.off ?? false;
    const links = this.agents.flatMap((a) => a.agents).filter((l) => l.id === agent?.id);
    return links.length > 0 && links.every((l) => l.off);
  }
  /** Off means that it stays on the canvas and is not used. */
  flip(node: string) {
    const { agent, use } = this.partOf(node);
    if (agent && use) return this.changeTool(agent, use, { off: use.off ? undefined : true });
    if (!agent || agent.id === this.root) return;
    const off = this.isOff(node) ? undefined : true;
    for (const user of this.agents) if (user.agents.some((l) => l.id === agent.id)) this.change(user.id, { agents: user.agents.map((l) => (l.id === agent.id ? { ...l, off } : l)) });
  }
  /** A copy next to it, used in the same way. */
  async duplicate(id: string) {
    const agent = this.agents.find((a) => a.id === id);
    if (!agent) return;
    const copy: Agent = { ...($state.snapshot(agent) as Agent), id: crypto.randomUUID(), name: this.freeName(agent.name), notes: (agent.notes ?? []).map((n) => ({ ...n })), place: {}, updated: Date.now() };
    if (!(await this.app.attempt(() => this.app.backend.saveAgent(copy)))) return;
    this.app.toasts.tell(strings.toasts.agentCopied(copy.name));
    this.agents.push(copy);
    if (id === this.root) return this.show(copy.id);
    const user = this.agents.find((a) => a.agents.some((l) => l.id === id));
    const link = user?.agents.find((l) => l.id === id);
    if (user && link) this.link(user, copy.id, link.how, user.agents.indexOf(link) + 1);
    this.node = agentNode(copy.id);
  }

  addNote(at: { x: number; y: number }) {
    if (!this.open) return;
    const note: Note = { id: crypto.randomUUID(), x: Math.round(at.x), y: Math.round(at.y), width: 240, height: 160, text: '' };
    this.change(this.open.id, { notes: [...(this.open.notes ?? []), note] });
    this.node = noteNode(note.id);
  }
  changeNote(id: string, update: Partial<Note>) { if (this.open) this.change(this.open.id, { notes: (this.open.notes ?? []).map((n) => (n.id === id ? { ...n, ...update } : n)) }); }
  async forgetRun(id: string) {
    if (!(await this.app.attempt(() => this.app.backend.removeRun(id)))) return;
    this.runs = this.runs.filter((r) => r.id !== id);
    this.talk = this.talk.filter((r) => r.id !== id);
    if (this.past?.id === id) this.past = null;
  }
  async forget(thread: string) {
    const ids = this.runs.filter((r) => r.thread === thread).map((r) => r.id);
    await this.app.attempt(async () => { for (const id of ids) await this.app.backend.removeRun(id); });
    this.runs = this.runs.filter((r) => r.thread !== thread);
    if (this.talk.at(-1)?.thread === thread) this.newTalk();
  }
}
