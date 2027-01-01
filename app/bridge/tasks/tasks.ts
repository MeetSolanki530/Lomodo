import { randomUUID } from 'node:crypto';
import type { Agent, Run, RunEvent } from '../../src/lib/backend/agents.ts';
import type { Model, Task, TaskIssue, TaskRun, TaskStage } from '../../src/lib/backend/types.ts';
import { fitOf } from '../../src/lib/format.ts';
import { CONTEXTS, roomFor, shareOf } from '../../src/lib/room.ts';
import { LEAST_ANSWER, cleanName, dayOf, dueBetween, fileNameOf, momentOf, frameOf, longestIn, mostIn, nextAfter, timeOf, wishOf } from '../../src/lib/tasks.ts';
import { HARMLESS, labelOf, useOf } from '../../src/lib/tools.ts';
import { newAgent } from '../agents/check.ts';
import type { Runner } from '../agents/runner.ts';
import type { TaskBook } from './book.ts';

/**
 * Work at its time. One task after the other, never while the person needs the model, and nothing is lost when the PC was off.
 * Every question to a model and every tool stands in the runs of agents, as for an agent.
 */
const MINUTE = 60_000;
/** Later than this it counts as missed, because the PC was off or slept. */
const LATE = 10 * MINUTE;
/** So long after the start, the PC has other things to do. */
const SETTLES = 10 * MINUTE;
/** What was missed earlier than this is not done any more. */
const OLD = 7 * 86_400_000;
const RETRY = 5 * MINUTE;
const TRIES = 3;
/** A task that had no turn for so long asks. */
const PATIENCE = 3 * 60 * MINUTE;
const LONGEST = 60 * MINUTE;
/** Tokens for thinking, beside the answer. */
const THOUGHTS = 2048;
/** A task may open many pages, one after the other. */
const TURNS = 40;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const inMemory = (why: string) => /memory|no room/i.test(why);
const kilo = (tokens: number) => `${Math.round(tokens / 1024)}K`;
const lost = (why: string) => /didn’t answer|can’t be reached|fetch failed|ENOTFOUND|EAI_AGAIN|ECONN|not loaded|engine stopped|closed the connection/i.test(why);

export interface Deps {
  book: TaskBook;
  runner: Pick<Runner, 'start' | 'stop' | 'done' | 'info' | 'on'>;
  models(): Model[];
  memory(): { gpu: number; ram: number };
  /** The length that the person chose for the app. */
  context(): number;
  /** Starts with Windows. */
  starts(): boolean;
  skill(name: string): boolean;
  /** Why the model cannot be used now: a call, an answer, an image. Empty when it is free. */
  busy(): string;
  /** Loads the model with at least this context length, or throws the reason. */
  load(id: string, context: number): Promise<void>;
  place(): TaskRun['place'];
  /** The model that the person had before, and back to it. */
  before(): string | null;
  after(mine: string, before: string | null): Promise<void>;
  /** Puts the document into the library and gives its id. */
  keep(task: Task, run: TaskRun, name: string, text: string, model: string): string;
  /** Writes the log of a run into the folder of logs, in place of the one it had, and gives the name of the file. */
  log(run: TaskRun, name: string): string;
  dropLog(run: TaskRun): void;
  tell(title: string, text: string, tone?: 'plain' | 'error'): void;
  said(text: string, level?: 'info' | 'warn' | 'error'): void;
  changed(): void;
  /** Replaced in tests. */
  now?(): number;
}

interface Live { run: TaskRun; task: Task; control: AbortController; agentRun: string }

export class Tasks {
  /** The run at work, and what ends it. */
  #live: Live | null = null;
  #began: number;
  #last: number;
  #timer: ReturnType<typeof setInterval> | undefined;
  #closed = false;

  constructor(readonly deps: Deps) {
    this.#began = this.#last = this.#now();
    for (const run of deps.book.runs()) if (run.state === 'running') {
      // Only written down. The service is still being put together here, so nobody can be told yet.
      deps.book.saveRun({ ...run, state: 'asks', why: 'Lomodo was closed before this was done.', ended: this.#now(), doing: undefined });
    }
  }
  #now() { return this.deps.now?.() ?? Date.now(); }
  start(every = 15_000) { this.#timer = setInterval(() => void this.tick(), every); void this.tick(); }
  get working() { return this.#live !== null; }
  /** Something is planned, waits or is at work. Then closing the window does not end the app. One that runs once is off as soon as it begins. */
  get active() { return this.deps.book.tasks().some((t) => t.on) || this.deps.book.runs().some((r) => r.state === 'waiting' || r.state === 'running'); }
  /** The model in use belongs to a task now. */
  holds(id: string) { return this.#live && this.#live.run.began && this.#live.task.model !== id ? this.#live.task.name : ''; }
  #save(run: TaskRun) { if (this.#closed) return; this.deps.book.saveRun(run); this.deps.changed(); }
  #new(task: Task, due: number, more: Partial<TaskRun> = {}): TaskRun {
    const run: TaskRun = { id: `task_${randomUUID().replaceAll('-', '').slice(0, 20)}`, task: task.id, name: task.name, due, began: null, ended: null, state: 'waiting', tries: 0, model: this.#modelName(task), runs: [], notes: [], tokensIn: 0, tokensOut: 0, output: '', ...more };
    this.#save(run);
    return run;
  }
  /** What the model keeps in mind for this task. */
  #context(task: Task) { return Math.min(task.context ?? this.deps.context(), this.deps.models().find((m) => m.id === task.model)?.contextMax || Infinity); }
  #modelName(task: Task) { return this.deps.models().find((m) => m.id === task.model)?.name ?? ''; }

  /** Looks at the clock. Also right after the PC woke up, because no timer runs while it sleeps. */
  async tick() {
    const now = this.#now();
    // The PC slept: what it missed waits a little, as after a start.
    if (now - this.#last > 3 * MINUTE) this.#began = now;
    this.#last = now;
    const asks: string[] = [];
    for (const task of this.deps.book.tasks()) {
      if (!task.on) continue;
      // The clock of the PC was ahead for a while. Otherwise nothing would run until that day comes.
      if (this.deps.book.handled(task.id) > now) this.deps.book.setHandled(task.id, now);
      const due = dueBetween(task.time, Math.max(this.deps.book.handled(task.id), now - OLD), now);
      const at = due.at(-1);
      if (at === undefined) continue;
      this.deps.book.setHandled(task.id, now);
      if (task.time.repeat === 'once') this.deps.book.save({ ...task, on: false });
      const notes = due.length > 1 ? [`${due.length - 1} earlier ${due.length === 2 ? 'time was' : 'times were'} missed while the PC was off. This run stands for all of them.`] : [];
      // A question that nobody answered does not hold up the next times. The new run takes its place.
      for (const old of this.deps.book.runs()) if (old.task === task.id && old.state === 'asks') this.#save({ ...old, state: 'missed', ended: old.ended ?? now });
      if (this.deps.book.runs().some((r) => r.task === task.id && ['waiting', 'running'].includes(r.state))) { this.#new(task, at, { state: 'missed', why: 'The run before was not finished yet.', ended: now }); continue; }
      if (now - at <= LATE) { this.#new(task, at, { next: now, notes }); continue; }
      const off = `The PC was off or asleep at ${timeOf(at)}${dayOf(at) === dayOf(now) ? '' : ` on ${dayOf(at)}`}.`;
      if (task.late === 'skip') this.#new(task, at, { state: 'missed', why: off, late: true, ended: now, notes });
      else if (task.late === 'ask') { this.#new(task, at, { state: 'asks', why: off, late: true, notes }); asks.push(task.name); }
      else { const next = Math.max(now, this.#began + SETTLES); this.#new(task, at, { next, why: off, late: true, notes }); this.deps.tell(`${task.name} is late`, `${off} It starts at ${timeOf(next)}.`); }
    }
    if (asks.length) this.deps.tell(asks.length === 1 ? `Run ${asks[0]} now?` : `${asks.length} tasks wait for your answer`, 'The PC was off at their time. Open Lomodo to choose.');
    await this.#pump();
  }

  /** Writes down what the run does, in its order. The answer ends this stage. */
  #stage(live: Live, set: (change: Partial<TaskRun>) => void, kind: TaskStage['kind'], name: string, more: Partial<TaskStage> = {}) {
    const stage: TaskStage = { kind, name, began: this.#now(), ended: null, state: 'running', ...more };
    const all = live.run.process = [...live.run.process ?? [], stage];
    set({ process: all });
    return (change: Partial<TaskStage> = {}) => { Object.assign(stage, { ended: this.#now(), state: 'done' }, change); set({ process: [...live.run.process!] }); };
  }

  /** The next one in line, when nothing else is in the way. */
  async #pump() {
    if (this.#live || this.#closed) return;
    const now = this.#now();
    const line = this.deps.book.runs().filter((r) => r.state === 'waiting' && (r.next ?? 0) <= now).sort((a, b) => a.due - b.due);
    const run = line[0];
    if (!run) return;
    const task = this.deps.book.task(run.task);
    if (!task) return this.deps.book.removeRun(run.id);
    const busy = this.deps.busy();
    if (busy) {
      const since = Math.max(run.due, run.next ?? 0);
      if (now - since > PATIENCE) { this.#save({ ...run, state: 'asks', why: `${busy} It had no turn for three hours.` }); this.deps.tell(`Run ${task.name} now?`, 'The model was in use for three hours.'); } else if (run.why !== busy) this.#save({ ...run, why: busy });
      return;
    }
    const live = { run: { ...run, tries: run.tries + 1, why: undefined, next: undefined, process: [] }, task, control: new AbortController(), agentRun: '' };
    this.#live = live;
    try { await this.#work(live); } finally { this.#live = null; this.deps.changed(); }
    // One that waits already goes on at once.
    if (!this.#closed) await this.#pump();
  }

  async #work(live: Live) {
    const { deps } = this;
    const { task, run, control } = live;
    const set = (change: Partial<TaskRun>) => { Object.assign(run, change); this.#save({ ...run }); };
    const began = this.#now();
    const before = deps.before();
    const first = run.tries === 1;
    const limit = setTimeout(() => control.abort(new Error('It took longer than an hour and was stopped. Give it less to do, or choose a faster model.')), LONGEST);
    let loaded = false;
    try {
      const stop = (await this.check(task, true)).find((i) => i.level === 'stop');
      if (stop) throw new Error(stop.text);
      set({ state: 'running', began, doing: 'Loading the model' });
      if (first) deps.tell(`${task.name} started`, run.late ? 'Later than planned, because the PC was off.' : `With ${run.model}`);
      deps.said(`Task ${task.name} started${run.byHand ? ' by hand' : ''}`);
      const end = this.#stage(live, set, 'load', run.model);
      try { await deps.load(task.model, this.#context(task)); } catch (error) { end({ state: 'failed', detail: message(error) }); throw error; }
      loaded = true;
      control.signal.throwIfAborted();
      set({ place: deps.place() });
      end();
      const text = await this.#write(live, set);
      if (!text.trim()) throw new Error('The model gave no answer.');
      const file = `${fileNameOf(task, run.due)}.md`;
      const finish = task.makes === 'document' ? this.#stage(live, set, 'made', file) : null;
      const made = task.makes === 'document' ? deps.keep(task, run, file, text, run.model) : undefined;
      finish?.();
      set({ state: 'done', ended: this.#now(), output: text.slice(0, 20_000), doing: undefined, ...(made ? { made, file } : {}) });
      deps.said(`Task ${task.name} is done, ${Math.round((run.ended! - began) / 1000)} s`);
      deps.tell(`${task.name} is done`, made ? 'Its document is in the library.' : text.replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140));
    } catch (error) {
      for (const stage of run.process ?? []) if (!stage.ended) Object.assign(stage, { ended: this.#now(), state: 'failed' });
      const stopped = control.signal.aborted && !(control.signal.reason instanceof Error && /longer than an hour/.test(control.signal.reason.message));
      const why = control.signal.aborted && !stopped ? message(control.signal.reason) : message(error);
      if (this.#closed) return;
      if (stopped) set({ state: 'stopped', why: 'Stopped by you.', ended: this.#now(), doing: undefined });
      else if ((inMemory(why) || lost(why)) && run.tries < TRIES) {
        const next = this.#now() + RETRY;
        set({ state: 'waiting', next, why: `${why} It tries again at ${timeOf(next)}.`, doing: undefined });
        deps.said(`Task ${task.name}: ${why} It tries again.`, 'warn');
      } else if (inMemory(why)) {
        set({ state: 'asks', why, ended: this.#now(), doing: undefined });
        deps.tell(`${task.name} needs more memory`, 'Close other programs, then run it from the page Tasks.', 'error');
        deps.said(`Task ${task.name}: ${why}`, 'error');
      } else {
        set({ state: 'failed', why, ended: this.#now(), doing: undefined });
        deps.tell(`${task.name} failed`, why.slice(0, 200), 'error');
        deps.said(`Task ${task.name}: ${why}`, 'error');
      }
    } finally {
      clearTimeout(limit);
      if (!this.#closed && run.ended) try { set({ log: deps.log({ ...run }, `${fileNameOf(task, run.due)} log.md`) }); } catch (error) { deps.said(`The log of ${task.name} could not be saved: ${message(error)}`, 'warn'); }
      if (loaded && !this.#closed) await deps.after(task.model, before).catch(() => {});
    }
  }

  /** The work itself. Only the instructions say what it is, and what comes out. */
  async #write(live: Live, set: (change: Partial<TaskRun>) => void): Promise<string> {
    const { task, run } = live;
    const date = new Date(run.due).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + `, and it is ${timeOf(this.#now())}`;
    // A single skill is given to the model with the task, and is not opened by a tool.
    if (task.skills.length === 1) this.#stage(live, set, 'skill', task.skills[0]!)();
    set({ doing: 'Writing' });
    const text = (await this.#ask(live, frameOf(task, date, this.#context(task)), wishOf(task), set)).trim();
    const used = (run.process ?? []).filter((s) => s.kind === 'tool');
    if (task.tools.length && !used.length) set({ notes: [...run.notes, 'The model used none of its tools, so nothing in the answer was looked up.'] });
    if (used.length && used.every((s) => s.state === 'failed')) set({ notes: [...run.notes, 'None of the tools worked, so what stands in the answer was not looked up.'] });
    return /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/.exec(text)?.[1] ?? text;
  }

  /** One agent that is not saved. Its tools run without asking, because the person agreed when they saved the task. */
  async #ask(live: Live, instructions: string, input: string, set: (change: Partial<TaskRun>) => void): Promise<string> {
    const { task, run, control } = live;
    const { tools, skills } = task;
    control.signal.throwIfAborted();
    const agent: Agent = newAgent({ id: `task:${task.id}`, name: task.name, instructions, model: task.model, effort: task.thinks ? '' : 'off', maxTurns: TURNS, /* A small model else makes up the weather, instead of looking it up. */ mustUse: tools.length > 0, tools: [...tools.map((key) => ({ ...useOf(key), ask: false })), ...skills.map((name) => ({ from: 'skill', name, ask: false, free: true }))] });
    // Values in braces belong to agents. In a task they are only words.
    const started = this.deps.runner.start({ agentId: agent.id, input, values: {} }, { agent: { ...agent, instructions: instructions.replaceAll('{', '(').replaceAll('}', ')') }, remind: true, longest: longestIn(this.#context(task), task.maxTokens) + (task.thinks ? THOUGHTS : 0) });
    live.agentRun = started.id;
    set({ runs: [...run.runs, started.id] });
    const stop = () => this.deps.runner.stop(started.id);
    control.signal.addEventListener('abort', stop, { once: true });
    const open = new Map<string, (change?: Partial<TaskStage>) => void>();
    const doing = run.doing ?? '';
    const off = this.deps.runner.on((event: RunEvent) => {
      if (event.type !== 'step' || event.run !== started.id || !['model', 'tool'].includes(event.step.kind)) return;
      const { step } = event;
      if (!open.has(step.id)) {
        const key = `${step.from}/${step.name}`;
        // A skill is opened by a tool of its own, which has the name of the skill in its input.
        const skill = step.from === 'skill' || /skill/.test(step.name);
        open.set(step.id, this.#stage(live, set, step.kind === 'model' ? 'model' : skill ? 'skill' : 'tool', step.kind === 'model' ? doing : skill ? String((step.input as { name?: string; skill?: string } | null)?.name ?? (step.input as { skill?: string } | null)?.skill ?? skills[0] ?? step.name) : key, { at: { run: started.id, step: step.id } }));
        if (step.kind === 'tool') set({ doing: `Using ${labelOf(key)}` }); else if (run.doing !== doing) set({ doing });
      }
      if (step.ended) open.get(step.id)!({ state: step.state === 'done' ? 'done' : 'failed', ...(step.error ? { detail: step.error } : {}) });
    });
    let ended: Run;
    try { ended = await this.deps.runner.done(started.id); } finally { off(); control.signal.removeEventListener('abort', stop); }
    set({ tokensIn: run.tokensIn + ended.tokensIn, tokensOut: run.tokensOut + ended.tokensOut });
    control.signal.throwIfAborted();
    if (/memory of the model is full|context (size|length)/i.test(ended.error ?? '')) throw new Error(`What the model read and wrote was more than the ${kilo(this.#context(task))} tokens of its context. Edit the task and choose a longer context, or give it less to do.`);
    if (ended.state !== 'done') throw new Error(ended.error ?? 'The model ended without an answer.');
    if (ended.full) set({ notes: [...run.notes, 'The context was nearly full, so the model stopped looking things up and wrote with what it had. A longer context lets it read more.'] });
    if (ended.cut) set({ notes: [...run.notes, 'The answer reached its max tokens and ends early. Edit the task to allow more.'] });
    return ended.output;
  }

  /** What stands in the way. 'now' is before a run, when its time no longer matters. */
  async check(task: Task, now = false): Promise<TaskIssue[]> {
    const issues: TaskIssue[] = [];
    const stop = (about: TaskIssue['about'], text: string) => issues.push({ level: 'stop', about, text });
    const warn = (about: TaskIssue['about'], text: string) => issues.push({ level: 'warn', about, text });
    if (!task.name.trim()) stop('name', 'Give the task a name.');
    if (!task.prompt.trim()) stop('prompt', 'Write what the model should do.');
    const model = this.deps.models().find((m) => m.id === task.model);
    const { gpu, ram } = this.deps.memory();
    const context = this.#context(task);
    const where = task.context ? 'here' : 'here, or for the whole app in the bar at the bottom';
    if (!task.model) stop('model', 'Choose the model that does it.');
    else if (!model) stop('model', 'The model of this task is no longer on this PC. Choose another one.');
    else if (!model.chats) stop('model', `${model.name} doesn’t write texts. Choose a chat model.`);
    else {
      const fit = fitOf(model.bytes, gpu, ram, roomFor(model, context));
      const shorter = [...CONTEXTS].reverse().find((n) => n < context && fitOf(model.bytes, gpu, ram, roomFor(model, n)) !== 'none');
      if (fit === 'none') stop(shorter ? 'context' : 'model', `${model.name} needs more memory than this PC has${shorter ? ` with a context of ${kilo(context)}. With ${kilo(shorter)} it fits` : ''}.`);
      else if (shareOf(model, { memoryTotal: gpu }, context).ram) warn('model', gpu ? `${model.name} doesn’t fit on the GPU as a whole, so a run takes longer.` : `${model.name} runs on the CPU, so a run takes longer.`);
      if (task.maxTokens !== undefined && !(Number.isInteger(task.maxTokens) && task.maxTokens >= LEAST_ANSWER && task.maxTokens <= mostIn(context))) stop('context', `Max tokens can go from ${LEAST_ANSWER} to ${mostIn(context).toLocaleString('en')} with this context, because the model needs the rest for reading.`);
      if (model.contextMax && model.contextMax < 4096) stop('context', `${model.name} can only keep ${model.contextMax} tokens in mind, which is too little for a task.`);
    }
    if (task.tools.length) {
      if (context < 4096) stop('context', `The context is too short for tools. Choose 8K or more ${where}.`);
      else if (context < 8192) warn('context', `A context of 8K or more gives better results with tools. Choose it ${where}.`);
    }
    for (const key of task.tools) {
      const use = useOf(key);
      try { await this.deps.runner.info(use); } catch (error) { stop('tools', `${labelOf(key)}: ${message(error)}`); }
    }
    for (const name of task.skills) if (!this.deps.skill(name)) stop('tools', `The skill ${name} is switched off or no longer there.`);
    const free = task.tools.filter((key) => !HARMLESS.includes(key) && ['own/run_command', 'own/write_file'].includes(key) || key.startsWith('mcp'));
    if (free.length && !now) warn('tools', `${free.map(labelOf).join(', ')} can change things on this PC or elsewhere, and will run without asking.`);
    if (!now) {
      if (Number.isNaN(momentOf(task.time.date, task.time.time))) stop('time', 'Choose a day and a time.');
      else if (task.on && nextAfter(task.time, this.#now()) === null) stop('time', 'This time has passed already. Choose a later one.');
      if (!this.deps.starts()) warn('start', 'Lomodo must be running at that time. Let it start with Windows, so that nothing is missed.');
    }
    return issues;
  }

  async save(given: Task): Promise<Task> {
    const now = this.#now();
    const old = this.deps.book.task(given.id);
    const task: Task = { ...given, id: given.id || randomUUID(), name: given.name.trim().slice(0, 80), prompt: given.prompt.trim(), created: old?.created ?? now, updated: now };
    const stop = (await this.check(task)).find((i) => i.level === 'stop');
    if (stop) throw new Error(stop.text);
    // With another time, or switched on again, only what comes from now on counts.
    const fresh = !old || !old.on || JSON.stringify(old.time) !== JSON.stringify(task.time);
    this.deps.book.save(task, fresh ? now : undefined);
    if (!task.on) for (const r of this.deps.book.runs()) if (r.task === task.id && r.state === 'waiting' && !r.byHand) this.deps.book.removeRun(r.id);
    this.deps.changed();
    return task;
  }
  remove(id: string) {
    // One that is done only still gives its model back.
    if (this.#live?.task.id === id && !this.#live.run.ended) throw new Error('This task is running now. Stop it first.');
    for (const run of this.deps.book.runs()) if (run.task === id) this.deps.dropLog(run);
    this.deps.book.remove(id);
    this.deps.changed();
  }
  run(id: string): TaskRun {
    const task = this.deps.book.task(id);
    if (!task) throw new Error('This task no longer exists.');
    if (this.deps.book.runs().some((r) => r.task === id && ['waiting', 'running'].includes(r.state))) throw new Error('This task is already running or waits for its turn.');
    const run = this.#new(task, this.#now(), { byHand: true, next: this.#now() });
    void this.#pump();
    return run;
  }
  stop(id: string) {
    if (this.#live?.run.id === id) return this.#live.control.abort();
    const run = this.deps.book.run(id);
    if (run?.state === 'waiting') this.#save({ ...run, state: 'stopped', why: 'Stopped by you.', ended: this.#now() });
  }
  answer(id: string, now: boolean) {
    const run = this.deps.book.run(id);
    if (run?.state !== 'asks') return;
    if (now) { this.#save({ ...run, state: 'waiting', next: this.#now(), tries: 0, why: undefined, ended: null }); void this.#pump(); } else this.#save({ ...run, state: 'missed', ended: this.#now() });
  }
  removeRun(id: string) { if (this.#live?.run.id === id && !this.#live.run.ended) throw new Error('This run is still going on. Stop it first.'); const run = this.deps.book.run(id); if (run) this.deps.dropLog(run); this.deps.book.removeRun(id); this.deps.changed(); }
  rename(id: string, what: 'file' | 'log', given: string, document: (made: string, name: string) => void) {
    const run = this.deps.book.run(id);
    const name = cleanName(given.replace(/\.md$/i, ''));
    if (!run || !name) throw new Error('Write a name for the file.');
    if (what === 'file' && run.made) document(run.made, `${name}.md`);
    this.#save({ ...run, [what]: what === 'log' ? this.deps.log(run, `${name}.md`) : `${name}.md` });
  }
  /** Everything that a run did, to read or to send to somebody who helps. */
  logOf(id: string, parts: (Run | null)[]): { name: string; text: string } {
    const run = this.deps.book.run(id);
    if (!run) throw new Error('This run no longer exists.');
    const took = (from: number, to: number | null) => (to ? `${((to - from) / 1000).toFixed(1)} s` : 'not finished');
    const shown = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    const fence = (value: unknown) => `\`\`\`\`\n${shown(value).slice(0, 60_000)}\n\`\`\`\``;
    const steps = parts.flatMap((p) => p?.steps ?? []);
    const stages = (run.process ?? []).map((s, i) => {
      const step = steps.find((x) => x.id === s.at?.step);
      const input = step && (step.kind === 'model' ? (step.input as { messages: unknown }).messages : step.input);
      return [`## ${i + 1}. ${{ load: 'Loaded', model: 'Model', tool: 'Tool', skill: 'Skill', made: 'Made the document' }[s.kind]} ${s.kind === 'tool' ? labelOf(s.name) : s.name}`.trim(), `${timeOf(s.began)}, ${took(s.began, s.ended)}, ${s.state}`,
        ...(s.detail ? [s.detail] : []), ...(step ? ['What it got:', fence(input), 'What came back:', fence(step.error ?? step.output)] : [])].join('\n\n');
    });
    return { name: run.log ?? `${cleanName(run.name)} ${dayOf(run.due)} log.md`, text: [`# ${run.name}, ${dayOf(run.due)} ${timeOf(run.due)}`, `State: ${run.state}${run.why ? ` (${run.why})` : ''}\nModel: ${run.model}\nTime: ${run.began ? took(run.began, run.ended) : 'not started'}\nTokens: ${run.tokensIn} read, ${run.tokensOut} written${run.file ? `\nDocument: ${run.file}` : ''}`.replaceAll('\n', '  \n'), ...(run.notes.length ? [run.notes.map((n) => `- ${n}`).join('\n')] : []), ...stages].join('\n\n') };
  }
  /** Also called when the program ends after it was closed already. */
  close() { if (this.#closed) return; this.#closed = true; clearInterval(this.#timer); this.#live?.control.abort(); this.deps.book.close(); }
}
