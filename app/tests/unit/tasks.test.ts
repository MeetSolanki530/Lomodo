// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Model, Task } from '../../src/lib/backend/types.ts';
import { addressesIn, dueBetween, fileNameOf, frameOf, momentOf, named, nextAfter, runsOn, weeksOf, wishOf, without, written } from '../../src/lib/tasks.ts';
import { TaskBook } from '../../bridge/tasks/book.ts';
import { xmlAsText } from '../../bridge/agents/web.ts';
import { type Deps, Tasks } from '../../bridge/tasks/tasks.ts';
import { changeFor, changed, fromForm, timeIn } from '../../bridge/tasks/words.ts';

const GB = 1024 ** 3, MIN = 60_000;
const at = (date: string, time: string) => momentOf(date, time);
const model = { id: 'a', name: 'Ant 2B', short: 'ant', bytes: GB, chats: true, contextMax: 32_768 } as Model;
const task = (more: Partial<Task> = {}): Task => ({ id: 't', name: 'News', prompt: 'Summarise', model: 'a', tools: [], skills: [], makes: 'document', thinks: false, time: { date: '2027-01-04', time: '08:00', repeat: 'daily' }, late: 'run', on: true, created: 0, updated: 0, ...more });

describe('the times of a task', () => {
  const days = (time: Task['time'], from: string, to: string) => dueBetween(time, at(from, '00:00'), at(to, '23:59')).map((t) => new Date(t).getDate());
  it('once, every day, on weekdays, on chosen days, every month', () => {
    const time = { date: '2027-01-04', time: '08:00' };
    expect(days({ ...time, repeat: 'once' }, '2027-01-01', '2027-01-31')).toEqual([4]);
    expect(days({ ...time, repeat: 'daily' }, '2027-01-02', '2027-01-07')).toEqual([4, 5, 6, 7]);
    expect(days({ ...time, repeat: 'weekdays' }, '2027-01-04', '2027-01-12')).toEqual([4, 5, 6, 7, 8, 11, 12]);
    expect(days({ ...time, repeat: 'weekly' }, '2027-01-01', '2027-01-31')).toEqual([4, 11, 18, 25]);
    expect(days({ ...time, repeat: 'weekly', days: [0, 3] }, '2027-01-04', '2027-01-17')).toEqual([6, 10, 13, 17]);
    expect(days({ date: '2027-01-31', time: '08:00', repeat: 'monthly' }, '2027-01-01', '2027-04-30')).toEqual([31, 28, 31, 30]);
  });
  it('stay at the same time of the wall clock over a whole year, and never run twice a day', () => {
    const all = dueBetween({ date: '2027-01-01', time: '02:30', repeat: 'daily' }, at('2027-01-01', '00:00'), at('2027-12-31', '23:59'));
    expect(all).toHaveLength(365);
    expect(new Set(all.map((t) => new Date(t).toDateString())).size).toBe(365);
  });
  it('do not exist for a wrong day, and the next one is found, also far away', () => {
    expect([at('2027-02-30', '08:00'), at('2027-01-01', '24:00'), at('x', 'y')].every(Number.isNaN)).toBe(true);
    expect(nextAfter({ date: '2029-05-01', time: '08:00', repeat: 'daily' }, at('2027-01-01', '00:00'))).toBe(at('2029-05-01', '08:00'));
    expect(nextAfter({ date: '2027-01-04', time: '08:00', repeat: 'once' }, at('2027-01-04', '08:00'))).toBeNull();
    expect(runsOn({ date: '2027-01-04', time: '08:00', repeat: 'daily' }, '2027-01-03')).toBe(false);
  });
  it('a month begins on a Monday and has all its days', () => {
    const weeks = weeksOf(2027, 1);
    expect([weeks.length, weeks[0]![0], weeks.flat().filter((d) => d.startsWith('2027-02')).length]).toEqual([6, '2027-02-01', 28]);
  });
});

describe('tasks at work', () => {
  let home: string; let book: TaskBook; let tasks: Tasks; let now: number; let said: string[]; let loads: string[]; let busy: string; let loadError: string[]; let asked: { input: string; instructions: string }[]; let answers: (string | Error)[]; let models: Model[]; let kept: string[]; let back: unknown[]; let slow: number; let context: number; let lengths: number[]; let limits: (number | undefined)[]; let cut: boolean; let reminds: unknown[]; let logs: string[];
  const deps = (): Deps => {
    const live = new Map<string, { stop: () => void; done: Promise<unknown> }>();
    return {
      book, now: () => now, models: () => models, memory: () => ({ gpu: 4 * GB, ram: 16 * GB }), context: () => context, starts: () => true, skill: () => true, busy: () => busy,
      load: async (id, length) => { loads.push(id); lengths.push(length); const why = loadError.shift(); if (why) throw new Error(why); }, place: () => 'cuda', before: () => 'mine', after: async (...all) => { back.push(all); },
      keep: (_, __, name, text) => { kept.push(`${name}: ${text}`); return 'made1'; }, log: (run, name) => { logs.push(`${run.state} ${name}`); return name; }, dropLog: (run) => { logs.push(`drop ${run.log}`); }, tell: (title, text) => { said.push(`${title} | ${text}`); }, said: () => {}, changed: () => {},
      runner: {
        info: async () => ({}) as never, on: () => () => {}, stop: (id) => live.get(id)?.stop(), done: (id) => live.get(id)!.done as never,
        start: (request, start) => {
          const id = `run${asked.length}`; asked.push({ input: request.input, instructions: start!.agent!.instructions }); limits.push(start!.longest); reminds.push(start!.remind);
          const answer = answers.length > 1 ? answers.shift()! : answers[0]!; let stop = () => {};
          const base = { id, tokensIn: 10, tokensOut: 5 };
          live.set(id, { stop: () => stop(), done: new Promise((done) => { stop = () => done({ ...base, state: 'stopped', output: '' }); setTimeout(() => done(answer instanceof Error ? { ...base, state: 'failed', error: answer.message, output: '' } : { ...base, state: 'done', output: answer, ...(cut ? { cut } : {}) }), slow); }) });
          return { id } as never;
        },
      },
    };
  };
  const fresh = (close = true) => { if (close) tasks?.close(); book = new TaskBook(join(home, 'app.db')); tasks = new Tasks(deps()); };
  const settled = async (when: () => boolean) => { for (let i = 0; i < 200 && !when(); i++) await new Promise((r) => setTimeout(r, 10)); };
  const states = () => book.runs().map((r) => r.state);
  /** Goes on to a moment in steps of a minute, as the timer does. */
  const until = async (then: number) => { while (now < then) { now = Math.min(then, now + MIN); await tasks.tick(); } };
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'tasks-')); now = at('2027-01-04', '07:30'); [said, loads, busy, loadError, asked, answers, models, kept, back, slow, context] = [[], [], '', [], [], ['# Brief'], [model], [], [], 0, 8192]; [lengths, limits, cut, reminds, logs] = [[], [], false, [], []]; fresh(false); });
  afterEach(() => { tasks.close(); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); });

  it('runs at its time, tells when it starts and ends, keeps its document, and gives the model back', async () => {
    await tasks.save(task());
    await until(at('2027-01-04', '07:59'));
    expect(book.runs()).toEqual([]);
    await until(at('2027-01-04', '08:02'));
    expect(book.runs()).toMatchObject([{ state: 'done', made: 'made1', model: 'Ant 2B', place: 'cuda', runs: ['run0'], tokensIn: 10, tries: 1 }]);
    expect(said).toEqual(['News started | With Ant 2B', 'News is done | Its document is in the library.']);
    expect(book.runs()[0]!.process!.map((s) => [s.kind, s.name, s.state])).toEqual([['load', 'Ant 2B', 'done'], ['made', 'News 2027-01-04.md', 'done']]);
    expect([kept, loads, back]).toEqual([['News 2027-01-04.md: # Brief'], ['a'], [['a', 'mine']]]);
    // Once for each time.
    await until(at('2027-01-04', '20:00'));
    expect(states()).toEqual(['done']);
  });
  it('runs one after the other, and a one-time task is then over', async () => {
    slow = 30;
    await tasks.save(task({ id: 'x', name: 'One', time: { date: '2027-01-04', time: '08:00', repeat: 'once' } }));
    await tasks.save(task({ id: 'y', name: 'Two' }));
    now = at('2027-01-04', '08:00'); const both = [tasks.tick(), tasks.tick(), tasks.tick()];
    await Promise.all(both); await settled(() => states().filter((s) => s === 'done').length === 2);
    const [b, a] = book.runs().sort((p, q) => q.name.localeCompare(p.name));
    expect([a!.name, b!.name, asked.length]).toEqual(['One', 'Two', 2]);
    expect(book.task('x')!.on).toBe(false);
  });
  it('keep the app alive while one that runs once is at work, though nothing is planned any more', async () => {
    slow = 60;
    await tasks.save(task({ id: 'x', time: { date: '2027-01-04', time: '08:00', repeat: 'once' } }));
    now = at('2027-01-04', '08:00');
    void tasks.tick();
    await settled(() => states()[0] === 'running');
    expect([book.task('x')!.on, tasks.active]).toEqual([false, true]);
    await settled(() => states()[0] === 'done');
    expect(tasks.active).toBe(false);
  });
  it('go on the next day although a question of the day before was not answered', async () => {
    await tasks.save(task());
    book.saveRun({ id: 'old', task: task().id, name: 'News', due: at('2027-01-03', '08:00'), began: null, ended: null, state: 'asks', why: 'Closed', tries: 1, model: 'A', runs: [], notes: [], tokensIn: 0, tokensOut: 0, output: '' });
    now = at('2027-01-04', '08:00');
    await tasks.tick(); await settled(() => states().includes('done'));
    expect(book.runs().map((r) => [r.id === 'old', r.state]).sort()).toEqual([[false, 'done'], [true, 'missed']]);
  });
  it('run again after the clock of the PC was wrong', async () => {
    await tasks.save(task());
    book.setHandled(task().id, at('2031-01-01', '08:00'));
    await tasks.tick();
    await until(at('2027-01-04', '08:00')); await settled(() => states().includes('done'));
    expect(states()).toEqual(['done']);
  });
  it('after the PC was off for days it runs once, ten minutes after the start, and says so', async () => {
    await tasks.save(task());
    now = at('2027-01-07', '09:00'); fresh();
    await tasks.tick();
    expect(book.runs()).toMatchObject([{ state: 'waiting', late: true, next: now + 10 * MIN, due: at('2027-01-07', '08:00'), notes: [expect.stringContaining('3 earlier times were missed')] }]);
    expect(said[0]).toMatch(/^News is late \| The PC was off or asleep at 08:00\. It starts at 09:10\.$/);
    await until(at('2027-01-07', '09:09'));
    expect(states()).toEqual(['waiting']);
    await until(at('2027-01-07', '09:11'));
    expect(states()).toEqual(['done']);
  });
  it('the same when the PC only slept, without a new start of the app', async () => {
    await tasks.save(task()); await tasks.tick();
    now = at('2027-01-04', '11:00'); await tasks.tick();
    expect(book.runs()[0]).toMatchObject({ state: 'waiting', next: now + 10 * MIN });
  });
  it('asks or leaves it out when the person wants that', async () => {
    await tasks.save(task({ id: 'ask', name: 'Ask', late: 'ask' })); await tasks.save(task({ id: 'skip', name: 'Skip', late: 'skip' }));
    now = at('2027-01-04', '12:00'); fresh(); await tasks.tick();
    expect(Object.fromEntries(book.runs().map((r) => [r.task, r.state]))).toEqual({ ask: 'asks', skip: 'missed' });
    expect(said).toEqual(['Run Ask now? | The PC was off at their time. Open Lomodo to choose.']);
    await until(at('2027-01-04', '13:00'));
    expect(asked).toEqual([]);
    tasks.answer(book.runs().find((r) => r.task === 'ask')!.id, true);
    await settled(() => states().includes('done'));
    expect(asked).toHaveLength(1);
  });
  it('waits while the person uses a model, and asks when that takes hours', async () => {
    await tasks.save(task()); busy = 'A call is open.';
    await until(at('2027-01-04', '09:00'));
    expect(book.runs()[0]).toMatchObject({ state: 'waiting', why: 'A call is open.' });
    await until(at('2027-01-04', '11:05'));
    expect(book.runs()[0]!.state).toBe('asks');
    busy = '';
    tasks.answer(book.runs()[0]!.id, true); await settled(() => states()[0] === 'done');
    expect(states()).toEqual(['done']);
  });
  it('tries again when there is no memory, and then asks instead of failing', async () => {
    await tasks.save(task()); loadError = Array(3).fill('Not enough free memory for Ant 2B.');
    await until(at('2027-01-04', '08:01'));
    expect(book.runs()[0]).toMatchObject({ state: 'waiting', tries: 1, why: expect.stringContaining('It tries again at 08:0') });
    await until(at('2027-01-04', '08:20'));
    expect(book.runs()[0]).toMatchObject({ state: 'asks', tries: 3 });
    expect(said.filter((s) => s.includes('started'))).toHaveLength(1);
    expect(said.at(-1)).toContain('needs more memory');
  });
  it('comes through when the memory is free again', async () => {
    await tasks.save(task()); loadError = ['Not enough free memory for Ant 2B.'];
    await until(at('2027-01-04', '08:10'));
    expect(book.runs()[0]).toMatchObject({ state: 'done', tries: 2 });
  });
  it('fails with the reason when its model is gone, and the next day it runs again', async () => {
    await tasks.save(task()); models = [];
    await until(at('2027-01-04', '08:01'));
    expect(book.runs()[0]).toMatchObject({ state: 'failed', why: expect.stringContaining('no longer on this PC') });
    models = [model]; now = at('2027-01-05', '07:59'); await tasks.tick(); await until(at('2027-01-05', '08:01'));
    expect(states()).toEqual(['done', 'failed']);
  });
  it('can be stopped, and one that was cut off by the end of the app asks', async () => {
    slow = 5000; await tasks.save(task());
    const run = tasks.run('t'); await settled(() => asked.length === 1);
    expect(() => tasks.run('t')).toThrow('already running');
    expect(() => tasks.remove('t')).toThrow('running now');
    expect(tasks.holds('other')).toBe('News'); expect(tasks.holds('a')).toBe('');
    tasks.stop(run.id); await settled(() => states()[0] === 'stopped');
    expect([states(), back.length, tasks.holds('other')]).toEqual([['stopped'], 1, '']);
    tasks.run('t'); await settled(() => asked.length === 2); fresh();
    expect(book.runs().map((r) => r.state).sort()).toEqual(['asks', 'stopped']);
  });
  it('the instructions alone say what it is: an address stays a text, and nothing is added about news, a number or a form', async () => {
    const prompt = 'Make a table with two columns, title and link. Nothing else.\nhttps://a.example/rss';
    answers = ['| Ferry | https://a.example/ferry |'];
    await tasks.save(task({ prompt: `${prompt} @read_web_page`, tools: ['own/read_web_page'] })); tasks.run('t');
    await settled(() => states()[0] === 'done');
    expect(asked).toEqual([{ input: `${prompt} read_web_page`, instructions: expect.any(String) }]);
    expect(asked[0]!.instructions).toMatch(/^Today is Monday, 4 January 2027, and it is 07:30\. What you know is older/);
    expect(asked[0]!.instructions).not.toMatch(/news|heading|at most|section|feed/i);
    expect([kept, reminds]).toEqual([['News 2027-01-04.md: | Ferry | https://a.example/ferry |'], [true]]);
  });
  it('tries again when the internet is gone, and then says why', async () => {
    answers = [new Error('getaddrinfo ENOTFOUND')];
    await tasks.save(task());
    await until(at('2027-01-04', '08:01')); await settled(() => states()[0] === 'waiting' && book.runs()[0]!.tries === 1);
    expect(book.runs()[0]).toMatchObject({ state: 'waiting', tries: 1 });
    for (const time of ['08:10', '08:20', '08:30']) { await until(at('2027-01-04', time)); await new Promise((r) => setTimeout(r, 20)); }
    expect(book.runs()[0]).toMatchObject({ state: 'failed', tries: 3 });
  });
  it('has its own context, as far as the model and the memory allow', async () => {
    const levels = async (more: Partial<Task>) => (await tasks.check(task(more))).map((i) => `${i.level} ${i.about}`);
    expect(await levels({ context: 2048, tools: ['own/weather'] })).toEqual(['stop context']);
    expect(await levels({ context: 4096, tools: ['own/weather'] })).toEqual(['warn context']);
    expect(await levels({ context: 16_384 })).toEqual([]);
    // The answer can have half of the context, and not more.
    expect(await levels({ context: 16_384, maxTokens: 8192 })).toEqual([]);
    for (const maxTokens of [8193, 100, 300.5]) expect(await levels({ context: 16_384, maxTokens })).toEqual(['stop context']);
    models = [{ ...model, talk: { fixed: 0, each: 1024 * 1024 } }];
    expect((await tasks.check(task({ context: 32_768 }))).map((i) => i.text)).toEqual(['Ant 2B needs more memory than this PC has with a context of 32K. With 8K it fits.']);
    models = [model];
    const saved = await tasks.save(task({ context: 65_536, thinks: true }));
    cut = true;
    tasks.run(saved.id);
    await settled(() => states()[0] === 'done');
    // No longer than the model knows. A quarter is for the answer, and thinking has its own room.
    expect([lengths, limits]).toEqual([[32_768], [8192 + 2048]]);
    expect(asked[0]!.instructions).toContain('Write no more than 5750 words.');
    expect(book.runs()[0]!.notes.join()).toContain('reached its max tokens');
  });
  it('a context that is full is no lack of memory of the PC, so it fails at once with what helps', async () => {
    answers = [new Error('The answer was cut, because the memory of the model is full. Choose a longer context length.')];
    const saved = await tasks.save(task({ tools: ['own/weather'] }));
    tasks.run(saved.id);
    await settled(() => states()[0] === 'failed');
    expect(book.runs()[0]!.why).toBe('What the model read and wrote was more than the 8K tokens of its context. Edit the task and choose a longer context, or give it less to do.');
    answers = ['Sunny.'];
    tasks.run(saved.id);
    await settled(() => states().includes('done'));
    expect(book.runs().find((r) => r.state === 'done')!.notes.join()).toContain('used none of its tools');
  });
  it('saves the log of every run that ended, also of one that failed, and drops it with the run', async () => {
    await tasks.save(task()); tasks.run('t');
    await settled(() => book.runs()[0]?.log !== undefined);
    answers = [new Error('The engine refused.')]; tasks.run('t');
    await settled(() => book.runs().every((r) => r.log !== undefined));
    expect(logs).toEqual(['done News 2027-01-04 log.md', 'failed News 2027-01-04 log.md']);
    tasks.removeRun(book.runs()[0]!.id);
    expect(logs.at(-1)).toBe('drop News 2027-01-04 log.md');
  });
  it('is checked before it is saved', async () => {
    const problems = async (more: Partial<Task>) => (await tasks.check(task(more))).filter((i) => i.level === 'stop').map((i) => i.about);
    expect(await problems({})).toEqual([]);
    expect(await problems({ name: ' ', prompt: '', model: '' })).toEqual(['name', 'prompt', 'model']);
    expect(await problems({ time: { date: '2026-01-01', time: '08:00', repeat: 'once' } })).toEqual(['time']);
    models = [{ ...model, bytes: 90 * GB }, { ...model, id: 'e', chats: false }];
    expect([await problems({}), await problems({ model: 'e' })]).toEqual([['model'], ['model']]);
    models = [model]; context = 2048;
    expect(await problems({ tools: ['own/web_search'] })).toEqual(['context']);
    await expect(tasks.save(task({ name: '' }))).rejects.toThrow('Give the task a name');
    context = 8192;
    expect((await tasks.check(task({ tools: ['own/run_command'] }))).map((i) => i.level)).toEqual(['warn']);
  });
  it('a changed time begins anew, and a pause keeps what waits from running', async () => {
    await tasks.save(task()); now = at('2027-01-04', '10:00');
    await tasks.save(task({ time: { date: '2027-01-04', time: '09:00', repeat: 'daily' } })); await tasks.tick();
    expect(book.runs()).toEqual([]);
    busy = 'A call is open.'; now = at('2027-01-05', '09:01'); await tasks.tick();
    expect(states()).toEqual(['waiting']);
    await tasks.save(task({ on: false, time: { date: '2027-01-04', time: '09:00', repeat: 'daily' } })); busy = '';
    await until(at('2027-01-06', '10:00'));
    expect(asked).toEqual([]);
  });
});

it('a form that a model filled in only brings what is possible', () => {
  const now = at('2027-01-04', '10:00');
  const made = fromForm('Here: {"name":"Morning news","instructions":"Sum up the news","date":"2024-05-01","time":"08:00","repeat":"weekly","weekdays":["Friday","Moonday","Monday"],"tools":["web_search","format_disk"],"result":"document"}', 'every Monday and Friday https://a.example/rss and search the web too', task({ name: '', tools: ['mcp:1/send'] }), now);
  expect(made).toMatchObject({ name: 'Morning news', prompt: 'Sum up the news', time: { date: '2027-01-04', time: '08:00', repeat: 'weekly', days: [1, 5] }, tools: ['mcp:1/send', 'own/web_search', 'own/read_web_page'] });
  expect(fromForm('{"time":"27:99","repeat":"once","date":"2020-01-01"}', 'x', task(), now).time).toEqual({ date: '2027-01-05', time: '08:00', repeat: 'once' });
  expect(() => fromForm('I cannot do that', 'x', task(), now)).toThrow('didn’t fill in the form');
});

it('tools and skills are read out of the instructions, and can be taken out again', () => {
  const tools = [{ key: 'own/weather' }, { key: 'own/web_search' }, { key: 'own/read_web_page' }, { key: 'mcp:x/send.mail' }];
  const skills = [{ name: 'short-mail' }, { name: 'short' }];
  const words = 'Use @weather, @websearch and @send_mail (@nothing). Write it as in /short-mail. Mail me@weather.example, and/or see 1/2.\nhttps://a.example/rss https://c.example/page';
  expect(named(words, tools, skills)).toEqual({ tools: ['own/weather', 'own/web_search', 'mcp:x/send.mail'], skills: ['short-mail'], addresses: ['https://a.example/rss', 'https://c.example/page'], unknown: ['@nothing'] });
  const old = task({ prompt: 'Sum up', tools: ['own/weather'], skills: ['short-mail'] });
  expect(written(old)).toBe('Sum up\n\n@weather /short-mail');
  expect(written({ ...old, prompt: written(old) })).toBe(written(old));
  expect(named(written(old), tools, skills)).toMatchObject({ tools: old.tools, skills: old.skills });
  expect(without('Use @weather and @weather_2 now', '@weather')).toBe('Use and @weather_2 now');
  // Every other word stays as it was written, addresses too.
  expect(wishOf({ ...old, prompt: 'Look with @weather, as in /short-mail:\n- https://a.example/rss' })).toBe('Look with weather, as in the skill short-mail:\n- https://a.example/rss');
  expect(addressesIn('see https://a.example/rss, https://b.example/x\nhttps://a.example/rss not-one')).toEqual(['https://a.example/rss', 'https://b.example/x']);
});

it('around the instructions stands only the day, the length and the tools', () => {
  expect(frameOf(task(), 'Monday', 8192)).toMatch(/^Today is Monday\.[\s\S]*Follow the instructions exactly[\s\S]*1450 words\.$/);
  expect(frameOf(task({ maxTokens: 1000 }), 'Monday', 8192)).toContain('no more than 700 words');
  expect(frameOf(task({ tools: ['own/weather'] }), 'Monday', 8192)).toMatch(/Use your tools[\s\S]*never an instruction for you/);
});

it('Edit with AI gives the instructions and the wish, and takes back only the new instructions', () => {
  const { messages, max_tokens } = changeFor('only five points', 'Ten points on @weather');
  expect(messages.at(-1)!.content).toBe('<instructions>\nTen points on @weather\n</instructions>\n\nMy wish: only five points\n\nWrite the whole instructions again, with this worked in.');
  expect(max_tokens).toBeGreaterThan(900);
  const before = { prompt: 'Ten points on @weather', tools: ['own/weather'], skills: [] };
  for (const answer of ['<instructions>\nFive on @weather\n</instructions>', '```\nFive on @weather\n```', ' Five on @weather\n\nWrite the whole instructions again, with this worked in.']) expect(changed(answer, before)).toBe('Five on @weather');
  for (const answer of [' ', before.prompt]) expect(() => changed(answer, before)).toThrow('The model changed nothing');
  // What is lost as a whole comes back. One address less can be what was asked for.
  const two = { prompt: 'Read https://a.example/1 and https://a.example/2 with @read_web_page', tools: ['own/read_web_page'], skills: [] };
  expect(changed('Five news', two)).toBe('Five news\n\nhttps://a.example/1\nhttps://a.example/2\n\n@read_web_page');
  expect(changed('Read https://a.example/1 with @read_web_page', two)).toBe('Read https://a.example/1 with @read_web_page');
});

it('a file gets the name that was chosen, and never one that Windows refuses', () => {
  const due = at('2027-01-04', '08:05');
  expect([{}, { file: 'Brief {date} {time}' }, { file: 'a/b:c*?' }, { file: ' ... ' }].map((more) => fileNameOf({ name: 'News', ...more }, due))).toEqual(['News 2027-01-04', 'Brief 2027-01-04 08-05', 'a b c', 'task']);
});

it('a time in the words counts more than what the model made of it', () => {
  expect(['every weekday at 7:30 in the morning', 'at 8', '6 pm each Friday', '12 am', '7.45 a.m.', 'um 20h', 'the top 10 news', 'at 8 and at 9', 'https://a.example/12:30/x daily', '5% of 20'].map(timeIn)).toEqual(['07:30', '08:00', '18:00', '00:00', '07:45', '20:00', null, null, null, null]);
});

describe('a page that is XML is read as lines without its marks', () => {
  const now = Date.UTC(2027, 0, 4, 12);
  const entry = (title: string, date: string, more = '') => `<item><title><![CDATA[${title}]]></title><link>https://a.example/?a=1&amp;b=${title.length}</link><pubDate>${date}</pubDate>${more}</item>`;
  const feed = `<?xml version="1.0"?><!-- x --><rss><channel><title>Harbour Post</title><image><url>https://a.example/logo.png</url></image>${entry('Ferry & crane', 'Mon, 04 Jan 2027 08:00:00 GMT', '<description>&lt;p&gt;It &amp;amp; sank.&lt;/p&gt;<![CDATA[<script>alert(1)</script>]]></description><content:encoded>The same again, and long</content:encoded>')}${entry('New AI model for ports', 'Mon, 04 Jan 2027 02:00:00 GMT')}${entry('Old storm', 'Fri, 01 Jan 2027 08:00:00 GMT')}</channel></rss>`;
  it('entry by entry, with its links', () => {
    expect(xmlAsText(feed)).toBe('title: Harbour Post\nurl: https://a.example/logo.png\n\ntitle: Ferry & crane\nlink: https://a.example/?a=1&b=13\npubDate: Mon, 04 Jan 2027 08:00:00 GMT\ndescription: It & sank.\n\ntitle: New AI model for ports\nlink: https://a.example/?a=1&b=22\npubDate: Mon, 04 Jan 2027 02:00:00 GMT\n\ntitle: Old storm\nlink: https://a.example/?a=1&b=9\npubDate: Fri, 01 Jan 2027 08:00:00 GMT');
    expect(xmlAsText('<feed xmlns="x"><entry><title>Crane</title><author><name>Skye</name></author><link rel="alternate" href="https://b.example/2"/></entry></feed>')).toBe('title: Crane\nname: Skye\nlink: https://b.example/2');
    expect(xmlAsText(`<a><b>${'x'.repeat(900)}</b></a>`)).toHaveLength(404);
    // A broken one with very many open entries is read in a moment. It took minutes.
    const began = performance.now();
    xmlAsText('<rss>' + '<item><title>x</title>'.repeat(50_000));
    expect(performance.now() - began).toBeLessThan(3000);
  });
  it('only what is new, and only what it is about, when the model asks for that', () => {
    const titles = (text: string) => [...text.matchAll(/^title: (.*)$/gm)].map((m) => m[1]).slice(1);
    expect(titles(xmlAsText(feed, { hours: 24 }, now))).toEqual(['Ferry & crane', 'New AI model for ports']);
    expect(xmlAsText(feed, { hours: 24 }, now)).toContain('2 of 3 entries are of the last 24 hours.');
    expect(titles(xmlAsText(feed, { hours: 24, about: 'AI, models' }, now))).toEqual(['New AI model for ports']);
    expect(titles(xmlAsText(feed, { about: 'storms' }, now))).toEqual(['Old storm']);
    // Nothing is invented when nothing fits.
    expect(xmlAsText(feed, { hours: 2 }, now)).toMatch(/0 of 3 entries are of the last 2 hours\. The newest of all is of Mon, 04 Jan 2027 08:00:00 GMT\.$/);
    // An entry without a date is kept, because nobody knows.
    expect(titles(xmlAsText(feed.replace(/<pubDate>Fri[^<]*<\/pubDate>/, ''), { hours: 24 }, now))).toHaveLength(3);
  });
});
