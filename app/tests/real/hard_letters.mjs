// Files with the letters that break streamed tool calls in other apps: node tests/real/hard_letters.mjs <address of the page>
import { httpChat } from '../../src/lib/backend/sse.ts';
const page = process.argv[2]; const modelId = (await (await fetch(`${page}/app/call/overview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' })).json()).result.status.modelId;
const chat = httpChat('/app/chat', (path, init) => fetch(page + path, init)); let bad = 0;
const tests = [
  ['apostrophes', "Make a text file called note.txt with exactly this line: It's Meera's boat, don't touch Tom's ropes.", /It's Meera's boat, don't touch Tom's ropes/],
  ['double quotes', 'Make a text file called q.txt with exactly this line: She said "come at nine" and left.', /She said "come at nine" and left/],
  ['backslashes', 'Make a text file called path.txt with exactly this line: C:\\Users\\Meera\\new\\table.txt', /C:\\Users\\Meera\\new\\table\.txt/],
  ['emoji and scripts', 'Make a text file called m.txt with exactly this line: 🙂👍🏽 नमस्ते 日本 €', /🙂👍🏽 नमस्ते 日本 €/],
  ['program with both quotes', 'Make a Python file hello.py that prints the text: it\'s "fine"', /it\\?'s \\?"fine/],
  ['web page', 'Make an HTML file with a button that shows the alert: Don\'t panic!', /<button[\s\S]*panic/i],
  ['marks and braces', 'Make a text file called c.txt with exactly this line: { "a": [1, 2], <b> & {{x}} }', /\{ ?"a": \[1, 2\], <b> & \{\{x\}\} ?\}/],
];
for (const [name, text, want] of tests) for (const effort of ['off', 'on']) {
  let files = [], said = '', error = '';
  try { for await (const d of chat({ modelId, effort, makes: true, messages: [{ id: '1', role: 'user', text }] }, AbortSignal.timeout(60_000))) { if (d.type === 'file') files.push(d.file); if (d.type === 'text') said += d.text; } } catch (e) { error = e.message; }
  const ok = !error && files.length === 1 && want.test(files[0].text); if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'BAD ', name, `thinking ${effort}`, ok ? '' : JSON.stringify({ error, files, said: said.slice(0, 160) }).slice(0, 420));
}
console.log(bad ? `${bad} of ${tests.length * 2} wrong` : 'all good');
