// Real tasks of different kinds in a running app, described only by their instructions.
// node tests/real/tasks.mjs <address of the page> <page key> <model id> [context] [kinds, with commas]
const [page, key, model, context = '', kinds = ''] = process.argv.slice(2);
const headers = { 'x-lomodo-page': key, 'Content-Type': 'application/json' };
const call = async (name, ...args) => { const r = await fetch(`${page}/app/call/${name}`, { method: 'POST', headers, body: JSON.stringify(args) }); const j = await r.json(); if (!r.ok) throw new Error(j.error.message); return j.result; };
const now = async () => { const r = await fetch(`${page}/app/events`, { headers }); const reader = r.body.getReader(); let text = ''; for (;;) { text += Buffer.from((await reader.read()).value).toString(); const line = text.split('\n').find((l) => l.startsWith('data: {"type":"tasks"') && l.endsWith('}')); if (line) { await reader.cancel(); return JSON.parse(line.slice(6)); } } };
const day = (n) => { const d = new Date(Date.now() + n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const used = (run, name) => run.process.some((s) => s.kind === 'tool' && s.name === `own/${name}` && s.state === 'done');
const links = (text) => [...new Set([...text.matchAll(/https?:\/\/[^\s)>\]*"]+/g)].map((m) => m[0].replace(/[.,;]+$/, '')))];
const FEEDS = ['https://techcrunch.com/category/artificial-intelligence/feed/', 'https://huggingface.co/blog/feed.xml', 'https://simonwillison.net/atom/everything/'];
const left = Math.round((Date.parse('2027-03-15T12:00') - new Date().setHours(12, 0, 0, 0)) / 86_400_000);
/** What can be checked without an opinion: the tool, a number that must be right, a form that was asked for, links that were really read. */
const all = {
  weather: { tools: ['weather'], prompt: 'Look up the weather for the next two days in Pune, India with @weather. Suggest one outdoor and one indoor plan for each day.', checks: (r) => [['used the tool', used(r, 'weather')], ['names a temperature', /\d+\s*°/.test(r.output)]] },
  sums: { tools: ['calculate'], makes: 'answer', prompt: 'I save 4,250 rupees each month. Use @calculate: how much is that in 12 months?', checks: (r) => [['used the tool', used(r, 'calculate')], ['the sum is right', /51[,.]?000/.test(r.output)]] },
  days: { tools: ['current_time'], makes: 'answer', prompt: 'How many days are left until 15 March 2027? Use @current_time.', checks: (r) => [['used the tool', used(r, 'current_time')], [`says ${left} days`, r.output.includes(String(left))]] },
  search: { tools: ['web_search', 'read_web_page'], prompt: 'Find out with @web_search which version of Node.js is the newest LTS now. Give the address of the page where it stands.', checks: (r) => [['used a tool', used(r, 'web_search') || used(r, 'read_web_page')], ['gives an address', links(r.output).length > 0]] },
  page: { tools: ['read_web_page'], prompt: 'Open https://example.com/ with @read_web_page and say in one sentence what the page is for.', checks: (r) => [['opened the page', used(r, 'read_web_page')], ['knows what it is', /example|illustrat|document/i.test(r.output)]] },
  story: { prompt: 'Write a bedtime story of about 150 words on a lamp that is afraid of the dark.', checks: (r) => [['about as long as asked', r.output.split(/\s+/).length > 90 && r.output.split(/\s+/).length < 320], ['about a lamp', /lamp/i.test(r.output)]] },
  table: { prompt: 'Write a table with three columns: English, Spanish, German. Rows: bread, water, cheese. Only the table.', checks: (r) => [['is a table', (r.output.match(/^\|/gm) ?? []).length >= 5], ['the words are right', /pan/i.test(r.output) && /wasser/i.test(r.output) && /queso/i.test(r.output)]] },
  feeds: { tools: ['read_web_page'], prompt: `Open each of these addresses with @read_web_page:\n${FEEDS.join('\n')}\n\nThen list five news about AI. For each give the heading, one sentence on what happened, and the link.`, checks: (r, read) => [['opened all three', FEEDS.every((f) => read.opened.includes(f))], ['has links', links(r.output).length >= 3], ['all links were really read', links(r.output).length > 0 && links(r.output).every((l) => read.text.includes(l))]] },
  recent: { tools: ['read_web_page'], prompt: `Find the news of the last 24 hours on AI. Open each of these feeds with @read_web_page:\n${FEEDS.join('\n')}\n\nFor each news give the heading, one sentence on what happened, the time and the link.`, checks: (r, read) => [['opened all three', FEEDS.every((f) => read.opened.includes(f))], ['asked only for what is new, by itself', read.inputs.every((i) => i.hours >= 20 && i.hours <= 48)], ['all links were really read', links(r.output).every((l) => read.text.includes(l))]] },
  video: { tools: ['youtube_video'], prompt: 'Say in three points what this video is about, and who speaks: https://www.youtube.com/watch?v=arj7oStGLkU Use @youtube_video.', checks: (r) => [['used the tool', used(r, 'youtube_video')], ['knows who speaks', /urban/i.test(r.output)], ['knows the subject', /procrastinat/i.test(r.output)]] },
  trip: { tools: ['weather', 'calculate', 'current_time'], prompt: 'Plan a day trip to Goa, India for tomorrow. Look up the weather with @weather, the date with @current_time, and use @calculate for the cost: 4 people, bus 350 rupees each, lunch 275 rupees each. Give the date, the weather, the whole cost and three things to do.', checks: (r) => [['used the weather', used(r, 'weather')], ['used the calculator', used(r, 'calculate')], ['the cost is right', /2[,.]?500/.test(r.output)]] },
  compare: { tools: ['weather'], prompt: 'Compare the weather of today in Pune, India and in Oslo, Norway with @weather. Say which is warmer.', checks: (r, read) => [['looked up both', read.inputs.length >= 2 && ['pune', 'oslo'].every((p) => JSON.stringify(read.inputs).toLowerCase().includes(p))], ['says Pune', /pune[^.]{0,60}warmer|warmer[^.]{0,60}pune/i.test(r.output)]] },
  mail: { skill: { name: 'test-short-mail', description: 'Writes short mails to a team', text: 'Write mails like this:\n- First line: Subject: and at most six words.\n- Greeting: Hello all,\n- At most four sentences.\n- Last line: Thanks, the harbour office' }, makes: 'answer', prompt: 'Write the mail to the team with /test-short-mail: berth 27 is closed from Monday to Wednesday, deliveries go to berth 12.', checks: (r) => [['follows the skill', /^\W*Subject:/i.test(r.output) && /Hello all,/.test(r.output) && /harbour office/i.test(r.output)], ['keeps the facts', /27/.test(r.output) && /12/.test(r.output)]] },
};
let [bad, count] = [0, 0];
for (const [name, { tools = [], skill, checks, ...more }] of Object.entries(all)) {
  if (kinds && !kinds.split(',').includes(name)) continue;
  if (skill) await call('saveSkill', null, skill).catch(() => {});
  const task = await call('saveTask', { id: '', name: `Test ${name}`, model, skills: skill ? [skill.name] : [], makes: 'document', thinks: false, time: { date: day(1), time: '12:00', repeat: 'once' }, late: 'run', on: false, created: 0, updated: 0, ...(context ? { context: Number(context) } : {}), ...more, tools: tools.map((t) => `own/${t}`) });
  const { id } = await call('runTask', task.id);
  let run;
  for (;;) { run = (await now()).runs.find((r) => r.id === id); if (!['waiting', 'running'].includes(run.state) || run.next > Date.now()) break; await new Promise((r) => setTimeout(r, 700)); }
  const steps = (await Promise.all(run.runs.map((r) => call('run', r)))).flatMap((r) => r?.steps ?? []).filter((s) => s.kind === 'tool');
  const read = { inputs: steps.map((s) => s.input), opened: steps.map((s) => s.input.url), text: steps.map((s) => String(s.output ?? '')).join('\n') };
  const said = run.state === 'done' ? checks(run, read) : [[`${run.state}: ${run.why}`, false]];
  for (const [what, good] of said) { count++; if (!good) bad++; console.log(`${good ? 'ok  ' : 'BAD '} ${name}: ${what}`); }
  console.log(`     ${((run.ended ?? Date.now()) - run.began) / 1000} s, ${run.place}, ${run.tokensIn} in, ${run.tokensOut} out, ${steps.length} tools ${run.notes.join(' ')}${said.some(([, good]) => !good) ? `\n     ${run.output.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`);
  for (let i = 0; i < 20; i++) { try { await call('removeTask', task.id); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  if (skill) await call('removeSkill', skill.name);
  if (run.made) await call('removeMade', [run.made]);
}
console.log(`${count - bad} of ${count} checks ok`);
