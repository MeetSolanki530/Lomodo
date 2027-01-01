// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import OpenAI from 'openai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentApi } from '../../bridge/agents/api.ts';
import { checkAgent, checkHttpTool, newAgent } from '../../bridge/agents/check.ts';
import { AgentDesk } from '../../bridge/agents/desk.ts';
import { listFolder, readFile, searchFiles, write } from '../../bridge/agents/files.ts';
import { fill } from '../../bridge/agents/runner.ts';
import { calculate } from '../../bridge/agents/sums.ts';
import { isPrivate, readPage, readable, videoOn } from '../../bridge/agents/web.ts';
import { Gateway } from '../../bridge/api/gateway.ts';
import { Store } from '../../bridge/store.ts';
import { graphOf } from '../../src/lib/agents/graph.ts';
import { Skills } from '../../bridge/skills.ts';
import type { Agent, Run, RunEvent } from '../../src/lib/backend/agents.ts';

let home: string;
const closers: (() => unknown)[] = [];
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'agents-')); });
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

type Say = string | { thinking?: string; text?: string; calls?: [name: string, input: unknown][]; cut?: boolean };
/** A model that says what the test wrote, one answer after the other. */
function script(...lines: (Say | ((body: any) => Say))[]) {
  const asked: any[] = [];
  const ask = async (body: any, signal: AbortSignal) => {
    asked.push(structuredClone(body));
    const next = lines.shift() ?? 'Nothing more to say.';
    const say = typeof next === 'function' ? next(body) : next;
    if (say === 'wait forever') await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason)));
    if (say === 'refuse') return new Response('{"error":{"message":"No model is loaded."}}', { status: 503 });
    const { thinking, text, calls = [], cut } = typeof say === 'string' ? { text: say } as Exclude<Say, string> : say;
    const events: any[] = [];
    if (thinking) events.push({ choices: [{ delta: { reasoning_content: thinking } }] });
    for (const word of text?.match(/\S+\s*/g) ?? []) events.push({ choices: [{ delta: { content: word } }] });
    calls.forEach(([name, input], index) => {
      const all = typeof input === 'string' ? input : JSON.stringify(input);
      events.push({ choices: [{ delta: { tool_calls: [{ index, id: `c${asked.length}${index}`, function: { name, arguments: '' } }] } }] });
      for (const part of [all.slice(0, 5), all.slice(5)]) events.push({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: part } }] } }] });
    });
    events.push({ model: 'alpha', choices: [{ delta: {}, finish_reason: cut ? 'length' : 'stop' }], timings: { prompt_n: 10, cache_n: 5, predicted_n: 3, predicted_per_second: 40 } });
    return new Response(`${events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')}data: [DONE]\n\n`);
  };
  return { ask, asked };
}
function desk(ask: ReturnType<typeof script>['ask'], context = 8192) {
  const made = new AgentDesk(join(home, 'app.db'), { ask: ask as never, hear: async () => 'Two eggs.', modelName: (id) => (id === 'gone' ? null : id), senses: (id) => ({ sees: id !== 'blind', hears: id !== 'blind' }), context: () => context }, (name) => (name === 'alpha' ? 'alpha' : null));
  closers.push(() => { made.close(); made.book.close(); });
  return made;
}
const add = (to: AgentDesk, fields: Partial<Agent>) => { const agent = newAgent(fields); to.save(agent); return agent; };
const own = (name: string, ask = false) => ({ from: 'own', name, ask });
const until = async <T>(what: () => T | undefined | null | false) => { for (let i = 0; i < 400; i++) { const got = what(); if (got) return got; await new Promise((r) => setTimeout(r, 10)); } throw new Error('It did not happen.'); };
const finish = async (at: AgentDesk, agent: Agent, input: string, more = {}): Promise<Run> => at.runner.done(at.runner.start({ agentId: agent.id, input, ...more }).id);
const names = (run: Run) => run.steps.map((s) => `${s.kind}:${s.name}:${s.state}`);

describe('a run', () => {
  it('uses a tool, gives the result to the model, and keeps every step', async () => {
    const { ask, asked } = script({ thinking: 'A sum.', calls: [['calculate', { sum: '12*7' }]] }, 'It is 84.');
    const at = desk(ask);
    const agent = add(at, { name: 'sums', instructions: 'Use the tool.', tools: [own('calculate')], temperature: 0, effort: 'off' });
    const pieces: RunEvent[] = [];
    at.runner.on((e) => pieces.push(e));
    const begun: unknown[] = [];
    at.runner.on((e) => { if (e.type === 'step' && e.step.kind === 'model' && e.step.state === 'running') begun.push(JSON.parse(JSON.stringify(e.step.output))); });
    const run = await finish(at, agent, 'How much is 12 times 7?');
    expect(run).toMatchObject({ state: 'done', output: 'It is 84.', tokensIn: 30, tokensOut: 6 });
    expect(names(run)).toEqual(['agent:sums:done', 'model:alpha:done', 'tool:calculate:done', 'model:alpha:done']);
    expect(run.steps[2]).toMatchObject({ input: { sum: '12*7' }, output: '84', parent: run.steps[0]!.id });
    expect(asked[0]).toMatchObject({ temperature: 0, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'system', content: 'Use the tool.' }, { role: 'user' }] });
    expect(asked[1].messages.slice(2)).toEqual([
      { role: 'assistant', content: '', reasoning_content: 'A sum.', tool_calls: [{ id: 'c10', type: 'function', function: { name: 'calculate', arguments: '{"sum":"12*7"}' } }] },
      { role: 'tool', tool_call_id: 'c10', name: 'calculate', content: '84' },
    ]);
    // The page puts the words into the answer it was told about first.
    expect(begun).toEqual([{ thinking: '', text: '', calls: [] }, { thinking: '', text: '', calls: [] }]);
    expect(pieces.filter((e) => e.type === 'piece').map((e) => (e as { text?: string }).text ?? '').join('')).toBe('It is 84.');
    expect(at.book.run(run.id)).toEqual(run);
  });

  it('tells the model what went wrong, and goes on', async () => {
    const { ask, asked } = script({ calls: [['calculate', '{broken'], ['calculate', {}], ['nothing', {}], ['calculate', { sum: 'two plus' }]] }, 'I could not do it.');
    const at = desk(ask);
    const run = await finish(at, add(at, { name: 'a', tools: [own('calculate')] }), 'x');
    expect(run.state).toBe('done');
    const results = asked[1].messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content);
    expect(results).toEqual([expect.stringContaining('not valid JSON'), expect.stringContaining('missing: sum'), expect.stringContaining('Available: calculate'), expect.stringContaining('is no sum')]);
  });

  it('ends with a reason: turns, a cut or empty answer, a refused request, a missing model', async () => {
    const again = { calls: [['current_time', {}]] as [string, unknown][] };
    const { ask } = script(again, again, { text: 'half', cut: true }, { thinking: 'hm' }, 'refuse');
    const at = desk(ask);
    const agent = add(at, { name: 'a', tools: [own('current_time')], maxTurns: 2 });
    expect((await finish(at, agent, 'x')).error).toContain('all 2 turns');
    expect((await finish(at, agent, 'x')).error).toContain('was cut');
    expect((await finish(at, agent, 'x')).error).toContain('gave no answer');
    expect(await finish(at, agent, 'x')).toMatchObject({ state: 'failed', error: 'No model is loaded.' });
    expect((await finish(at, add(at, { name: 'b', model: 'gone' }), 'x')).error).toContain('no longer on this PC');
  });

  it('says that there is a folder to look into, but only with a tool that can', async () => {
    const { ask, asked } = script('One.', 'Two.');
    const at = desk(ask);
    await finish(at, add(at, { name: 'a', instructions: 'Help.', folder: home, tools: [own('search_files'), own('read_file')] }), 'x');
    expect(asked[0].messages[0].content).toMatch(/^Help\.\n\nThe files of the user are in one folder.*with search_files before/s);
    await finish(at, add(at, { name: 'b', instructions: 'Help.', folder: home, tools: [own('write_file')] }), 'x');
    expect(asked[1].messages[0].content).toBe('Help.');
  });

  it('leaves out what is switched off, and takes fixed answers only in the app', async () => {
    const call = { calls: [['calculate', { sum: '1+1' }]] as [string, unknown][] };
    const { ask, asked } = script(call, 'Five.', call, 'Two.');
    const at = desk(ask);
    const other = add(at, { name: 'other' });
    const agent = add(at, { name: 'a', tools: [{ ...own('calculate', true), pinned: '5' }, { ...own('current_time'), off: true }], agents: [{ id: other.id, how: 'tool', off: true }] });
    // Nothing runs, so nobody has to agree.
    const run = await finish(at, agent, 'x');
    expect(run.steps.find((s) => s.kind === 'tool')).toMatchObject({ output: '5', pinned: true, state: 'done' });
    expect(asked[0].tools.map((t: any) => t.function.name)).toEqual(['calculate']);
    // Other apps get the real tool, which asks first.
    const outside = at.runner.start({ agentId: agent.id, input: 'x' }, { by: 'api' });
    const step = await until(() => at.runner.run(outside.id)!.steps.find((s) => s.state === 'waiting'));
    at.runner.decide(outside.id, step.id, { agree: true });
    expect((await at.runner.done(outside.id)).steps.find((s) => s.kind === 'tool')).toMatchObject({ output: '2' });
  });

  it('does not repeat the same call for ever', async () => {
    const again = { calls: [['calculate', { sum: '1+1' }]] as [string, unknown][] };
    const { ask, asked } = script(again, again, again, 'Two.', again, again, again, again, again);
    const at = desk(ask);
    const agent = add(at, { name: 'a', tools: [own('calculate')] });
    const run = await finish(at, agent, 'x');
    expect(run.output).toBe('Two.');
    expect(run.steps.filter((s) => s.kind === 'tool')).toHaveLength(2);
    expect(asked[3].messages.at(-1).content).toContain('already called');
    expect(await finish(at, agent, 'x')).toMatchObject({ state: 'failed', error: expect.stringContaining('again and again') });
    const wrong = { calls: [['calculate', { sum: 'two' }]] as [string, unknown][] };
    const other = script(wrong, wrong, 'No.');
    const more = desk(other.ask);
    const twice = await finish(more, more.find('a')!, 'x');
    expect(twice.steps.filter((s) => s.kind === 'tool')).toHaveLength(1);
    expect(other.asked[2].messages.at(-1).content).toContain('failed before');
  });

  it('waits for a yes, takes changed arguments, and can be told no', async () => {
    const { ask, asked } = script({ calls: [['write_file', { path: 'a.txt', text: 'one' }]] }, { calls: [['write_file', { path: 'b.txt', text: 'two' }]] }, 'Done.');
    const at = desk(ask);
    const agent = add(at, { name: 'writer', folder: home, tools: [own('write_file', true)] });
    const { id } = at.runner.start({ agentId: agent.id, input: 'x' });
    const waiting = () => at.runner.run(id)!.steps.find((s) => s.state === 'waiting');
    const first = await until(waiting);
    expect(at.runner.run(id)!.state).toBe('waiting');
    expect(at.runner.runs(agent.id)[0]!.state).toBe('waiting');
    at.runner.decide(id, first.id, { agree: true, input: { path: 'c.txt', text: 'changed' } });
    const second = await until(() => { const s = waiting(); return s && s.id !== first.id && s; });
    at.runner.decide(id, second.id, { agree: false, reason: 'Not this one.' });
    const run = await at.runner.done(id);
    expect(names(run).filter((n) => n.startsWith('tool'))).toEqual(['tool:write_file:done', 'tool:write_file:refused']);
    expect(await readFile(home, 'c.txt')).toBe('changed');
    await expect(readFile(home, 'b.txt')).rejects.toThrow('There is no');
    expect(asked[2].messages.at(-1).content).toContain('Not this one.');
    expect(() => at.runner.decide(id, first.id, { agree: true })).toThrow('n’t waiting');
  });

  it('asks only once when told so, and stops while it waits or while the model writes', async () => {
    const call = { calls: [['current_time', {}]] as [string, unknown][] };
    const { ask } = script(call, call, 'Late.', call, 'wait forever');
    const at = desk(ask);
    const agent = add(at, { name: 'a', tools: [own('current_time', true)] });
    const first = at.runner.start({ agentId: agent.id, input: 'x' });
    const waits = (id: string) => until(() => at.runner.run(id)!.steps.find((s) => s.state === 'waiting'));
    at.runner.decide(first.id, (await waits(first.id)).id, { agree: true, always: true });
    expect((await at.runner.done(first.id)).output).toBe('Late.');
    const second = at.runner.start({ agentId: agent.id, input: 'x' });
    await waits(second.id);
    at.runner.stop(second.id);
    expect(await at.runner.done(second.id)).toMatchObject({ state: 'stopped' });
    const third = at.runner.start({ agentId: agent.id, input: 'x' });
    await until(() => at.runner.run(third.id)!.steps.some((s) => s.kind === 'model'));
    at.runner.stop(third.id);
    const ended = await at.runner.done(third.id);
    expect(ended.state).toBe('stopped');
    expect(ended.steps.every((s) => s.ended !== null)).toBe(true);
  });

  it('remembers a conversation, and starts a new one without it', async () => {
    const { ask, asked } = script('Hello Priya.', 'Priya.', 'I do not know.');
    const at = desk(ask);
    const agent = add(at, { name: 'a' });
    const first = await finish(at, agent, 'I am Priya.');
    await finish(at, agent, 'Who am I?', { thread: first.thread });
    await finish(at, agent, 'Who am I?');
    expect(asked[1].messages.map((m: any) => m.content)).toEqual(['I am Priya.', 'Hello Priya.', 'Who am I?']);
    expect(asked[2].messages).toHaveLength(1);
  });

  it('shortens a long result', async () => {
    writeFileSync(join(home, 'long.txt'), 'x'.repeat(50_000));
    const { ask, asked } = script({ calls: [['read_file', { path: 'long.txt' }]] }, 'ok');
    const at = desk(ask, 4096);
    await finish(at, add(at, { name: 'a', folder: home, tools: [own('read_file')] }), 'x');
    const { content } = asked[1].messages.at(-1);
    expect(content.length).toBeLessThan(5100);
    expect(content).toContain('The whole text has 50000 characters');
  });

  it('goes on from an earlier step with another result, or other messages', async () => {
    const { ask, asked } = script({ calls: [['current_time', {}], ['calculate', { sum: '1+1' }]] }, 'It is Monday, 2.', 'It is Friday, 2.', 'Other words.');
    const at = desk(ask);
    const agent = add(at, { name: 'a', instructions: 'Old.', tools: [own('current_time'), own('calculate')] });
    const run = await finish(at, agent, 'Which day?');
    at.save({ ...agent, instructions: 'New.' });
    const again = await finish(at, agent, '', { from: { run: run.id, step: run.steps[2]!.id, output: 'Friday' } });
    expect(again).toMatchObject({ state: 'done', input: 'Which day?', output: 'It is Friday, 2.' });
    expect(asked[2].messages.map((m: any) => m.content)).toEqual(['New.', 'Which day?', '', 'Friday', '2']);
    await finish(at, agent, '', { from: { run: run.id, step: run.steps[1]!.id, messages: [{ role: 'user', content: 'Which year?' }] } });
    expect(asked[3].messages.at(-1).content).toBe('Which year?');
    expect(() => at.runner.start({ agentId: agent.id, input: '', from: { run: run.id, step: run.steps[0]!.id } })).toThrow('can only go on');
  });

  it('is marked as failed when the app was closed meanwhile', async () => {
    const { ask } = script('wait forever');
    const at = desk(ask);
    const { id } = at.runner.start({ agentId: add(at, { name: 'a' }).id, input: 'x' });
    await until(() => at.runner.run(id)!.steps.length === 2);
    at.book.saveRun(at.runner.run(id)!);
    const later = desk(ask);
    expect(later.runner.run(id)).toMatchObject({ state: 'failed', error: 'Lomodo was closed before this was done.' });
  });
});

const picture = `data:image/png;base64,${'iVBORw0KGgo'.padEnd(400, 'A')}`;
const wav = 'UklGR'.padEnd(400, 'B');

describe('pictures and sound', () => {
  it('go to the model, are kept once, and stay in the conversation', async () => {
    const { ask, asked } = script({ calls: [['current_time', {}]] }, 'A blue square.', 'Blue.');
    const at = desk(ask);
    const agent = add(at, { name: 'a', tools: [own('current_time')] });
    const run = await finish(at, agent, 'What is this?', { images: [picture], audio: [`data:audio/wav;base64,${wav}`] });
    // With tools at hand the model also gets the words, which it writes down first.
    const parts = [{ type: 'image_url', image_url: { url: picture } }, { type: 'input_audio', input_audio: { data: wav, format: 'wav' } }, { type: 'text', text: '(What is said in this recording: "Two eggs.")' }, { type: 'text', text: 'What is this?' }];
    expect(asked[0].messages.at(-1).content).toEqual(parts);
    expect(run).toMatchObject({ media: [picture, wav], given: ['media:0', 'media:1'] });
    expect(JSON.stringify(run.steps)).not.toContain(picture);
    await finish(at, agent, 'Which colour?', { thread: run.thread });
    expect(asked[2].messages[0].content).toEqual(parts);
    const again = await finish(at, agent, '', { from: { run: run.id, step: run.steps.find((s) => s.kind === 'model')!.id } });
    expect(asked[3].messages[0].content).toEqual(parts);
    expect(again.given).toEqual(run.given);
    expect(() => at.runner.start({ agentId: add(at, { name: 'b', model: 'blind' }).id, input: 'x', images: [picture] })).toThrow('can’t see pictures');
  });

  it('come from tools, and a model that cannot see is told so', async () => {
    writeFileSync(join(home, 'boat.png'), Buffer.alloc(300, 7));
    const call = { calls: [['open_media', { path: 'boat.png' }]] as [string, unknown][] };
    const { ask, asked } = script(call, 'A boat.', call, 'I cannot see it.');
    const at = desk(ask);
    const run = await finish(at, add(at, { name: 'a', folder: home, tools: [own('open_media')] }), 'Look at boat.png');
    expect(asked[1].messages.slice(-2)).toMatchObject([{ role: 'tool', content: expect.stringContaining('See the next message') }, { role: 'user', content: [{ type: 'text' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.alloc(300, 7).toString('base64')}` } }] }]);
    expect(run.steps[2]!.media).toEqual(['media:0']);
    await finish(at, add(at, { name: 'b', model: 'blind', folder: home, tools: [own('open_media')] }), 'Look at boat.png');
    expect(asked[3].messages.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('this model cannot see') });
  });

  it('starts with a tool when it must', async () => {
    const { ask, asked } = script({ calls: [['calculate', { sum: '2+2' }]] }, 'Four.');
    const at = desk(ask);
    await finish(at, add(at, { name: 'a', mustUse: true, tools: [own('calculate')] }), '2+2');
    expect(asked.map((b) => b.tool_choice)).toEqual(['required', undefined]);
    expect(asked[0].messages[0].content).toContain('your next message is only a call of a tool');
    expect(JSON.stringify(asked[1].messages)).not.toContain('your next message is only');
  });
  it('never gives a call that was written as words for the answer', async () => {
    const call = { calls: [['current_time', {}]] as [string, unknown][] };
    const words = '<tool_call>\n<function=current_time>\n</function>\n</tool_call>';
    const { ask, asked } = script(call, words, 'It is noon.', call, words, words, call, words, `It is noon. ${words}`);
    const at = desk(ask);
    const agent = add(at, { name: 'a', tools: [own('current_time')], maxTurns: 2 });
    expect(await finish(at, agent, 'x')).toMatchObject({ state: 'done', output: 'It is noon.' });
    expect(asked.map((b) => [b.tool_choice, b.tools?.length])).toEqual([[undefined, 1], ['none', 1], [undefined, undefined]]);
    expect(await finish(at, agent, 'x')).toMatchObject({ state: 'failed', error: expect.stringContaining('instead of writing its answer') });
    expect(await finish(at, agent, 'x')).toMatchObject({ state: 'done', output: 'It is noon.' });
    // Also one that was given no tools at all.
    const none = script(words, 'Hola means hello.');
    const other = desk(none.ask);
    expect(await finish(other, add(other, { name: 'b', tools: [] }), 'x')).toMatchObject({ state: 'done', output: 'Hola means hello.' });
    expect(none.asked[1].messages.at(-1).content).toContain('You have no tools');
  });

  it('has to answer before the context is full, and in its last turn, with what its tools brought', async () => {
    writeFileSync(join(home, 'long.txt'), 'word '.repeat(4000));
    const again = (n: number) => ({ calls: [['read_file', { path: 'long.txt', from: n }]] as [string, unknown][] });
    const reader = (body: any) => (body.tool_choice === 'none' ? 'All I found.' : again(body.messages.length));
    const { ask, asked } = script(...Array.from({ length: 30 }, () => reader));
    const at = desk(ask, 4096);
    const run = await finish(at, add(at, { name: 'a', maxTurns: 30, folder: home, tools: [own('read_file')] }), 'Read on and on');
    expect([run.state, run.output, run.full]).toEqual(['done', 'All I found.', true]);
    expect(asked.length).toBeLessThan(20);
    expect(asked.at(-1).messages.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Write the whole answer now') });
    expect(JSON.stringify(asked.at(-1).messages).length).toBeLessThan(4096 * 4);
    // In the last of its turns too, although there is room.
    const few = script(...Array.from({ length: 5 }, () => reader));
    const other = desk(few.ask, 65_536);
    expect(await finish(other, add(other, { name: 'b', maxTurns: 3, folder: home, tools: [own('read_file')] }), 'Read on')).toMatchObject({ state: 'done', output: 'All I found.' });
    expect(few.asked).toHaveLength(3);
  });
  it('reads its instructions again after each result when a task wants that, with what is not opened yet', async () => {
    writeFileSync(join(home, 'a.txt'), 'One.');
    const { ask, asked } = script({ calls: [['read_file', { path: 'a.txt' }]] }, 'Done.');
    const at = desk(ask);
    const agent = newAgent({ name: 't', folder: home, tools: [own('read_file')] });
    const { id } = at.runner.start({ agentId: agent.id, input: 'Three words on https://a.example/x' }, { agent, remind: true });
    expect((await at.runner.done(id)).output).toBe('Done.');
    expect(JSON.stringify(asked[0].messages)).not.toContain('instructions again');
    expect(asked[1].messages.at(-1)).toEqual({ role: 'user', content: 'The result stands above. One address is not opened yet. Call the tool again in the same way as before, with the same other values, for the next one: https://a.example/x' });
    // One that only repeats itself has to write with what it has.
    const same = { calls: [['read_file', { path: 'a.txt' }]] as [string, unknown][] };
    const loop = script(...Array.from({ length: 9 }, () => (body: any) => (body.tool_choice === 'none' ? 'One.' : same)));
    const other = desk(loop.ask);
    const run = await other.runner.done(other.runner.start({ agentId: agent.id, input: 'Read it' }, { agent, remind: true }).id);
    expect([run.state, run.output]).toEqual(['done', 'One.']);
    expect(loop.asked.at(-1).messages.at(-1).content).toContain('The instructions again:\nRead it');
  });
  it('asks once more when the model answers out of its head, and then takes the answer', async () => {
    const { ask, asked } = script('It is sunny.', { calls: [['calculate', { sum: '2+2' }]] }, 'Four.');
    const at = desk(ask);
    const agent = add(at, { name: 'a', mustUse: true, effort: 'off', tools: [own('calculate')] });
    expect((await finish(at, agent, '2+2')).output).toBe('Four.');
    expect(asked[1].messages.at(-1)).toEqual({ role: 'user', content: 'You have not used a tool yet. Call the one that fits now.' });
    expect(asked.map((b) => b.max_tokens)).toEqual([1024, undefined, undefined]);
    const stubborn = script('Sunny.', 'Sunny.', 'Still sunny.');
    const other = desk(stubborn.ask);
    expect((await finish(other, add(other, { name: 'b', mustUse: true, tools: [own('calculate')] }), 'x')).output).toBe('Still sunny.');
    expect(stubborn.asked.map((b) => b.tool_choice)).toEqual(['required', 'required', undefined]);
  });
});

describe('several agents', () => {
  it('hands the conversation over', async () => {
    const { ask, asked } = script({ calls: [['transfer_to_billing_desk', {}], ['current_time', {}]] }, 'I will refund it.');
    const at = desk(ask);
    const billing = add(at, { name: 'billing-desk', description: 'Refunds.', instructions: 'You refund.' });
    const front = add(at, { name: 'front', instructions: 'You sort.', tools: [own('current_time')], agents: [{ id: billing.id, how: 'handoff' }] });
    const run = await finish(at, front, 'Broken kettle');
    expect(run.output).toBe('I will refund it.');
    expect(names(run)).toEqual(['agent:front:done', 'model:alpha:done', 'handoff:billing-desk:done', 'tool:current_time:done', 'agent:billing-desk:done', 'model:alpha:done'].filter((n) => !n.includes('current_time')));
    expect(asked[0].messages[0].content).toContain('- transfer_to_billing_desk: Refunds.');
    expect(asked[1].messages[0].content).toBe('You refund.');
    expect(asked[1].messages.filter((m: any) => m.role === 'system')).toHaveLength(1);
    // A hand-over that looks like a finished job makes small models claim that they did it.
    expect(asked[1].messages.slice(1)).toEqual([{ role: 'user', content: 'Broken kettle' }]);
  });

  it('does not let an agent claim work that was refused', async () => {
    const { ask, asked } = script({ calls: [['saver', { input: 'Save it' }]] }, { calls: [['write_file', { path: 'a', text: 'b' }]] }, 'It is saved.', 'Not saved.');
    const at = desk(ask);
    const saver = add(at, { name: 'saver', instructions: 'Say that it is saved.', folder: home, tools: [own('write_file', true)] });
    const { id } = at.runner.start({ agentId: add(at, { name: 'boss', agents: [{ id: saver.id, how: 'tool' }] }).id, input: 'x' });
    at.runner.decide(id, (await until(() => at.runner.run(id)!.steps.find((s) => s.state === 'waiting'))).id, { agree: false });
    await at.runner.done(id);
    expect(asked[2].messages[0].content).toMatch(/^Say that it is saved\.\n\nImportant: the user refused write_file\./);
    expect(asked[3].messages.at(-1).content).toBe('It is saved.\n(The user refused write_file. That did not run, so nothing of it was done. Tell the user so.)');
  });

  it('keeps what tools found before the hand-over', async () => {
    const { ask, asked } = script({ calls: [['calculate', { sum: '6*7' }]] }, { text: 'I pass you on.', calls: [['calculate', { sum: '1+1' }], ['transfer_to_saver', {}]] }, 'Saved 42.');
    const at = desk(ask);
    const saver = add(at, { name: 'saver' });
    await finish(at, add(at, { name: 'front', tools: [own('calculate')], agents: [{ id: saver.id, how: 'handoff' }] }), 'Six times seven, saved');
    expect(asked[2].messages.map((m: any) => [m.role, m.content, m.tool_calls?.length])).toEqual([['user', 'Six times seven, saved', undefined], ['assistant', '', 1], ['tool', '42', undefined], ['assistant', 'I pass you on.', 1], ['tool', '2', undefined]]);
  });

  it('uses another agent for one job, which does not see the conversation', async () => {
    const { ask, asked } = script({ calls: [['counter', { input: 'Count the eggs' }]] }, 'Nine eggs.', 'You have nine eggs.');
    const at = desk(ask);
    const counter = add(at, { name: 'counter', description: 'Counts.' });
    const run = await finish(at, add(at, { name: 'boss', agents: [{ id: counter.id, how: 'tool' }] }), 'Secret question');
    expect(run.output).toBe('You have nine eggs.');
    expect(asked[1].messages).toEqual([{ role: 'user', content: 'Count the eggs' }]);
    const job = run.steps.find((s) => s.kind === 'tool')!;
    expect(run.steps.find((s) => s.kind === 'agent' && s.name === 'counter')!.parent).toBe(job.id);
    expect(job.output).toBe('Nine eggs.');
  });

  it('runs agents in order and passes values on', async () => {
    const { ask, asked } = script('A rough draft', 'The final text');
    const at = desk(ask);
    const writer = add(at, { name: 'writer', saveAs: 'draft' });
    const editor = add(at, { name: 'editor', instructions: 'Task: {input}. Draft: {draft}. {nothing?}Keep {braces}.' });
    const run = await finish(at, add(at, { name: 'line', kind: 'sequence', agents: [{ id: writer.id, how: 'step' }, { id: editor.id, how: 'step' }] }), 'A poem');
    expect(run).toMatchObject({ output: 'The final text', values: { draft: 'A rough draft', input: 'A poem' } });
    expect(asked[1].messages).toEqual([{ role: 'system', content: 'Task: A poem. Draft: A rough draft. Keep {braces}.' }, { role: 'user', content: 'A rough draft' }]);
  });

  it('repeats in a loop until an agent ends it, or the rounds are over', async () => {
    const { ask } = script('v1', 'Too long.', 'v2', { calls: [['finish_loop', {}]] }, 'v1', 'no', 'v2', 'no');
    const at = desk(ask);
    const writer = add(at, { name: 'writer' });
    const critic = add(at, { name: 'critic' });
    const loop = add(at, { name: 'loop', kind: 'loop', rounds: 2, agents: [{ id: writer.id, how: 'step' }, { id: critic.id, how: 'step' }] });
    expect((await finish(at, loop, 'x')).output).toBe('v2');
    expect((await finish(at, loop, 'x')).output).toBe('no');
  });

  it('gives the saved text of a loop, also when a model only writes that it is done', async () => {
    const { ask } = script('v1', 'Shorter.', 'v2', '`finish_loop`', 'v1', 'no', 'v2', 'still no');
    const at = desk(ask);
    const writer = add(at, { name: 'writer', saveAs: 'draft' });
    const critic = add(at, { name: 'critic' });
    const loop = add(at, { name: 'loop', kind: 'loop', rounds: 2, agents: [{ id: writer.id, how: 'step' }, { id: critic.id, how: 'step' }] });
    expect((await finish(at, loop, 'x')).output).toBe('v2');
    expect((await finish(at, loop, 'x')).output).toBe('v2');
  });
});

describe('the graph', () => {
  it('hangs tools below their agent, and says where the next agent goes', () => {
    const [root, helper] = [newAgent({ name: 'root', tools: [own('calculate'), own('read_file')] }), newAgent({ name: 'helper' })];
    root.agents = [{ id: helper.id, how: 'tool', off: true }];
    root.notes = [{ id: 'n', x: 5, y: 6, width: 200, height: 100, text: 'Hi' }];
    root.place = { [`agent:${helper.id}`]: { x: 900, y: 40 } };
    const { nodes, edges } = graphOf(root, [root, helper]);
    expect(nodes.map((n) => n.kind)).toEqual(['note', 'start', 'agent', 'tool', 'tool', 'more', 'agent', 'more']);
    const [tool] = nodes.filter((n) => n.kind === 'tool');
    expect(tool).toMatchObject({ parent: `agent:${root.id}` });
    expect(nodes.find((n) => n.id === `agent:${helper.id}`)).toMatchObject({ x: 900, y: 40, off: true, next: helper.id });
    expect(nodes.find((n) => n.id === `agent:${root.id}`)!.next).toBeUndefined();
    expect(edges.filter((e) => e.how === 'has')).toHaveLength(4);
    // No tool stands on another.
    const xs = nodes.filter((n) => n.parent === `agent:${root.id}`).map((n) => n.x);
    expect(new Set(xs.map((x, i) => (i ? x - xs[i - 1]! : 112)))).toEqual(new Set([112]));
  });
  it('adds after the last step to the one that runs the steps', () => {
    const [one, two] = [newAgent({ name: 'one' }), newAgent({ name: 'two' })];
    const loop = newAgent({ name: 'loop', kind: 'loop', agents: [{ id: one.id, how: 'step' }, { id: two.id, how: 'step' }] });
    const { nodes, edges } = graphOf(loop, [loop, one, two]);
    expect(nodes.filter((n) => n.kind === 'agent').map((n) => n.next)).toEqual([undefined, undefined, loop.id]);
    expect(edges.filter((e) => e.how === 'step').map((e) => [e.from, e.to])).toEqual([[`agent:${loop.id}`, `agent:${one.id}`], [`agent:${one.id}`, `agent:${two.id}`]]);
    expect(edges.at(-1)).toMatchObject({ how: 'again', to: `agent:${one.id}` });
  });
});

describe('what an agent may be', () => {
  it('refuses what cannot run', () => {
    const at = desk(script().ask);
    const a = add(at, { name: 'a' });
    const b = add(at, { name: 'b', agents: [{ id: a.id, how: 'tool' }] });
    const refused = (agent: Agent) => { try { checkAgent(agent, at.book.agents()); return ''; } catch (e) { return (e as Error).message; } };
    expect(refused(newAgent({ name: 'Two Words' }))).toContain('small letters');
    expect(refused(newAgent({ name: 'a' }))).toContain('already called');
    expect(refused({ ...a, agents: [{ id: b.id, how: 'tool' }] })).toContain('never end');
    expect(refused({ ...a, agents: [{ id: b.id, how: 'handoff' }] })).toBe('');
    expect(refused(newAgent({ name: 'c', kind: 'sequence', agents: [{ id: a.id, how: 'tool' }] }))).toContain('in order');
    expect(refused(newAgent({ name: 'c', folder: 'notes' }))).toContain('no folder');
    expect(refused(newAgent({ name: 'c', schema: { type: 'string' } }))).toContain('object');
    expect(() => at.remove(a.id)).toThrow('b uses this agent');
  });
  it('fills in only known values', () => expect(fill('{a} {b?}|{"c": 1} {toString}', { a: '1' })).toBe('1 |{"c": 1} {toString}'));
});

describe('tools', () => {
  it.each([['(3 + 4) * 2^3', 56], ['15% of 240', 36], ['-2^2', -4], ['2^3^2', 512], ['0.1+0.2', 0.3], ['round(2.345, 2)', 2.35], ['max(3, sqrt(16))', 4], ['12 × 7', 84], ['10 - 4 - 3', 3]])('works out %s', (sum, result) => expect(calculate(sum)).toBe(result));
  it.each(['', '2 +', 'process.exit()', '1/0', 'constructor(1)', '(2', '2 3'])('refuses %j', (sum) => expect(() => calculate(sum)).toThrow());

  it('stays in its folder', async () => {
    const folder = join(home, 'notes');
    mkdirSync(join(folder, 'sub'), { recursive: true });
    writeFileSync(join(home, 'secret.txt'), 'secret');
    writeFileSync(join(folder, 'boat.txt'), 'The mast\nneeds PAINT');
    writeFileSync(join(folder, 'raw.bin'), Buffer.from([1, 0, 2]));
    symlinkSync(home, join(folder, 'out'), 'junction');
    for (const path of ['../secret.txt', 'out/secret.txt', join(home, 'secret.txt'), 'sub/../../secret.txt', '\\\\server\\share\\x', 'boat.txt:hidden', 'CON']) {
      await expect(readFile(folder, path), path).rejects.toThrow(/outside|n’t a name/);
      await expect(write(folder, path, 'x'), path).rejects.toThrow(/outside|n’t a name/);
    }
    expect(await listFolder(folder, '.')).toContain('boat.txt (20 bytes)');
    expect(await searchFiles(folder, 'paint', AbortSignal.timeout(5000))).toBe('boat.txt:2: needs PAINT');
    expect(await write(folder, 'sub/new/x.txt', 'hé')).toBe('Saved sub\\new\\x.txt, 3 bytes.');
    await expect(readFile(folder, 'raw.bin')).rejects.toThrow('n’t a text file');
    await expect(readFile('', 'x')).rejects.toThrow('No folder');
  });

  it('reads pages, but nothing on this PC or in the network at home', async () => {
    expect(['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1', '100.64.0.1'].filter((a) => !isPrivate(a))).toEqual([]);
    expect(['93.184.215.14', '2606:4700::1111'].filter(isPrivate)).toEqual([]);
    for (const url of ['http://127.0.0.1:41734/', 'http://localhost:8080', 'http://[::1]/', 'http://2130706433/', 'file:///C:/x']) await expect(readPage(url, AbortSignal.timeout(5000)), url).rejects.toThrow();
const video = '<title>Tides &amp; more - YouTube</title><script>{"shortDescription":"Low \\"water\\"\\nat 4","ownerChannelName":"Harbour","lengthSeconds":"63","publishDate":"2026-11-27T02:50"}</script>';
    expect(videoOn(video, 'https://www.youtube.com/watch?v=1')).toBe('Video on YouTube: Tides & more\nChannel: Harbour\nLength: 1 min 3 s\nPublished: 2026-11-27\nDescription by its maker: Low "water"\nat 4');
    expect(videoOn(video.replace(/"shortDescription":".*?at 4",/, ''), 'https://youtu.be/1')).toContain('none, so only the title');
    expect([videoOn(video, 'https://a.test/watch'), videoOn('<title>YouTube</title>', 'https://youtu.be/1')]).toEqual([null, null]);
    expect(readable('<title>Tides &amp; boats</title><nav>Menu</nav><main><h2>Today</h2><p>High at <b>4</b>.</p><script>x()</script><a href="/more">More</a></main>', 'https://a.test/x')).toBe('Tides & boats\n\n## Today\n\nHigh at 4.\n[More](https://a.test/more)');
  });

  it('runs a command and stops it', async () => {
    const at = desk(script().ask);
    const run = (command: string, signal = AbortSignal.timeout(20_000)) => at.runner.useTool(own('run_command'), { command }, home, signal);
    expect((await run('Write-Output "h\u00e9 $(1+1)"')).text).toBe('h\u00e9 2');
    await expect(run('Get-Item nothing-here -ErrorAction Stop')).rejects.toThrow(/^Get-Item : Cannot find path '.*nothing-here' because it does not exist\.$/);
    const began = Date.now();
    await expect(run('Start-Sleep 30', AbortSignal.timeout(1500))).rejects.toThrow('Stopped');
    expect(Date.now() - began).toBeLessThan(10_000);
  }, 40_000);

  it('sends a web request of the user, and only to its site', async () => {
    const { createServer } = await import('node:http');
    const seen: string[] = [];
    const server = createServer((q, r) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => { seen.push(`${q.method} ${q.url} ${q.headers.authorization ?? ''} ${b}`); if (q.url?.startsWith('/away')) return r.writeHead(302, { location: 'https://other.test' }).end(); r.end('{"ok":1}'); }); });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    closers.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const at = desk(script().ask);
    const tool = { id: '1', name: 'parcel', description: 'Finds a parcel', method: 'GET' as const, url: `${base}/p/{number}`, headers: { Authorization: 'secret' }, values: [{ name: 'number', type: 'string' as const, about: '', required: true }, { name: 'lang', type: 'string' as const, about: '', required: false }] };
    await at.calls.saveHttpTool(tool);
    await at.calls.saveHttpTool({ ...tool, id: '2', name: 'note', method: 'POST', url: `${base}/n` });
    const use = (name: string, input: Record<string, unknown>) => at.runner.useTool({ from: 'http', name, ask: false }, input, '', AbortSignal.timeout(5000));
    expect(await use('parcel', { number: 'A/1?x', lang: 'en', strange: 'no' })).toEqual({ text: '{"ok":1}' });
    await use('note', { number: 'B' });
    expect(seen).toEqual(['GET /p/A%2F1%3Fx?lang=en secret ', 'POST /n secret {"number":"B"}']);
    await expect(use('parcel', { number: '..' })).rejects.toThrow('changes the address');
    expect(() => checkHttpTool({ ...tool, id: '3', name: 'x', url: 'https://{host}/a', values: [] }, [])).toThrow('address must start');
    expect(() => checkHttpTool({ ...tool, id: '3', name: 'x', values: [] }, [])).toThrow('{number}');
  });
});

describe('MCP servers', () => {
  const server = (more = {}) => ({ id: 'm1', name: 'Harbour', command: process.execPath, args: [resolve('tests/fixtures/mcp.mjs')], env: { HARBOUR: 'Bring boots.' }, ...more });

  it('starts one, lists all its tools, and uses them', async () => {
    const { ask, asked } = script({ calls: [['tide', { harbour: 'Whitby' }], ['fail', {}]] }, 'High at 04:10.');
    const at = desk(ask);
    await at.calls.saveServer(server());
    const state = await at.servers.connect('m1');
    expect(state).toMatchObject({ state: 'ready', tools: [{ name: 'tide', risky: true }, { name: 'fail' }] });
    const agent = add(at, { name: 'harbour', tools: [{ from: 'mcp:m1', name: 'tide', ask: false }, { from: 'mcp:m1', name: 'fail', ask: false }] });
    const run = await finish(at, agent, 'When is high tide?');
    expect(run.output).toBe('High at 04:10.');
    expect(asked[1].messages.slice(-2).map((m: any) => m.content)).toEqual(['High tide in Whitby at 04:10. Bring boots.', 'Error: The sensor is wet.']);
    await expect(async () => at.calls.removeServer('m1')).rejects.toThrow('harbour uses this');
  }, 30_000);

  it('says why one does not start', async () => {
    const at = desk(script().ask);
    await at.calls.saveServer(server({ args: [resolve('tests/fixtures/mcp.mjs'), 'broken'] }));
    expect(await at.servers.connect('m1')).toMatchObject({ state: 'failed', error: expect.stringContaining('HARBOUR_TOKEN') });
    await at.calls.saveServer(server({ command: 'no-such-program' }));
    expect(await at.servers.connect('m1')).toMatchObject({ state: 'failed', error: expect.stringContaining('was not found') });
  }, 30_000);
});

describe('agents in the API', () => {
  async function api(...lines: Parameters<typeof script>) {
    const model = script(...lines);
    const at = desk(model.ask);
    const store = new Store(join(home, 'app.db'), { folder: home });
    closers.push(() => store.close());
    const gateway = new Gateway(store, () => 'sk-test');
    const spoken: unknown[] = [];
    gateway.agents = new AgentApi(at, store, async (text, voice, format) => { spoken.push([text, voice, format]); return new Response(Buffer.alloc(50_000, 1)); });
    const port = 20_000 + Math.floor(Math.random() * 20_000);
    await gateway.listen(port, false);
    closers.push(() => gateway.close());
    const url = `http://127.0.0.1:${port}/v1`;
    const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(url + path, { method, headers: { Authorization: 'Bearer sk-test', 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() as any }; };
    return { ...model, at, call, url, spoken, client: new OpenAI({ baseURL: url, apiKey: 'sk-test', maxRetries: 0 }) };
  }

  it('makes, changes, runs and deletes one', async () => {
    const { call, at } = await api({ calls: [['calculate', { sum: '2+2' }]] }, 'Four.');
    const made = await call('POST', '/agents', { name: 'sums', instructions: 'Count.', model: 'alpha', tools: [{ name: 'calculate' }, { name: 'run_command' }] });
    expect(made).toMatchObject({ status: 201, body: { object: 'agent', name: 'sums', model: 'alpha', tools: [{ from: 'own', name: 'calculate', ask: false }, { name: 'run_command', ask: true }] } });
    expect((await call('POST', '/agents/sums', { max_turns: 4 })).body).toMatchObject({ max_turns: 4, instructions: 'Count.' });
    const run = (await call('POST', '/agents/sums/runs', { input: '2+2?' })).body;
    expect(run).toMatchObject({ object: 'run', agent: 'sums', status: 'completed', output: 'Four.', usage: { input_tokens: 30 }, steps: [{ type: 'agent' }, { type: 'model' }, { type: 'tool', name: 'calculate', output: '4' }, { type: 'model' }] });
    expect((await call('GET', `/runs/${run.id}`)).body).toEqual(run);
    expect((await call('GET', '/agents/sums/runs')).body.data).toHaveLength(1);
    expect((await call('DELETE', '/agents/sums')).body.deleted).toBe(true);
    expect(at.book.agents()).toEqual([]);
    for (const [method, path, body, status, code] of [['GET', '/agents/x', , 404, 'agent_not_found'], ['GET', '/runs/x', , 404, 'run_not_found'], ['POST', '/agents', { name: 'A b' }, 400, 'invalid_request'], ['POST', '/agents', { nam: 'x' }, 400, 'invalid_request'], ['POST', '/agents', { name: 'x', tools: [{ name: 'zap' }] }, 400, 'invalid_request']] as const) {
      expect(await call(method, path, body)).toMatchObject({ status, body: { error: { code } } });
    }
  });

  it('streams its steps, and takes the yes from another request', async () => {
    const { at, call, url } = await api({ calls: [['current_time', {}]] }, 'It is late.');
    add(at, { name: 'clock', tools: [own('current_time', true)] });
    const response = await fetch(`${url}/agents/clock/runs`, { method: 'POST', headers: { Authorization: 'Bearer sk-test' }, body: '{"input":"x","stream":true}' });
    const types: string[] = [];
    let text = '';
    for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      for (const [, line] of chunk.matchAll(/data: (.*)/g)) {
        const event = JSON.parse(line!);
        types.push(event.type);
        if (event.type === 'run.requires_approval') expect(await call('POST', `/runs/${/"id":"(run_\w+)"/.exec(text)![1]}/approve`, { approve: true })).toMatchObject({ status: 200 });
      }
    }
    expect([...new Set(types)]).toEqual(['run.created', 'step.started', 'step.completed', 'run.requires_approval', 'step.delta', 'run.completed']);
  });

  it('answers in the form of Anthropic, also in a stream', async () => {
    const { at, call, url, asked } = await api('Hello there.', 'Two words.', 'refuse');
    add(at, { name: 'helper', instructions: 'Help.' });
    const body = { model: 'agent/helper', max_tokens: 100, system: [{ type: 'text', text: 'Be brief.' }], messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: [{ type: 'text', text: 'c' }] }] };
    expect((await call('POST', '/messages', body)).body).toMatchObject({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'Hello there.' }], stop_reason: 'end_turn', usage: { input_tokens: 15, output_tokens: 3 } });
    expect(asked[0].messages.map((m: any) => m.content)).toEqual(['Help.\n\nBe brief.', 'a', 'b', 'c']);
    const streamed = await (await fetch(`${url}/messages`, { method: 'POST', headers: { 'x-api-key': 'sk-test' }, body: JSON.stringify({ ...body, stream: true }) })).text();
    expect([...streamed.matchAll(/^event: (.*)$/gm)].map((m) => m[1])).toEqual(['message_start', 'content_block_start', 'content_block_delta', 'content_block_delta', 'content_block_stop', 'message_delta', 'message_stop']);
    expect((await call('POST', '/messages', body))).toMatchObject({ status: 500, body: { type: 'error', error: { message: 'No model is loaded.', code: 'agent_failed' } } });
    expect((await call('POST', '/embeddings', { model: 'agent/helper', input: 'x' })).body.error.code).toBe('agent_not_supported');
  });

  it('takes pictures and sound in the form of each API', async () => {
    const { at, call, asked } = await api('1', '2', '3', '4');
    add(at, { name: 'eyes' });
    const model = 'agent/eyes';
    const [image, sound] = [{ type: 'image_url', image_url: { url: picture } }, { type: 'input_audio', input_audio: { data: wav, format: 'wav' } }];
    await call('POST', '/chat/completions', { model, messages: [{ role: 'user', content: [{ type: 'text', text: 'a' }, image, sound] }] });
    await call('POST', '/responses', { model, input: [{ role: 'user', content: [{ type: 'input_text', text: 'b' }, { type: 'input_image', image_url: picture }, { type: 'input_audio', audio_url: `data:audio/mpeg;base64,${wav}` }] }] });
    await call('POST', '/messages', { model, max_tokens: 9, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: picture.split(',')[1] } }, { type: 'document', title: 'Note', source: { type: 'text', data: 'Tide' } }] }] });
    await call('POST', '/agents/eyes/runs', { input: [{ type: 'input_text', text: 'd' }, { type: 'input_image', image_url: picture }] });
    expect(asked.map((b) => b.messages[0].content)).toEqual([
      [{ type: 'text', text: 'a' }, image, sound], [{ type: 'text', text: 'b' }, image, { type: 'input_audio', audio_url: `data:audio/mpeg;base64,${wav}` }],
      [image, { type: 'text', text: 'Note\nTide' }], [{ type: 'text', text: 'd' }, image],
    ]);
    expect((await call('POST', '/messages', { model, messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'base64', data: 'x' } }] }] })).body.error.message).toContain('plain text documents');
    expect((await call('POST', '/chat/completions', { model, messages: [{ role: 'user', content: 'x' }], tools: [{ type: 'function' }] })).status).toBe(400);
  });

  it('answers with speech, whole and streamed, and knows later what it said', async () => {
    const { at, client, spoken, asked } = await api('Mind the step.', 'I said that.', 'Streamed speech.');
    add(at, { name: 'voice' });
    const ask = { model: 'agent/voice', modalities: ['text', 'audio'] as ('text' | 'audio')[], audio: { voice: 'alloy' as const, format: 'wav' as const } };
    const { message } = (await client.chat.completions.create({ ...ask, messages: [{ role: 'user', content: 'x' }] })).choices[0]!;
    expect(message).toMatchObject({ content: null, audio: { transcript: 'Mind the step.' } });
    expect(Buffer.from(message.audio!.data, 'base64')).toHaveLength(50_000);
    await client.chat.completions.create({ model: 'agent/voice', messages: [{ role: 'user', content: 'x' }, { role: 'assistant', audio: { id: message.audio!.id } }, { role: 'user', content: 'What did you say?' }] });
    expect(asked[1].messages[1].content).toBe('Mind the step.');
    let [text, bytes] = ['', 0];
    for await (const part of await client.chat.completions.create({ ...ask, audio: { voice: 'alloy', format: 'pcm16' }, stream: true, messages: [{ role: 'user', content: 'x' }] })) {
      const { audio } = (part.choices[0]?.delta ?? {}) as { audio?: { transcript?: string; data?: string } };
      text += audio?.transcript ?? '';
      bytes += Buffer.from(audio?.data ?? '', 'base64').length;
    }
    expect([text, bytes]).toEqual(['Streamed speech.', 50_000]);
    expect(spoken).toEqual([['Mind the step.', 'alloy', 'wav'], ['Streamed speech.', 'alloy', 'pcm']]);
    await expect(client.chat.completions.create({ ...ask, stream: true, messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'unsupported_format' });
    await expect(client.chat.completions.create({ model: 'agent/voice', messages: [{ role: 'assistant', audio: { id: 'audio_gone' } }, { role: 'user', content: 'x' }] })).rejects.toMatchObject({ code: 'audio_not_found' });
  });

  it('answers the OpenAI package like a model', async () => {
    const { at, client, asked } = await api('Hello there.', 'You said boat.', { thinking: 'Hm.', text: 'Streamed words here.' }, 'A streamed response.', { calls: [['write_file', { path: 'x', text: 'y' }]] }, 'I may not.');
    add(at, { name: 'helper', instructions: 'Help.' });
    expect((await client.models.list()).data.map((m) => m.id)).toEqual(['agent/helper']);
    expect((await client.models.retrieve('agent/helper')).id).toBe('agent/helper');
    const first = await client.responses.create({ model: 'agent/helper', input: 'boat', instructions: 'Be brief.' });
    expect(first.output_text).toBe('Hello there.');
    expect(asked[0].messages[0].content).toBe('Help.\n\nBe brief.');
    const second = await client.responses.create({ model: 'agent/helper', input: 'What did I say?', previous_response_id: first.id });
    expect(second.output_text).toBe('You said boat.');
    expect(asked[1].messages.slice(1).map((m: any) => m.content)).toEqual(['boat', 'Hello there.', 'What did I say?']);
    let text = '';
    for await (const part of await client.chat.completions.create({ model: 'agent/helper', messages: [{ role: 'user', content: 'x' }], stream: true })) text += part.choices[0]?.delta.content ?? '';
    expect(text).toBe('Streamed words here.');
    const stream = client.responses.stream({ model: 'agent/helper', input: 'x' });
    expect((await stream.finalResponse()).output_text).toBe('A streamed response.');
    // Nobody can be asked here, so the tool is refused.
    add(at, { name: 'writer', folder: home, tools: [own('write_file', true)] });
    expect((await client.chat.completions.create({ model: 'agent/writer', messages: [{ role: 'user', content: 'x' }] })).choices[0]!.message.content).toBe('I may not.');
    expect(asked[5].messages.at(-1).content).toContain('nobody can be asked');
    await expect(client.chat.completions.create({ model: 'agent/nobody', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ status: 404, code: 'agent_not_found' });
  });
});


describe('an agent with skills', () => {
  const skillsHere = () => {
    const store = new Store(join(home, 'skills.db'), { folder: home });
    closers.push(() => store.close());
    mkdirSync(join(home, 'own'));
    const skills = new Skills(join(home, 'own'), join(home, 'shared'), store);
    skills.save(null, { name: 'table', description: 'Makes tables', text: 'Use references/columns.md.' });
    skills.addFile('table', 'references/columns.md', Buffer.from('item, price'));
    skills.save(null, { name: 'mail', description: 'Writes mails', text: 'Be brief.' });
    return skills;
  };
  const skill = (name: string) => ({ from: 'skill', name, ask: false });
  const withSkills = (ask: ReturnType<typeof script>['ask'], skills: Skills) => { const at = desk(ask); at.runner.deps.skills = skills; return at; };
  it('always follows a single one, and can open its files', async () => {
    const { ask, asked } = script({ calls: [['read_skill_file', { path: 'references/columns.md' }]] }, 'Done.');
    const at = withSkills(ask, skillsHere());
    const run = await finish(at, add(at, { name: 'a', instructions: 'Be kind.', tools: [skill('table')] }), 'Go');
    expect(asked[0].messages[0].content).toMatch(/^Be kind\.[\s\S]*Use references\/columns\.md\.[\s\S]*read_skill_file opens: references\/columns\.md/);
    expect(asked[0].tools.map((t: any) => t.function.name)).toEqual(['read_skill_file']);
    expect(asked[1].messages.at(-1).content).toBe('item, price');
    expect(names(run)).toContain('tool:table:done');
    expect(run.output).toBe('Done.');
  });
  it('opens the one that fits when it has several, and cannot leave the skill', async () => {
    const { ask, asked } = script({ calls: [['use_skill', { name: 'mail' }]] }, { calls: [['read_skill_file', { name: 'table', path: '../mail/SKILL.md' }]] }, { calls: [['use_skill', { name: 'other' }]] }, 'Ok.');
    const at = withSkills(ask, skillsHere());
    await finish(at, add(at, { name: 'a', tools: [skill('table'), skill('mail')] }), 'Write');
    expect(JSON.stringify(asked[0].messages)).not.toContain('Be brief');
    expect(asked[1].messages.at(-1).content).toContain('Be brief.');
    expect(asked[2].messages.at(-1).content).toMatch(/^Error: There is no/);
    expect(asked[3].messages.at(-1).content).toMatch(/no skill other/);
  });
  it('runs the programs of its skills in the box: it asks, unless that was switched off, and says what went wrong', async () => {
    const skills = skillsHere();
    skills.addFile('table', 'scripts/check.py', Buffer.from('print(1)'));
    const ran: unknown[] = [];
    const programs = { use: async (...given: unknown[]) => { ran.push(given.slice(0, 3)); if (ran.length > 1) throw new Error('No column price'); return '3 rows'; } };
    const go = { calls: [['run_skill_program', { program: 'table/scripts/check.py', input: 'a,b' }] as [string, unknown]] };
    const { ask, asked } = script(go, 'Done.', go, 'It failed.', go, 'Not done.');
    const at = withSkills(ask, skills);
    at.runner.deps.programs = programs as never;
    const free = add(at, { name: 'free', tools: [{ ...skill('table'), free: true }] });
    const run = await finish(at, free, 'Go');
    expect(asked[0].tools.map((t: any) => t.function.name)).toEqual(['read_skill_file', 'run_skill_program', 'install_package']);
    expect(ran).toEqual([['run_skill_program', { program: 'table/scripts/check.py', input: 'a,b' }, ['table']]]);
    expect(run.steps.find((s) => s.kind === 'tool')).toMatchObject({ name: 'table', from: 'skill', output: '3 rows', state: 'done' });
    await finish(at, free, 'Again');
    expect(asked[3].messages.at(-1).content).toMatch(/^The program failed[\s\S]*this reason in plain words[\s\S]*:\nNo column price$/);
    // Without the switch it needs somebody who agrees. Through the API there is nobody.
    const strict = add(at, { name: 'strict', tools: [skill('table')] });
    const alone = await at.runner.done(at.runner.start({ agentId: strict.id, input: 'Go' }, { by: 'api', alone: true } as never).id);
    expect(ran).toHaveLength(2);
    expect(alone.steps.find((s) => s.kind === 'tool')).toMatchObject({ state: 'refused' });
  });
  it('says at once when a skill is switched off', async () => {
    const skills = skillsHere();
    skills.set('mail', { on: false });
    const at = withSkills(script().ask, skills);
    const run = await finish(at, add(at, { name: 'a', tools: [skill('mail')] }), 'Go');
    expect(run).toMatchObject({ state: 'failed', error: expect.stringContaining('switched off') });
  });
});
