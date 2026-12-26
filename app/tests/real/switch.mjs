// Lets requests choose the model, with real models: node switch.mjs <address with /v1> <api key> <model> <model> [...]
// Each model answers in the way it can. Needs a running Lomodo with "Load it" in the settings.
const [address, key, ...models] = process.argv.slice(2);
let wrong = 0;
const check = (name, ok, seen = '') => { if (!ok) wrong++; console.log(ok ? 'ok  ' : 'FAIL', name, seen); };
const call = async (path, body) => {
  const began = performance.now();
  const response = await fetch(address + path, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: response.status, ms: Math.round(performance.now() - began), body: await response.json() };
};
const list = async () => (await call('/models')).body.data;
const known = Object.fromEntries((await list()).map((m) => [m.id, m.architecture.output_modalities]));
const ask = (model) => (known[model].includes('text')
  ? call('/chat/completions', { model, max_tokens: 200, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: 'user', content: 'What is the capital of Norway? One word.' }] })
  : call('/systemone', { model, state: 'I was charged twice.', questions: { billing: { type: 'noul', instructions: 'Is this about money?' } } }));
const said = ({ body }) => body.choices?.[0].message.content.trim() ?? body.answers?.billing.noul ?? JSON.stringify(body);
const isLoaded = async () => (await list()).filter((m) => m.status.value === 'loaded').map((m) => m.id);

for (const model of [...models, models[0]]) {
  const first = await ask(model);
  const again = await ask(model);
  check(`${model} is loaded and answers`, first.status === 200 && again.status === 200 && (await isLoaded()).join() === model, `${first.ms} ms, then ${again.ms} ms: ${said(first)}`);
}
// A long answer is not cut by a request for another model.
const long = call('/chat/completions', { model: models[0], max_tokens: 300, messages: [{ role: 'user', content: 'Write a story about a lighthouse.' }] });
await new Promise((done) => setTimeout(done, 500));
const [story, other] = await Promise.all([long, ask(models[1])]);
check('a long answer ends before the change', story.status === 200 && story.body.usage.completion_tokens > 100 && other.status === 200, `${story.body.usage?.completion_tokens} tokens, the other waited ${other.ms} ms`);
const mixed = await Promise.all([0, 1, 0, 1].map((i) => ask(models[i])));
check('four requests for two models at once', mixed.every((r) => r.status === 200), mixed.map((r) => `${r.ms} ms`).join(', '));
console.log(wrong ? `${wrong} wrong` : 'all right');
process.exit(wrong ? 1 : 0);
