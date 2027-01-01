// Artifacts with a real model: does it make them when it should, in the right form, and does it change only what is asked?
// node tests/real/artifacts.mjs <address of the page> [rounds]. The model in use is taken. A page with a lock needs APP_PAGE_KEY.
import { lookOf } from '../../src/lib/looks.ts';
import { writeFileSync } from 'node:fs';
import { httpChat } from '../../src/lib/backend/sse.ts';
import { partFrom, replaced, wishFor } from '../../src/lib/rewrite.ts';
import { wantsFile } from '../../src/lib/wants.ts';
import { chromium } from '@playwright/test';

const [page, rounds = '1'] = process.argv.slice(2);
const headers = process.env.APP_PAGE_KEY ? { 'x-lomodo-page': process.env.APP_PAGE_KEY } : {};
const get = (path, init = {}) => fetch(page + path, { ...init, headers: { ...init.headers, ...headers } });
const call = async (name, ...args) => (await (await get(`/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })).json()).result;
const modelId = (await call('overview')).status.modelId;
const chat = httpChat('/app/chat', get);
let [bad, count] = [0, 0];
const check = (name, good, saw = '') => { count++; if (!good) bad++; console.log(`${good ? 'ok  ' : 'BAD '} ${name}${saw ? `: ${String(saw).replace(/\s+/g, ' ').slice(0, 210)}` : ''}`); };
const user = (text) => ({ id: 'u', role: 'user', text });
async function ask(messages) {
  const got = { text: '', made: [], full: false };
  const began = Date.now();
  for await (const d of chat({ modelId, effort: 'off', messages, makes: wantsFile(messages) }, AbortSignal.timeout(120_000))) { if (d.type === 'text') got.text += d.text; else if (d.type === 'file') got.made.push(d.file); else if (d.type === 'full') got.full = true; }
  // As in the app: what was only written down becomes a file too (wholeIn in artifacts.ts, which needs a browser).
  const [, type, text] = /^```(html|svg)\n([\s\S]*?)\n```\s*$/m.exec(got.text) ?? [];
  if (!got.made.length && type && wantsFile(messages) && (type === 'svg' ? /^\s*<svg[\s\S]*<\/svg>\s*$/ : /<(?:!doctype|html|body)/i).test(text)) got.made.push({ name: `written.${type}`, text });
  if (process.env.OUT) for (const f of got.made) writeFileSync(`${process.env.OUT}/${Date.now()}-${f.name}`, f.text);
  return { ...got, s: ((Date.now() - began) / 1000).toFixed(1) };
}
async function change(name, text, part, wish) {
  let said = '';
  for await (const d of chat({ modelId, effort: 'off', messages: [user(wishFor(name, text, part, wish))] }, AbortSignal.timeout(120_000))) if (d.type === 'text') said += d.text;
  const old = text.slice(part.start, part.end);
  const now = partFrom(said, old);
  return now === null ? null : { now, all: replaced(text, part, now) };
}
const browser = await chromium.launch({ channel: 'msedge' });
async function headingOf(html) { const page = await browser.newPage(); try { await page.setContent(html); return await page.evaluate(() => { const h = document.querySelector('h1, h2, h3'); return h && getComputedStyle(h).color; }); } finally { await page.close(); } }
const isBlue = (colour) => { const [red = 0, green = 0, blue = 0] = colour.match(/\d+/g)?.map(Number) ?? []; return blue > red + 40 && blue > green; };
const brief = (r) => `${r.s} s, ${r.made.map((f) => `${f.name} (${f.text.length})`).join(' ') || `no file, said "${r.text.slice(0, 90)}"`}`;
for (let round = 1; round <= Number(rounds); round++) {
  const site = await ask([user('Build a small web page for my bakery "Crust" with the opening hours 7 to 13 and a button that shows a greeting.')]);
  const html = site.made.at(-1);
  check('a web page', html && lookOf(html.name) === 'page' && /<(?:html|body|h1)/i.test(html.text) && /crust/i.test(html.text), brief(site));
  check('  works without the internet', html && !/(?:src|href)=["']https?:/i.test(html.text));
  // Small models often forget what the button should do. That says something about the model, and not about the app.
  console.log(`     its button does something: ${html && /onclick|addEventListener/i.test(html.text) ? 'yes' : 'no'}`);
  if (html) {
    const next = await ask([user('Build a web page for my bakery.'), { id: 'a', role: 'assistant', text: 'Here it is.', made: [html] }, user('Make the heading blue.')]);
    const two = next.made.at(-1);
    check('  the same file is changed when asked', two?.name.toLowerCase() === html.name.toLowerCase() && two.text !== html.text && /crust/i.test(two.text), brief(next));
    // Whether it is really blue on the screen. Small models like to change a rule that fits no heading, and say that it is done.
    const [was, is] = [await headingOf(html.text), two && await headingOf(two.text)];
    console.log(`     the heading was ${was} and is ${is}: ${is && is !== was && isBlue(is) ? 'really blue' : 'NOT blue, a mistake of the model'}`);
  }
  const report = await ask([user('Write a short report about why cities plant trees, as a Word document.')]);
  const doc = report.made.at(-1);
  check('a report for Word', doc && lookOf(doc.name) === 'words' && doc.text.length > 200 && /^#|\n#/.test(doc.text), brief(report));
  const table = await ask([user('Make a CSV file with three fruits and their colours.')]);
  check('a table', table.made.at(-1) && lookOf(table.made.at(-1).name) === 'table' && table.made.at(-1).text.trim().split('\n').length === 4, `${brief(table)} ${table.made.at(-1)?.text}`);
  const drawing = await ask([user('Draw a simple house as an SVG drawing.')]);
  check('a drawing', drawing.made.at(-1) && lookOf(drawing.made.at(-1).name) === 'picture' && /<svg[\s\S]*<\/svg>/.test(drawing.made.at(-1).text), brief(drawing));
  const plain = await ask([user('Why is the sky blue?')]);
  check('a normal question makes no file', !plain.made.length && plain.text.length > 40, brief(plain));

  const text = '# Plan\n\nThe shelf goes in beside the door the week before, staff run two test mornings with orders from the team, and the first customers see it in the app on a Monday, when the morning line is at its worst.\n\nThen the rollout goes wave by wave, one week apart.\n';
  const start = text.indexOf('The shelf');
  const part = { start, end: text.indexOf('\n\nThen') };
  const short = await change('plan.md', text, part, 'Turn this into a bullet list');
  check('a marked part is changed', short && (short.now.match(/^\s*[-*] /gm) ?? []).length > 1 && /monday/i.test(short.now), short?.now);
  check('  nothing else is changed', short && short.all.startsWith('# Plan\n\n') && short.all.endsWith('\n\nThen the rollout goes wave by wave, one week apart.\n'));
  check('  only the part came back', short && !/^(?:here|sure|certainly)|<file|```|then the rollout/i.test(short.now));
  const gu = await change('plan.md', text, { start: text.indexOf('Then'), end: text.length }, 'Translate this into Hindi');
  check('a part in another language', gu && /[\u0900-\u097f]{3}/.test(gu.now), gu?.now);
  const page1 = '<!doctype html>\n<html><head><style>h1 { color: black; }</style></head>\n<body><h1>Crust</h1><p>Open 7 to 13</p></body></html>\n';
  const red = await change('index.html', page1, { start: 0, end: page1.length }, 'Make the heading red');
  check('a whole page is changed', red && /red|#f00|#ff0000/i.test(red.now) && /<\/html>\s*$/i.test(red.now) && /Open 7 to 13/.test(red.now), red?.now);
}
await browser.close();
console.log(`${count - bad} of ${count}`);
process.exit(bad ? 1 : 0);
