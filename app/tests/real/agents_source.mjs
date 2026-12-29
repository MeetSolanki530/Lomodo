// Runs the whole programs that the app writes for agents, with their own tools, helpers, rounds and servers:
// node tests/real/agents_source.mjs <address without /v1> <key> <model name> <python with the packages> [agents|adk] [part of a case]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sourceOf } from '../../src/lib/agents/source.ts';
const [address, key, model, python, only = '', part = ''] = process.argv.slice(2);
const home = mkdtempSync(join(tmpdir(), 'agents-source-'));
const folder = join(home, 'Boat notes');
mkdirSync(folder);
writeFileSync(join(folder, 'boat.txt'), 'The boat lies at berth 27.\nHull paint: two tins of blue, 2.5 litres each.\n');
const web = createServer((request, response) => response.end(JSON.stringify({ parcel: decodeURIComponent(request.url.split('/').pop()), place: 'Leeds' })));
await new Promise((done) => web.listen(0, '127.0.0.1', done));
const agent = (name, more) => ({ id: name, name, description: '', kind: 'model', model: '', instructions: '', effort: '', temperature: 0, tools: [], agents: [], folder: '', schema: null, saveAs: '', mustUse: false, maxTurns: 10, rounds: 3, place: {}, updated: 0, ...more });
const own = (name, ask = false) => ({ from: 'own', name, ask });
const toolbox = { own: [], http: [{ id: 'h', name: 'find_parcel', description: 'Tells where a parcel is.', method: 'GET', url: `http://127.0.0.1:${web.address().port}/{number}`, headers: {}, values: [{ name: 'number', type: 'string', about: 'Number of the parcel', required: true }] }],
  servers: [{ id: 's', name: 'harbour', command: process.execPath, args: [resolve('tests/fixtures/mcp.mjs')], env: {}, live: { id: 's', state: 'ready', tools: [] } }] };
const planner = agent('planner', { description: 'Writes a plan into a file.', instructions: 'Write the plan into plan.md with write_file. Then say in one sentence what you did.', tools: [own('write_file', true)], folder });
const cases = {
  sum: { team: [agent('sums', { instructions: 'Use calculate for every sum.\nAnswer in "one" short sentence.', tools: [own('calculate'), own('current_time'), { ...own('run_command', true), off: true }], mustUse: false })], ask: 'A crate holds 48 bottles. How many are in 37 crates?', ok: (t) => /1[,. ]?776/.test(t) },
  files: { team: [agent('boat-keeper', { instructions: 'You answer questions about files. Search or list the files first, then read the one that fits.', tools: ['list_folder', 'search_files', 'read_file'].map((n) => own(n)), folder })], ask: 'At which berth does the boat lie?', ok: (t) => /27/.test(t) },
  helper: { team: [agent('boss', { instructions: 'Give every plan to the planner with all details.', agents: [{ id: 'planner', how: 'tool' }] }), planner], ask: 'Have the planner save this plan: paint the hull in April with 5 litres.', ok: () => existsSync(join(folder, 'plan.md')) && /april/i.test(readFileSync(join(folder, 'plan.md'), 'utf8')) },
  hand: { team: [agent('front-desk', { description: 'Talks with customers first.', instructions: 'You welcome customers. Hand every question about broken goods over to refunds.', agents: [{ id: 'refunds', how: 'handoff' }] }), agent('refunds', { description: 'Handles broken goods and money back.', instructions: 'You handle refunds. Always end your answer with the code R-77.', agents: [{ id: 'front-desk', how: 'handoff' }] })], ask: 'My kettle came broken. I want my money back.', ok: (t) => /R-77/.test(t) },
  rounds: { team: [agent('write-and-review', { kind: 'loop', rounds: 2, agents: [{ id: 'writer', how: 'step' }, { id: 'critic', how: 'step' }] }), agent('writer', { saveAs: 'draft', instructions: 'Write a notice of two sentences for this task: {input}\nThis was your last text: {draft?}\nAnswer with the text only.' }), agent('critic', { instructions: 'This is the text: {draft}\nIf it is clear, call finish_loop. Otherwise give one short note.' })], ask: 'The lift is out of order until Friday.', ok: (t) => /friday/i.test(t) },
  web: { team: [agent('parcels', { instructions: 'Use find_parcel, then answer in one sentence.', tools: [{ from: 'http', name: 'find_parcel', ask: false }] })], ask: 'Where is parcel 7Q-2218?', ok: (t) => /Leeds/.test(t) },
  server: { team: [agent('tides', { instructions: 'Use tide to answer, in one sentence.', tools: [{ from: 'mcp:s', name: 'tide', ask: false }] })], ask: 'When is high tide in Whitby?', ok: (t) => /0?4[:.]10/.test(t) },
};
let bad = 0;
try {
  for (const maker of ['agents', 'adk'].filter((m) => !only || m === only)) for (const [name, { team, ask, ok }] of Object.entries(cases).filter(([n]) => n.includes(part))) {
    rmSync(join(folder, 'plan.md'), { force: true });
    const file = join(home, `${maker}_${name}_example.py`);
    writeFileSync(file, sourceOf(maker, team, { toolbox, model: () => model, address, key, question: ask }));
    const began = Date.now();
    const said = await new Promise((done) => {
      const child = spawn(python, ['-X', 'utf8', file], { cwd: home, windowsHide: true });
      let out = '';
      const timer = setTimeout(() => { out += ' TIMEOUT'; child.kill(); }, 100_000);
      child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
      child.once('close', () => { clearTimeout(timer); done(out); });
      child.stdin.end('y\ny\ny\n');
    });
    const good = ok(said) && !/Traceback/.test(said);
    if (!good) bad++;
    console.log(good ? 'ok  ' : 'FAIL', maker, name, `| ${((Date.now() - began) / 1000).toFixed(1)} s |`, said.trim().replace(/\s*\n\s*/g, ' / ').slice(good ? 0 : -700, good ? 170 : undefined));
  }
} finally { web.close(); rmSync(home, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} failed` : '\nall right');
process.exitCode = bad ? 1 : 0;
