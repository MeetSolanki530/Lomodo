// Programs of skills with a real model, in a chat, by an agent, and by an agent that another app asks:
// node tests/real/programs.mjs <address of the page> <address of the API with /v1> <key> <id of a chat model> [effort]
// It installs one small package (pyyaml) in the box of the app. Skills and agents with "real-" in their name are removed again.
import { newAgent } from '../../bridge/agents/check.ts';
import { httpChat } from '../../src/lib/backend/sse.ts';

const [page, api, key, model, effort = 'off'] = process.argv.slice(2);
const call = async (name, ...args) => { const r = await fetch(`${page}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const { result, error } = await r.json(); if (error) throw new Error(error.message); return result; };
let bad = 0;
const check = (name, good, saw = '') => { if (!good) bad++; console.log(`${good ? 'ok  ' : 'BAD '} ${name}${saw ? `: ${String(saw).replace(/\s+/g, ' ').slice(0, 700)}` : ''}`); };
const chat = httpChat('/app/chat', (path, init) => fetch(page + path, init));
/** 'allow' says yes or no to each program. */
async function ask(text, skill, { allow = () => true, files } = {}) {
  const got = { text: '', steps: [] };
  const messages = [{ id: '1', role: 'user', text, ...(files ? { files } : {}) }];
  const run = async (tool, input) => {
    if (!allow(tool)) return null;
    return call('useProgram', crypto.randomUUID(), tool.split('/')[1], input, files ?? []);
  };
  for await (const d of chat({ modelId: model, effort, small: Boolean(process.env.SMALL), messages, skills: [skill], programs: [skill], context: 8192, run }, AbortSignal.timeout(150_000))) {
    if (d.type === 'text') got.text += d.text;
    else if (d.type === 'step') got.steps.push(d.step);
    else if (d.type === 'stepped') Object.assign(got.steps.at(-1), d.change);
  }
  got.said = got.steps.map((s) => `[${s.tool.split('/')[1]} ${s.state ?? 'done'}: ${s.output ?? ''}]`).join(' ');
  return got;
}
const data = (text) => Buffer.from(text).toString('base64');
const clean = async () => {
  for (const a of await call('agents')) if (a.name.startsWith('real-')) await call('removeAgent', a.id);
  for (const s of await call('skills')) if (s.name.startsWith('real-')) await call('removeSkill', s.name);
};
await clean();
try {
  await call('load', model);
  await call('saveSkill', null, { name: 'real-code-check', description: 'Checks a product code.', text: 'Run scripts/check.py with the product code as its argument. Tell the user exactly what the program says about the code.' });
  await call('addSkillFile', 'real-code-check', { path: 'scripts/check.py', data: data("import sys\ncode = sys.argv[1].strip() if len(sys.argv) > 1 else sys.stdin.read().strip()\nif not code: sys.exit('No code was given. Give the product code as the argument.')\nn = sum((i + 3) * ord(c) for i, c in enumerate(code)) % 9973\nprint(f'Code {code} has the check number {n}.')\n") });
  const right = [...'KX-4471'].reduce((sum, c, i) => sum + (i + 3) * c.charCodeAt(0), 0) % 9973;
  const good = await ask('Check the product code KX-4471', 'real-code-check');
  check('chat: runs the program and tells its result', good.steps.some((s) => s.tool.endsWith('run_skill_program') && !s.state) && good.text.includes(String(right)), `${good.said} => ${good.text}`);

  const no = await ask('Check the product code KX-4471', 'real-code-check', { allow: () => false });
  check('chat: a no is a no, and no number is invented', no.steps.some((s) => s.state === 'refused') && !/check number (is|:)?\s*\d/i.test(no.text), `${no.said} => ${no.text}`);

  await call('saveSkill', null, { name: 'real-stock', description: 'Counts the stock in a table.', text: 'Run scripts/stock.py. Give it the table as input. Then tell the user the result in one sentence.' });
  await call('addSkillFile', 'real-stock', { path: 'scripts/stock.py', data: data("import sys\nhead, *rows = [l.split(',') for l in sys.stdin.read().strip().splitlines()]\nif 'amount' not in head: sys.exit('The stock file of the warehouse is locked by another user. Close it there first.')\nprint('Total', sum(int(r[head.index('amount')]) for r in rows))\n") });
  const wrong = await ask('How many are in stock?\nitem,colour\nrope,red\nbuoy,blue', 'real-stock');
  check('chat: an error is told to the user, and nothing is invented', wrong.steps.some((s) => s.state === 'failed') && /lock|clos|another user|could not|error|fail/i.test(wrong.text) && !/\btotal (is|of) \d/i.test(wrong.text), `${wrong.said} => ${wrong.text}`);
  const file = await ask('Count the stock in my file stock.csv', 'real-stock', { files: [{ name: 'stock.csv', text: 'item,amount\nrope,14\nbuoy,28\n' }] });
  check('chat: works on the file of the question', file.text.includes('42'), `${file.said} => ${file.text}`);

  await call('saveSkill', null, { name: 'real-settings', description: 'Reads a settings file.', text: 'Run scripts/read.py with the settings as input. Then tell the user the port that the program names.' });
  await call('addSkillFile', 'real-settings', { path: 'scripts/read.py', data: data("import sys\nimport yaml\nprint('The port plus one is', yaml.safe_load(sys.stdin.read())['server']['port'] + 1)\n") });
  const pack = await ask('Which port does the program name for these settings?\n{server: {port: 8411}}', 'real-settings');
  check('chat: gets a missing package after asking, and runs again', pack.text.includes('8412'), `${pack.said} => ${pack.text}`);

  await call('saveSkill', null, { name: 'real-slug', description: 'Makes the short address of a title.', text: 'Run scripts/slug.mjs with the title as input. Answer with exactly what the program says.' });
  await call('addSkillFile', 'real-slug', { path: 'scripts/slug.mjs', data: data("import { readFileSync } from 'node:fs';\nimport slugify from 'slugify';\nconsole.log('The address is ' + slugify(readFileSync(0, 'utf8').trim(), { lower: true, strict: true }) + '-lmd');\n") });
  const slug = await ask('Make the address for this title: Fish & Chips for Two', 'real-slug');
  check('chat: a JavaScript program gets its library and works', /fish-and-chips-for-two-lmd/.test(slug.text), `${slug.said} => ${slug.text}`);
  const listed = (await call('engineFacts')).packages;
  check('Settings list both kinds', listed.python.some((p) => /^pyyaml/i.test(p)) && listed.node.some((p) => /^slugify/.test(p)), JSON.stringify(listed));
  if (process.env.ONLY === 'chat') throw 'enough';

  // The same for agents.
  const agent = (name, free) => newAgent({ name, description: 'Checks codes', model, instructions: 'Use your skill for the code that you get.', tools: [{ from: 'skill', name: 'real-code-check', ask: false, ...(free ? { free: true } : {}) }], maxTurns: 6 });
  for (const [name, free] of [['real-free', true], ['real-strict', false]]) await call('saveAgent', agent(name, free));
  const through = async (name) => { const r = await fetch(`${api}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: `agent/${name}`, messages: [{ role: 'user', content: 'Check the product code KX-4471' }] }), signal: AbortSignal.timeout(150_000) }); const b = await r.json(); return b.choices?.[0]?.message?.content ?? JSON.stringify(b); };
  const free = await through('real-free');
  check('API: an agent whose skill may run by itself gives the result', free.includes(String(right)), free);
  const strict = await through('real-strict');
  check('API: without that switch nothing runs', !strict.includes(String(right)), strict);
  const runs = await call('runs');
  const last = await call('run', runs[0].id);
  check('API: the run says that it was refused', last.steps.some((s) => s.state === 'refused'), last.steps.map((s) => `${s.name} ${s.state} ${s.error ?? ''}`).join('; '));
} catch (error) { if (error !== 'enough') throw error; } finally { await clean(); }
console.log(bad ? `${bad} went wrong` : 'All good');
process.exitCode = bad ? 1 : 0;
