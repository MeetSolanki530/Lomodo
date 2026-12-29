// Agents with tools outside of the app: node tests/real/agents_outside.mjs <address of the page> <model names with commas>
// Hands over to an agent that makes files, uses two real MCP servers (over npx, needs Node.js and the internet), a web page and a web service.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [page, list] = process.argv.slice(2);
const call = async (name, ...args) => {
  const { result, error } = await (await fetch(`${page}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: page }, body: JSON.stringify(args) })).json();
  if (error) throw new Error(error.message);
  return result;
};
const settings = await call('settings');
const api = async (method, path, body) => { const r = await fetch(`http://127.0.0.1:${settings.port}/v1${path}`, { method, headers: { Authorization: `Bearer ${settings.key}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); const got = await r.json(); if (!r.ok) throw new Error(got.error.message); return got; };
const folder = mkdtempSync(join(tmpdir(), 'agents-out-'));
const [made, servers] = [[], []];
const agent = async (fields) => { const name = `out-${made.length}-${fields.name}`; made.unshift(name); await api('POST', '/agents', { temperature: 0, max_turns: 8, ...fields, name }); return name; };
const server = async (name, args) => {
  const id = crypto.randomUUID();
  await call('saveServer', { id, name, command: 'npx', args: ['-y', ...args], env: {} });
  servers.push(id);
  const began = Date.now();
  const state = await call('connectServer', id);
  console.log(state.state === 'ready' ? 'ok  ' : 'FAIL', `${name} starts`, `| ${((Date.now() - began) / 1000).toFixed(1)} s |`, state.error ?? state.tools.map((t) => t.name).join(' '));
  if (state.state !== 'ready') bad++;
  return Object.fromEntries(state.tools.map((t) => [t.name, { from: `mcp:${name}`, name: t.name, ask: false }]));
};
let bad = 0;
async function test(what, work) {
  const began = Date.now();
  let got;
  try { got = await work(); } catch (error) { got = { ok: false, why: error.message }; }
  if (!got.ok) bad++;
  const steps = got.run?.steps.filter((s) => s.type !== 'agent' && s.type !== 'model').map((s) => `${s.type === 'handoff' ? '>' : ''}${s.name}${s.status === 'completed' ? '' : `(${s.status}: ${s.error?.message.slice(0, 120)})`}`).join(' ') ?? '';
  console.log(got.ok ? 'ok  ' : 'FAIL', what, `| ${((Date.now() - began) / 1000).toFixed(1)} s |`, steps, '|', (got.run?.output ?? got.run?.error?.message ?? got.why ?? '').replace(/\s+/g, ' ').slice(0, got.ok ? 90 : 300));
}
const http = { id: crypto.randomUUID(), name: 'exchange_rate', description: 'Gives the exchange rate of today between two currencies.', method: 'GET', url: 'https://api.frankfurter.dev/v1/latest', headers: {}, values: [{ name: 'base', type: 'string', about: 'Currency code to change from, such as EUR', required: true }, { name: 'symbols', type: 'string', about: 'Currency code to change to, such as USD', required: true }] };
try {
  const files = await server('files', ['@modelcontextprotocol/server-filesystem', folder]);
  const every = await server('everything', ['@modelcontextprotocol/server-everything']);
  await call('saveHttpTool', http);
  for (const model of list.split(',')) {
    console.log(`\n${model}`);
    const run = (name, input) => api('POST', `/agents/${name}/runs`, { input });
    const read = (name) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), 'utf8') : '');
    for (const f of readdirSync(folder)) rmSync(join(folder, f), { recursive: true });
    const writer = await agent({ name: 'list-keeper', model, description: 'Writes shopping lists into files.', instructions: 'You keep shopping lists. Save the list with write_file as shopping.md, as a Markdown list. Then say that it is saved.', folder, tools: [{ name: 'write_file', ask: false }] });
    const front = await agent({ name: 'front', model, instructions: 'You greet people and answer small questions.', agents: [{ name: writer, how: 'handoff' }] });
    await test('hands over, and the next agent makes the file', async () => { const r = await run(front, 'Please save a shopping list with eggs, flour and two lemons.'); const text = read('shopping.md'); return { run: r, ok: r.steps.some((s) => s.type === 'handoff') && /egg/i.test(text) && /flour/i.test(text) && /lemon/i.test(text) }; });
    const keeper = await agent({ name: 'mcp-files', model, instructions: `You work with files in ${folder}. Always use whole addresses.`, tools: ['write_file', 'read_text_file', 'edit_file', 'list_directory', 'create_directory'].map((n) => files[n]).filter(Boolean) });
    await test('an MCP server makes a folder and a file', async () => { const r = await run(keeper, 'Make the folder "trip" and put a file plan.txt with the text "Ferry at 08:15" into it.'); return { run: r, ok: read('trip/plan.txt').includes('08:15') }; });
    await test('an MCP server reads and changes it', async () => { const r = await run(keeper, 'Read trip/plan.txt and change the time to 09:40 in the file.'); return { run: r, ok: read('trip/plan.txt').includes('09:40') }; });
    const thing = await agent({ name: 'mcp-all', model, instructions: 'Use your tools.', tools: Object.values(every).filter((t) => ['echo', 'get-sum', 'get-tiny-image'].includes(t.name)) });
    await test('an MCP tool with numbers', async () => { const r = await run(thing, 'Use get-sum for 1234 and 4321.'); return { run: r, ok: /5[,.]?555/.test(r.output) }; });
    await test('an MCP tool that gives a picture', async () => { const r = await run(thing, 'Get the tiny image and say what it shows.'); return { run: r, ok: r.steps.some((s) => s.name === 'get-tiny-image' && s.status === 'completed') && r.status === 'completed' }; });
    const web = await agent({ name: 'web', model, instructions: 'Use your tools to answer.', tools: [{ name: 'read_web_page', ask: false }, { from: 'http', name: 'exchange_rate', ask: false }] });
    await test('reads a real web page', async () => { const r = await run(web, 'Open https://example.com and tell me what this domain is for.'); return { run: r, ok: r.steps.some((s) => s.name === 'read_web_page' && s.status === 'completed') && /example|document/i.test(r.output) }; });
    await test('asks a real web service', async () => { const r = await run(web, 'How many US dollars do I get for 1 euro today?'); return { run: r, ok: r.steps.some((s) => s.name === 'exchange_rate' && s.status === 'completed') && /\d[.,]\d/.test(r.output) }; });
    const chain = await agent({ name: 'chain', model, instructions: 'You find exchange rates with your tool. When the user wants something saved, first find the rate, then hand over to the list keeper.', tools: [{ from: 'http', name: 'exchange_rate', ask: false }], agents: [{ name: await agent({ name: 'saver', model, description: 'Saves results into files.', instructions: 'Save what the user wants with write_file as rate.txt. Use the numbers from the conversation.', folder, tools: [{ name: 'write_file', ask: false }] }), how: 'handoff' }] });
    await test('finds a number, hands over, and it stands in the file', async () => { const r = await run(chain, 'Find the rate from EUR to CHF and have it saved in a file.'); return { run: r, ok: r.steps.some((s) => s.type === 'handoff') && /0[.,]\d/.test(read('rate.txt')) }; });
  }
} finally {
  for (const name of made) await api('DELETE', `/agents/${name}`).catch((e) => console.log(e.message));
  for (const id of servers) await call('removeServer', id).catch((e) => console.log(e.message));
  await call('removeHttpTool', http.id).catch((e) => console.log(e.message));
  rmSync(folder, { recursive: true, force: true });
}
console.log(bad ? `\n${bad} failed` : '\nall right');
process.exitCode = bad ? 1 : 0;
