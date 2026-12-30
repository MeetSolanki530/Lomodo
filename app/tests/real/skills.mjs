// Skills, projects, files and ratings with a real model, and skills with both official packages.
// node tests/real/skills.mjs <address of the page> <address of the API with /v1> <key> <model> [folder with @anthropic-ai/sdk]
import { createRequire } from 'node:module';
import { join } from 'node:path';
import OpenAI from 'openai';
import { httpChat } from '../../src/lib/backend/sse.ts';
import { writeZip } from '../../src/lib/zip.ts';

const [page, api, key, model, sdk] = process.argv.slice(2);
const call = async (name, ...args) => { const r = await fetch(`${page}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const { result, error } = await r.json(); if (error) throw new Error(error.message); return result; };
const bytes = (text) => new TextEncoder().encode(text);
let bad = 0;
const check = (name, good, saw = '') => { if (!good) bad++; console.log(`${good ? 'ok  ' : 'BAD '} ${name}${saw ? `: ${String(saw).replace(/\s+/g, ' ').slice(0, 170)}` : ''}`); };
const id = (await call('overview')).status.modelId;
const chat = httpChat('/app/chat', (path, init) => fetch(page + path, init));
async function ask(text, more = {}, before = []) {
  const got = { text: '', files: [], skills: [] };
  for await (const d of chat({ modelId: id, effort: 'off', messages: [...before, { id: '1', role: 'user', text, ...(more.files ? { files: more.files } : {}) }], ...more }, AbortSignal.timeout(90_000))) {
    if (d.type === 'text') got.text += d.text; else if (d.type === 'file') got.files.push(d.file); else if (d.type === 'skill') got.skills.push(d.name);
  }
  return got;
}
const words = (t) => t.trim().split(/\s+/).length;
const NAMES = ['real-pirate', 'real-sum'];
const clean = async () => { for (const s of await call('skills')) if (/^(real|sdk)-/.test(s.name)) await call('removeSkill', s.name).catch(() => {}); for (const p of await call('projects')) if (p.name === 'Real test') await call('removeProject', p.id, 'delete'); await call('removeChat', 'real-chat'); };
await clean();
try {
  await call('saveSkill', null, { name: NAMES[0], description: 'Answers like a pirate. Use it when somebody wants to talk like a pirate.', text: 'Begin every answer with the word "Ahoy". Keep it to one sentence.' });
  await call('saveSkill', null, { name: NAMES[1], description: 'Adds up receipts. Use it for receipts and prices.', text: 'Use the form in references/form.md.' });
  await call('addSkillFile', NAMES[1], { path: 'references/form.md', data: Buffer.from('Write exactly one line: TOTAL= and then the sum with two decimals.').toString('base64') });
  const pirate = await ask('What is the capital of Italy?', { skills: [NAMES[0]] });
  check('a skill is followed', /ahoy/i.test(pirate.text) && /rome/i.test(pirate.text), pirate.text);
  const plain = await ask('What is the capital of Italy?');
  check('without it, it is not', !/ahoy/i.test(plain.text), plain.text);
  const sum = await ask('Bread 4.10 and cheese 5.60', { skills: [NAMES[1]] });
  // Its form counts here: a small model may add up wrongly.
  check('a file of a skill is read', /^\W*TOTAL\s*=\s*\**\d+\.\d\d\W*$/.test(sum.text), sum.text);
  await call('setSkill', NAMES[0], { auto: true });
  const chose = await ask('Talk like a pirate: what is the sea?', { choose: true, effort: 'on' });
  check('the model chooses a fitting skill', chose.skills.includes(NAMES[0]), `${chose.skills} ${chose.text}`);

  await call('saveProject', { id: 'real-project', name: 'Real test', colour: '#5b8fd6', instructions: 'Always answer in German.', skills: [], files: [] });
  await call('addProjectFile', 'real-project', { name: 'engine.md', bytes: 60, text: 'The engine of the boat Kestrel takes 2.8 litres of oil, grade 15W-40.' });
  const oil = await ask('How much oil does the engine take, and which grade?', { project: 'real-project' });
  check('a project gives its file and instructions', /2[.,]8/.test(oil.text) && /15W/i.test(oil.text) && /(liter|öl|motor|nimmt|benötigt|braucht)/i.test(oil.text), oil.text);
  const none = await ask('Which oil does the gearbox take? Is that in the files?', { project: 'real-project' });
  check('it says what the files do not hold', /(nicht|kein)/i.test(none.text), none.text);

  const notes = await ask('Which berth is it?', { files: [{ name: 'notes.txt', text: 'Kestrel lies at berth 27.\nThe key is with Anna.' }] });
  check('a text file of a question is read', /27/.test(notes.text), notes.text);

  const made = await ask('Make a CSV file with three fruits and their colours. Columns: fruit, colour.', { makes: true });
  check('it makes a file', made.files.length === 1 && /\.csv$/.test(made.files[0].name) && made.files[0].text.trim().split('\n').length >= 4, JSON.stringify(made));
  const more = await ask('Add a fourth fruit to the file.', { makes: true }, [{ id: 'a', role: 'user', text: 'Make a CSV file with three fruits.' }, { id: 'b', role: 'assistant', text: 'Done.', made: made.files }]);
  check('and changes it later', more.files.length >= 1 && more.files.at(-1).text.trim().split('\n').length >= 5, JSON.stringify(more.files));

  const question = 'How does a refrigerator keep food cold?';
  const long = await ask(question, { learn: true });
  await call('saveChat', { id: 'real-chat', title: 'real', updated: 1, messages: [] });
  await call('rate', { id: 'real-1', chat: 'real-chat', question, answer: long.text, good: false, reasons: ['long'], note: 'At most two sentences, please.', all: true });
  const short = await ask('How does a car engine work?', { learn: true });
  const usual = await ask('How does a car engine work?', { learn: false });
  check('a rating for all answers changes others', words(short.text) < words(usual.text) * 0.6, `${words(short.text)} words, without it ${words(usual.text)}`);
  await call('removeRating', 'real-1');
  await call('rate', { id: 'real-2', chat: 'real-chat', question: 'Write a mail to my landlord about the broken boiler', answer: 'Dear Ms Hill,\n\nthe boiler in flat 4 is broken since Monday.\n\nBest, Meera', good: false, reasons: ['missed'], note: 'Always name flat 4 and sign with Meera.', all: false });
  const mail = await ask('Write a short mail to my landlord, the boiler is broken again', { learn: true });
  check('one for a question comes back with a question like it', /flat 4/i.test(mail.text) && /Meera/.test(mail.text), mail.text);
  const far = await ask('Name three planets.', { learn: true });
  check('and stays away from others', !/flat 4|Meera/.test(far.text), far.text);

  // The official packages.
  const zip = (name) => writeZip([{ path: `${name}/SKILL.md`, data: bytes(`---\nname: ${name}\ndescription: Answers like a pirate.\n---\nBegin every answer with the word "Ahoy".`) }]);
  const openai = new OpenAI({ baseURL: api, apiKey: key });
  const one = await openai.skills.create({ files: [new File([zip('sdk-openai')], 'sdk-openai.zip')] });
  check('OpenAI: skills.create', one.object === 'skill' && one.id === 'sdk-openai' && one.default_version === '1', JSON.stringify(one));
  const two = await openai.skills.versions.create(one.id, { files: [new File([zip('sdk-openai')], 'sdk-openai.zip')] });
  check('OpenAI: versions.create and list', two.version === '2' && (await openai.skills.versions.list(one.id)).data[0].version === '2', JSON.stringify(two));
  const listed = []; for await (const s of openai.skills.list({ limit: 1 })) listed.push(s.id);
  check('OpenAI: list goes through the pages', listed.includes('sdk-openai') && new Set(listed).size === listed.length, listed);
  check('OpenAI: retrieve and content', (await openai.skills.retrieve(one.id)).name === one.name && (await (await openai.skills.content.retrieve(one.id)).arrayBuffer()).byteLength > 100);
  const shell = (skills) => openai.responses.create({ model, input: 'What is the capital of Italy?', reasoning: { effort: 'none' }, tools: [{ type: 'shell', environment: { type: 'container_auto', skills } }] });
  const said = await shell([{ type: 'skill_reference', skill_id: one.id, version: 'latest' }]);
  check('OpenAI: skill_reference', /ahoy/i.test(said.output_text), said.output_text);
  const inline = await shell([{ type: 'inline', name: 'sdk-inline', description: 'Pirate', source: { type: 'base64', media_type: 'application/zip', data: Buffer.from(zip('sdk-inline')).toString('base64') } }]);
  check('OpenAI: inline', /ahoy/i.test(inline.output_text), inline.output_text);
  let streamed = '';
  for await (const e of await openai.responses.create({ model, input: 'Say hello.', stream: true, reasoning: { effort: 'none' }, tools: [{ type: 'shell', environment: { type: 'container_auto', skills: [{ type: 'skill_reference', skill_id: one.id }] } }] })) if (e.type === 'response.output_text.delta') streamed += e.delta;
  check('OpenAI: streamed', /ahoy/i.test(streamed), streamed);
  const refused = async (work) => { try { await work(); return 'no error'; } catch (e) { return `${e.status} ${e.code ?? e.error?.error?.code ?? ''} ${e.message}`; } };
  check('OpenAI: an unknown skill is a 404', /^404 skill_not_found/.test(await refused(() => shell([{ type: 'skill_reference', skill_id: 'nothing' }]))));
  check('OpenAI: a shell without skills is refused with the reason', /^400 shell_not_supported/.test(await refused(() => shell([]))));
  check('OpenAI: delete', (await openai.skills.delete(one.id)).deleted === true);

  if (sdk) {
    const { default: Anthropic, toFile } = await import(`file:///${createRequire(join(sdk, 'x.js')).resolve('@anthropic-ai/sdk').replaceAll('\\', '/')}`);
    const claude = new Anthropic({ baseURL: api.replace(/\/v1$/, ''), apiKey: key });
    const made = await claude.skills.create({ files: [await toFile(Buffer.from('---\nname: sdk-claude\ndescription: Answers like a pirate.\n---\nBegin every answer with the word "Ahoy".'), 'sdk-claude/SKILL.md')] });
    check('Anthropic: skills.create from the files of a folder', made.type === 'skill' && made.id === 'sdk-claude' && made.source.type === 'custom' && /^skver_/.test(made.latest_version_id), JSON.stringify(made));
    const all = []; for await (const s of claude.skills.list({ limit: 1 })) all.push(s.id);
    check('Anthropic: list goes through the pages', all.includes('sdk-claude') && new Set(all).size === all.length, all);
    const version = await claude.skills.versions.retrieve(made.latest_version_id, { skill_id: made.id });
    check('Anthropic: versions.retrieve', version.type === 'skill_version' && version.skill_id === made.id, JSON.stringify(version));
    const send = (skills) => claude.messages.create({ model, max_tokens: 300, container: { skills }, tools: [{ type: 'code_execution_20260521', name: 'code_execution' }], messages: [{ role: 'user', content: 'What is the capital of Italy?' }] });
    const reply = await send([{ type: 'custom', skill_id: made.id, version: 'latest' }]);
    const words2 = reply.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    check('Anthropic: container.skills', /ahoy/i.test(words2) && reply.stop_reason === 'end_turn', words2);
    const live = claude.messages.stream({ model, max_tokens: 300, container: { skills: [{ type: 'custom', skill_id: made.id }] }, tools: [{ type: 'code_execution_20260521', name: 'code_execution' }], messages: [{ role: 'user', content: 'Say hello.' }] });
    check('Anthropic: streamed', /ahoy/i.test(await live.finalText()));
    const why = await refused(() => send([{ type: 'anthropic', skill_id: 'pptx', version: 'latest' }]));
    check('Anthropic: its own skills are refused with the reason', /^400/.test(why) && /runs at Anthropic/.test(why), why);
    const gone = await claude.skills.delete(made.id);
    check('Anthropic: delete', gone.type === 'skill_deleted' && gone.skill_id === made.id, JSON.stringify(gone));
  }
} finally { await clean(); }
console.log(bad ? `${bad} wrong` : 'all good');
process.exitCode = bad ? 1 : 0;
