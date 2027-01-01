import type { App } from './app.svelte.ts';
import type { TASKS } from './samples.ts';
import type { Task, TaskIssue, TaskRun, TaskState } from './backend/types.ts';
import { addressesIn, dayOf, dueBetween, momentOf, nextAfter, runsOn, timeOf, written } from './tasks.ts';
import { fitOf } from './format.ts';
import { strings } from './strings.ts';

/** One line of a day: a run that was or is, or one that is planned. */
export interface Entry { key: string; at: number; task: string; name: string; state: TaskState | 'planned'; run?: TaskRun }

/** The page Tasks: what is planned, what ran, and the task that is open or being written. */
export class Planner {
  tasks = $state.raw<Task[]>([]);
  runs = $state.raw<TaskRun[]>([]);
  known = $state(false);
  month = $state({ year: new Date().getFullYear(), month: new Date().getMonth() });
  /** The day that is open. Empty shows the month. */
  day = $state('');
  /** What has the whole page instead of the calendar: a task by its id, or a run. 'back' leads from the run to its task, where it was opened. */
  opened = $state<{ task: string; run?: string; back?: boolean } | null>(null);
  /** The form. It stays when one goes to another page. */
  draft = $state<Task | null>(null);
  writing = $state(false);
  /** The form before the model improved it. */
  #back = $state.raw<Task[]>([]);
  #time = '';
  /** Counts the forms, so that an answer of the model only gets into the one it was asked from. */
  #form = 0;
  now = $state(Date.now());

  constructor(readonly app: App) {}
  task = $derived(this.tasks.find((t) => t.id === this.opened?.task) ?? null);
  run = $derived(this.runs.find((r) => r.id === this.opened?.run) ?? null);
  asking = $derived(this.runs.filter((r) => r.state === 'asks').length);
  canUndo = $derived(this.#back.length > 0);

  on(day: string): Entry[] {
    const [from, to] = [momentOf(day, '00:00') - 1, momentOf(day, '23:59') + 59_999];
    const ran = this.runs.filter((r) => r.due > from && r.due <= to).map((r): Entry => ({ key: r.id, at: r.due, task: r.task, name: r.name, state: r.state, run: r }));
    const planned = to < this.now ? [] : this.tasks.filter((t) => t.on && runsOn(t.time, day)).flatMap((t) => dueBetween(t.time, Math.max(from, this.now), to).map((at): Entry => ({ key: `${t.id} ${at}`, at, task: t.id, name: t.name, state: 'planned' }))).filter((p) => !ran.some((r) => r.task === p.task && r.at === p.at && !r.run?.byHand));
    return [...ran, ...planned].sort((a, b) => a.at - b.at);
  }
  /** Each task of a day once, at its time, however often it ran. What goes on comes first, then what is still to come: a run by hand in the afternoon does not tick off the one of the evening. */
  tasksOn(day: string): Entry[] {
    const all = this.on(day);
    return [...new Set(all.map((e) => e.task))].map((id): Entry => {
      const mine = all.filter((e) => e.task === id);
      const task = this.tasks.find((t) => t.id === id);
      const last = mine.findLast((e) => ['waiting', 'running', 'asks'].includes(e.state)) ?? mine.find((e) => e.state === 'planned') ?? mine.at(-1)!;
      return { ...last, key: id, at: task && runsOn(task.time, day) ? momentOf(day, task.time.time) : mine[0]!.at, name: task?.name ?? last.name };
    }).sort((a, b) => a.at - b.at);
  }
  next(task: Task) { return task.on ? nextAfter(task.time, this.now) : null; }

  turn(by: number) { const d = new Date(this.month.year, this.month.month + by, 1); this.month = { year: d.getFullYear(), month: d.getMonth() }; }
  show(day: string) { const d = new Date(momentOf(day, '12:00')); this.month = { year: d.getFullYear(), month: d.getMonth() }; this.day = day; if (!this.draft) this.opened = null; }
  today() { this.show(dayOf(Date.now())); }

  /** An empty form for the open day, or that of a task. */
  begin(task?: Task, fresh = false) {
    this.#form++;
    this.writing = false;
    const soon = new Date(Date.now() + 3_600_000);
    const day = this.day && this.day >= dayOf(Date.now()) ? this.day : dayOf(soon);
    const model = this.app.model?.chats ? this.app.model.id : (this.app.models.find((m) => m.chats && this.app.status && fitOf(m.bytes, this.app.status.memoryTotal, this.app.status.ramTotal) === 'gpu') ?? this.app.models.find((m) => m.chats))?.id ?? '';
    this.draft = task ? { ...structuredClone($state.snapshot(task) as Task), prompt: written(task) } : { id: '', name: '', prompt: '', model, tools: [], skills: [], makes: 'document', thinks: false, time: { date: day, time: day === dayOf(soon) ? `${timeOf(+soon).slice(0, 2)}:00` : '08:00', repeat: 'once' }, late: 'run', on: true, created: 0, updated: 0 };
    if (!task && this.#kept && !fresh) this.draft = { ...this.#kept, time: { ...this.#kept.time, date: day } };
    this.#kept = null;
    this.#time = JSON.stringify($state.snapshot(this.draft.time));
    [this.opened, this.#back] = [task ? this.opened : null, []];
    void this.app.findTools();
  }
  /** The popup, filled in with a sample. */
  tryOne({ name, prompt, repeat, time, days }: (typeof TASKS)[number]) {
    this.begin(undefined, true);
    if (!this.draft) return;
    const at = { ...this.draft.time, repeat, time, ...(days ? { days } : {}) };
    // Its first day is the next one on which it can run, from the open day on.
    const from = this.day > dayOf(Date.now()) ? this.day : dayOf(Date.now());
    const next = nextAfter({ ...at, date: from }, Math.max(Date.now(), momentOf(from, '00:00') - 1));
    this.draft = { ...this.draft, name, prompt, time: { ...at, date: next === null ? at.date : dayOf(next) } };
  }
  /** A new task that was closed by mistake, such as with Esc. It is there again the next time. Cancel throws it away. */
  #kept: Task | null = null;
  close() { const now = this.draft && ($state.snapshot(this.draft) as Task); this.leave(); if (now && !now.id && (now.name.trim() || now.prompt.trim())) this.#kept = now; }
  leave() { this.#form++; this.writing = false; [this.draft, this.#back] = [null, []]; }
  async save() {
    const given = this.draft && ($state.snapshot(this.draft) as Task);
    if (!given) return;
    await this.app.attempt(async () => {
      const task = await this.app.backend.saveTask(given);
      this.leave();
      // A change leads back to where it was begun: the day, the task or its run.
      if (!given.id) this.opened = { task: task.id };
      this.app.toasts.tell(strings.tasks.saved(task.name));
    });
  }
  check(task: Task): Promise<TaskIssue[]> { return this.app.backend.checkTask(task); }

  /** The model changes the instructions as somebody asks. Without any it writes them, and fills in the name, the time and the tools that were said. */
  async write(words: string): Promise<boolean> {
    const before = this.draft && ($state.snapshot(this.draft) as Task);
    if (!before || !words.trim() || this.writing) return false;
    this.writing = true;
    const form = this.#form;
    const done = await this.app.attempt(async () => {
      const after = await this.app.backend.writeTask(words.trim(), before);
      // The form was closed meanwhile, and perhaps another task is open in it now.
      if (!this.draft || form !== this.#form) return false;
      const time = before.id || JSON.stringify(before.time) !== this.#time ? before.time : after.time;
      const gone = before.prompt.trim() ? [] : addressesIn(words).filter((a) => !after.prompt.includes(a));
      this.#back = [...this.#back, before];
      this.draft = { ...after, name: before.name.trim() ? before.name : after.name, time, prompt: before.prompt.trim() ? after.prompt : written({ ...after, prompt: [after.prompt, ...gone].join('\n') }) };
      return true;
    });
    if (form === this.#form) this.writing = false;
    return done === true;
  }
  undo() { const before = this.#back.at(-1); if (before) [this.draft, this.#back] = [before, this.#back.slice(0, -1)]; }
}
