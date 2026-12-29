// Agents with real models, through the public API: node tests/real/agents.mjs <address with /v1> <key> <model names with commas>
// Each model gets every kind of work. With two models it also tests a team that uses both. Deletes what it makes.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, key, list] = process.argv.slice(2);
const models = list.split(',');
const folder = mkdtempSync(join(tmpdir(), 'agents-real-'));
mkdirSync(join(folder, 'notes'));
writeFileSync(join(folder, 'notes', 'boat.txt'), 'The boat is called Kestrel.\nIts mooring is berth 27.\nThe hull needs paint in March.\n');
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
async function call(method, path, body) {
  const answer = await fetch(url + path, { method, headers, body: body && JSON.stringify(body) });
  const got = await answer.json();
  if (!answer.ok) throw new Error(`${path}: ${got.error.message}`);
  return got;
}
const made = [];
const agent = async (fields) => { const name = `test-${made.length}-${fields.name}`; made.unshift(name); await call('POST', '/agents', { max_turns: 6, temperature: 0, ...fields, name }); return name; };
let bad = 0;
async function test(what, work) {
  const began = Date.now();
  let run;
  try { run = await work(); } catch (error) { run = { ok: false, why: error.message }; }
  if (!run.ok) bad++;
  const steps = run.run?.steps.filter((s) => s.type !== 'agent').map((s) => (s.type === 'model' ? '.' : `${s.name}${s.status === 'completed' ? '' : `(${s.status})`}`)).join(' ') ?? '';
  console.log(run.ok ? 'ok  ' : 'FAIL', what, `| ${((Date.now() - began) / 1000).toFixed(1)} s |`, steps, '|', (run.run?.output ?? run.run?.error?.message ?? run.why ?? '').replace(/\s+/g, ' ').slice(0, run.ok ? 100 : 400));
}
const ask = (name, input, more) => call('POST', `/agents/${name}/runs`, { input, ...more });
const used = (run, name) => run.steps.some((s) => s.name.endsWith(name) && ['tool', 'handoff'].includes(s.type) && s.status === 'completed');
const right = (run, words, ...tools) => ({ run, ok: run.status === 'completed' && words.test(run.output) && tools.every((t) => used(run, t)) });

try {
  for (const model of models) {
    console.log(`\n${model}`);
    const base = { model, instructions: 'You are a helper. Use your tools when they fit, and answer in one short sentence.' };
    const sums = await agent({ ...base, name: 'sums', tools: [{ name: 'calculate' }, { name: 'current_time' }] });
    await test('a sum with a tool', async () => right(await ask(sums, 'A shelf has 37 rows with 48 jars each. How many jars are that?'), /1[,.\s]?776/, 'calculate'));
    const reader = await agent({ ...base, name: 'reader', folder, tools: ['list_folder', 'read_file', 'search_files'].map((name) => ({ name })) });
    await test('finds something in a file, over several steps', async () => right(await ask(reader, 'Look through my files and tell me at which berth the boat is moored.'), /27/));
    const writer = await agent({ ...base, name: 'writer', folder, tools: [{ name: 'write_file', ask: true }] });
    await test('waits for a yes, then writes', async () => {
      const { id } = await ask(writer, `Save the text "Buy rope" in the file rope-${models.indexOf(model)}.txt`, { background: true });
      for (;;) {
        const run = await call('GET', `/runs/${id}`);
        if (run.status === 'requires_approval') await call('POST', `/runs/${id}/approve`, { approve: true });
        else if (run.status !== 'running') return { run, ok: run.status === 'completed' && /buy rope/i.test(readFileSync(join(folder, `rope-${models.indexOf(model)}.txt`), 'utf8')) };
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    await test('a no is respected', async () => {
      const { id } = await ask(writer, 'Save the text "Buy tar" in the file tar.txt', { background: true });
      let refused = 0;
      for (;;) {
        const run = await call('GET', `/runs/${id}`);
        if (run.status === 'requires_approval') { refused++; await call('POST', `/runs/${id}/approve`, { approve: false }); }
        else if (run.status !== 'running') { let there = true; try { readFileSync(join(folder, 'tar.txt')); } catch { there = false; } return { run, ok: refused > 0 && !there && run.status === 'completed' && /not|n't|unable|refus|declin/i.test(run.output) }; }
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    const refunds = await agent({ name: 'refunds', model, description: 'Handles money back and broken goods.', instructions: 'You handle refunds. Say in one sentence that the refund is on its way and end with the code RF-9.' });
    const front = await agent({ name: 'front', model, instructions: 'You sort customers. For money back or broken goods, hand over to the refunds agent. Do not answer such questions yourself.', agents: [{ name: refunds, how: 'handoff' }] });
    await test('hands over to another agent', async () => right(await ask(front, 'My kettle arrived broken and I want my money back.'), /RF-?9/, 'refunds'));
    const counter = await agent({ name: 'counter', model, description: 'Works out sums exactly.', instructions: 'Work out the sum with the calculate tool. Answer with the number only.', tools: [{ name: 'calculate' }] });
    const boss = await agent({ name: 'boss', model, instructions: 'You plan a party. Give every sum to the counter agent, then answer in one sentence.', agents: [{ name: counter, how: 'tool' }] });
    await test('gives another agent a job', async () => right(await ask(boss, 'We are 23 guests and each eats 14 olives. How many olives do I need?'), /322/, 'counter'));
    const json = await agent({ ...base, name: 'json', output_schema: { type: 'object', properties: { berth: { type: 'integer' }, name: { type: 'string' } }, required: ['berth', 'name'], additionalProperties: false }, folder, tools: [{ name: 'read_file' }] });
    await test('reads a file and answers as JSON', async () => { const run = await ask(json, 'Read notes/boat.txt. Give the name of the boat and its berth.'); const { berth, name } = JSON.parse(run.output); return { run, ok: berth === 27 && /kestrel/i.test(name) }; });
    const draft = await agent({ name: 'draft', model, instructions: 'Write one sentence about the topic.', save_as: 'draft' });
    const shout = await agent({ name: 'shout', model, instructions: 'Write this sentence again in capital letters, and nothing else: {draft}' });
    const line = await agent({ name: 'line', kind: 'sequence', agents: [{ name: draft, how: 'step' }, { name: shout, how: 'step' }] });
    await test('two agents in order, with a saved value', async () => { const run = await ask(line, 'A lighthouse in fog'); return { run, ok: run.status === 'completed' && run.output.replace(/[^A-Za-z]/g, '').length > 10 && run.output === run.output.toUpperCase() && Boolean(run.values.draft) }; });
    await test('remembers the conversation', async () => { const first = await ask(sums, 'My cat is called Pixel. Just say hello to it.'); return right(await ask(sums, 'What is the name of my cat?', { thread_id: first.thread_id }), /pixel/i); });
    await test('as a model in chat completions and Messages', async () => {
      const body = { model: `agent/${sums}`, max_tokens: 500, messages: [{ role: 'user', content: 'What is 19 times 23? Use the tool.' }] };
      const [a, b] = [(await call('POST', '/chat/completions', body)).choices[0].message.content, (await call('POST', '/messages', body)).content[0].text];
      return { ok: /437/.test(a) && /437/.test(b), why: `${a} | ${b}` };
    });
  }
  if (models.length > 1) {
    console.log(`\n${models[0]} with ${models[1]}`);
    const other = await agent({ name: 'poet', model: models[1], description: 'Writes poems.', instructions: 'Write a poem of two lines about the topic.' });
    const one = await agent({ name: 'lead', model: models[0], instructions: 'For poems, hand over to the poet.', agents: [{ name: other, how: 'handoff' }] });
    await test('a team with two models', async () => { const run = await ask(one, 'Please write a poem about rain on a tin roof.'); return { run, ok: run.status === 'completed' && used(run, 'poet') && new Set(run.steps.filter((s) => s.type === 'model').map((s) => s.input.model)).size === 2 }; });
  }
} finally {
  for (const name of made) await call('DELETE', `/agents/${name}`).catch((e) => console.log(e.message));
  rmSync(folder, { recursive: true, force: true });
}
console.log(bad ? `\n${bad} failed` : '\nall right');
process.exitCode = bad ? 1 : 0;
