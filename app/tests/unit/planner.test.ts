import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App } from '../../src/lib/app.svelte.ts';
import type { Task, TaskRun } from '../../src/lib/backend/types.ts';
import { Planner } from '../../src/lib/planner.svelte.ts';

const at = (time: string) => new Date(`2030-01-01T${time}`).getTime();
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(at('18:00')); });
afterEach(() => { vi.useRealTimers(); });

it('does not tick off the run of the evening when one was started by hand in the afternoon', () => {
  const planner = new Planner({} as App);
  planner.now = at('18:00');
  planner.tasks = [{ id: 'a', name: 'Word', on: true, time: { date: '2030-01-01', time: '21:00', repeat: 'daily' } } as Task];
  const run = (time: string, state: TaskRun['state']) => ({ id: time, task: 'a', name: 'Word', due: at(time), state }) as TaskRun;
  planner.runs = [run('17:55', 'done')];
  expect(planner.tasksOn('2030-01-01')).toMatchObject([{ state: 'planned', at: at('21:00') }]);
  planner.runs = [run('17:55', 'running')];
  expect(planner.tasksOn('2030-01-01')).toMatchObject([{ state: 'running' }]);
  planner.now = at('22:00');
  planner.runs = [run('17:55', 'failed'), run('21:00', 'done')];
  expect(planner.tasksOn('2030-01-01')).toMatchObject([{ state: 'done', at: at('21:00') }]);
});

it('drops what the model wrote for a form that was closed meanwhile', async () => {
  vi.useRealTimers();
  const task = (id: string, prompt: string) => ({ id, name: id, prompt, model: 'm', tools: [], skills: [], makes: 'answer', thinks: false, on: true, time: { date: '2030-01-01', time: '21:00', repeat: 'daily' } }) as unknown as Task;
  let answer!: (t: Task) => void;
  const app = { models: [], findTools: () => {}, attempt: async (work: () => Promise<unknown>) => work(), backend: { writeTask: () => new Promise<Task>((done) => { answer = done; }) } } as unknown as App;
  const planner = new Planner(app);
  planner.begin(task('first', 'Old'));
  const first = planner.write('shorter');
  planner.leave();
  planner.begin(task('second', 'Mine'));
  expect(planner.writing).toBe(false);
  answer(task('first', 'New'));
  expect(await first).toBe(false);
  expect(planner.draft).toMatchObject({ id: 'second', prompt: 'Mine' });
  const second = planner.write('shorter');
  answer(task('second', 'Better'));
  expect([await second, planner.draft?.prompt, planner.writing]).toEqual([true, 'Better', false]);
});
