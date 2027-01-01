// Answers like llama-server, without a model. Used by the tests only.
import { createServer } from 'node:http';
import { live } from './live.mjs';

const option = (name) => process.argv[process.argv.indexOf(name) + 1];
if (process.argv.includes('--version')) {
  console.error('version: 9.9.9 (build 999, commit test)');
  process.exit(0);
}
if (option('-m').includes('broken')) {
  console.error('error: failed to allocate buffer of size 9000');
  process.exit(1);
}
// The graphics card has no room for this one.
const secret = process.argv.includes('--request-path') ? option('--request-path') : null;
if (secret && option('-m').includes('crowded') && !process.argv.includes('-ng')) {
  console.error('ggml_backend_cuda_buffer_type_alloc_buffer: failed to allocate');
  process.exit(1);
}
// A part of this one has no room on the graphics card.
if (option('-m').includes('half') && !process.argv.includes('--device')) console.error('0.04.157.689 I load_tensors: offloaded 10/33 layers to GPU');
// The driver of the graphics card crashes, as Windows reports it.
if (option('-m').includes('Driver') && process.env.CUDA_VISIBLE_DEVICES !== '-1') process.exit(0xc0000005);
/** A quiet 440 Hz WAV file. */
function tone(seconds, rate = 24000) {
  const count = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + count * 2);
  wav.write('RIFF'); wav.writeUInt32LE(36 + count * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(900 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * 2);
  return wav;
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let count = 0;
/** Answers like whisper-server: no key, but a secret address. */
async function whisper(request, response) {
  if (request.url === `${secret}/health`) return response.writeHead(ready ? 200 : 503).end();
  if (request.url !== `${secret}/inference`) return response.writeHead(404).end(`File Not Found (${request.url})`);
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const form = await new Response(Buffer.concat(chunks), { headers: request.headers }).formData();
  if (Buffer.from(await form.get('file').arrayBuffer()).toString('latin1', 0, 4) !== 'RIFF') return response.writeHead(400).end('Invalid request');
  const word = ([text, start, end]) => ({ word: text, start, end, t_dtw: -1, probability: 1 });
  const lines = [
    [[' Hel', 0, 0.2], ['lo', 0.2, 0.4], [' from', 0.4, 0.6], [process.argv.includes('-ng') ? ' CPU' : ' GPU', 0.6, 0.9], ['.', 1.4, 1.4]],
    [[` ${form.get('language') ?? 'auto'}`, 1.5, 1.8], [` ${form.get('prompt') ?? 'end'}`, 1.8, 2]],
  ].map((line) => line.map(word));
  const segments = lines.map((words, id) => ({ id, text: words.map((w) => w.word).join(''), start: words[0].start, end: words.at(-1).end, tokens: [1], words, temperature: 0, avg_logprob: -0.1, no_speech_prob: 0 }));
  response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ task: 'transcribe', language: 'english', duration: 2, text: segments.map((s) => `${s.text}\n`).join(''), segments }));
}
let ready = false;
setTimeout(() => (ready = true), option('-m').includes('slow') ? 60_000 : 100);

createServer(async (request, response) => {
  if (secret) return whisper(request, response);
  if (request.url === '/health') return response.writeHead(ready ? 200 : 503).end();
  if (request.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) return response.writeHead(401).end('{"error":{"message":"Invalid API Key"}}');
  if (request.url === '/v1/models') return response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ data: [{ id: option('--alias') }] }));
  if (request.url === '/props') return response.end(JSON.stringify({ voices: ['female', 'male'], chat_template_caps: { reasoning_effort_levels: option('-m').includes('Levels') ? ['low', 'medium', 'high', 'xhigh'] : [] } }));
  if (request.url === '/v1/audio/transcriptions') {
    let size = 0;
    for await (const chunk of request) size += chunk.length;
    // Long pieces take a moment, as with a real model.
    if (size > 300_000) await wait(400);
    return response.setHeader('Content-Type', 'application/json').end('{"text":"Hello from my own PC."}');
  }
  let body = '';
  for await (const chunk of request) body += chunk;
  if (request.url === '/v1/audio/speech') {
    // Reads aloud: plain samples, longer for a longer text. It says where it runs in the length of a beat.
    if (option('-m').includes('Voice')) {
      const { voice, input, speed = 1, response_format: format } = JSON.parse(body);
      if (format !== 'pcm' || !/^[ab][fm]_/.test(voice)) return response.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"bad voice or format"}}');
      if (input.includes('crash')) return process.exit(3);
      await wait(input.includes('slowly') ? 400 : 10);
      const samples = new Int16Array(Math.round((input.split(/\s+/).length * 4800) / speed)).fill(process.argv.includes('--no-mmproj-offload') ? 1000 : 2000);
      return response.setHeader('Content-Type', 'audio/pcm;rate=24000;encoding=signed-int;bits=16').end(Buffer.from(samples.buffer));
    }
    const { voice = 'female', input: said } = JSON.parse(body);
    if (!['female', 'male'].includes(voice)) return response.writeHead(400, { 'Content-Type': 'application/json' }).end(`{"error":{"message":"unknown voice ${voice}"}}`);
    response.setHeader('X-Test', encodeURIComponent(`${voice}:${said}`));
    return response.setHeader('Content-Type', 'audio/wav').end(tone(said.includes('long') ? 5 : 0.3));
  }
  if (request.url === '/v1/embeddings') {
    const { input: given, encoding_format: format } = JSON.parse(body);
    const texts = [given].flat();
    const refuse = (status, message) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: status, message, type: 'server_error' } }));
    if (!process.argv.includes('--embeddings')) return refuse(501, 'This server does not support embeddings. Start it with `--embeddings`');
    if (!texts.length) return refuse(400, '"input" must not be empty');
    // Models that read left to right have no -ub, and say it in other words.
    const steps = !process.argv.includes('-ub');
    if (steps && texts.some((t) => t.length >= Number(option('-c')))) return refuse(400, `request (${texts.find((t) => t.length >= Number(option('-c'))).length} tokens) exceeds the available context size (${option('-c')} tokens), try increasing it`);
    const long = !steps && texts.find((t) => t.length > Number(option('-ub')));
    if (long) return refuse(500, `input (${long.length} tokens) is too large to process. increase the physical batch size (current batch size: ${option('-ub')})`);
    // Counts letters, so texts with the same words come out close to each other.
    const data = texts.map((text, index) => {
      const counts = Array.from({ length: 26 }, (_, i) => [...String(text).toLowerCase()].filter((c) => c.charCodeAt(0) === 97 + i).length);
      const numbers = counts.map((n) => n / (Math.hypot(...counts) || 1));
      return { object: 'embedding', index, embedding: format === 'base64' ? Buffer.from(new Float32Array(numbers).buffer).toString('base64') : numbers };
    });
    return response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ object: 'list', model: option('--alias'), usage: { prompt_tokens: texts.length, total_tokens: texts.length }, data }));
  }
  if (request.url === '/v1/systemone') {
    const { state, questions, files = [] } = JSON.parse(body);
    const refuse = (status, message, type) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: status, message, type } }));
    if (files.length && !process.argv.includes('--mmproj')) return refuse(501, 'This server does not support image input for decisions. For a model that supports it, start it with `--mmproj`', 'not_supported_error');
    if (!questions || !Object.keys(questions).length) return refuse(400, '"questions" must be a non-empty object', 'invalid_request_error');
    if (JSON.stringify(state).length > Number(option('-ub'))) return refuse(500, `input (9999 tokens) is too large to process. increase the physical batch size (current batch size: ${option('-ub')})`, 'server_error');
    // The first answer that also stands in the text is the likely one.
    const answers = Object.fromEntries(Object.entries(questions).map(([id, { type, criteria }]) => {
      if (type === 'noul') return [id, { type, noul: 0.9 }];
      const names = Array.isArray(criteria) ? criteria.map((_, i) => String(i)) : Object.keys(criteria);
      const best = Math.max(0, (Array.isArray(criteria) ? criteria : names).findIndex((name) => JSON.stringify(state).includes(name)));
      const probabilities = Object.fromEntries(names.map((name, i) => [name, i === best ? 0.8 : 0.2 / (names.length - 1)]));
      return [id, type === 'choice' ? { type, choice: names[best], probabilities, confidence: 0.7 } : { type, score: best, legend: Object.fromEntries(criteria.map((c, i) => [i, c])), probabilities, confidence: 0.7 }];
    }));
    return response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ model: option('--alias'), answers, usage: { input_tokens: 42, output_tokens: 0 } }));
  }
  const { messages, input, stream, chat_template_kwargs: how = {}, response_format: format, text: shape, thinking_budget_tokens: room } = JSON.parse(body);
  // Like the real one: with a schema the model thinks although it is off, unless there is no room for it.
  const thinksAnyway = Boolean(format ?? shape?.format) && room !== 0;
  if (request.url === '/v1/responses') {
    if (JSON.stringify(input).includes('"input_audio"')) return response.writeHead(400, { 'Content-Type': 'application/json' }).end(`{"error":{"message":"'type' must be one of 'input_text', 'input_image', or 'input_file'"}}`);
    const id = `resp_${++count}`;
    const text = `Responses: ${typeof input === 'string' ? input : JSON.stringify(input)}`;
    const result = { id, object: 'response', output: [...(how.enable_thinking === false && !thinksAnyway ? [] : [{ type: 'reasoning', content: [{ text: 'hidden' }] }]), { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] };
    if (!stream) return response.setHeader('Content-Type', 'application/json').end(JSON.stringify(result));
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const bytes = Buffer.from([{ type: 'response.created', response: result }, { type: 'response.output_text.delta', delta: text }, { type: 'response.completed', response: result }].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
    // Cut anywhere, as a network does.
    for (let at = 0; at < bytes.length; at += 50) { response.write(bytes.subarray(at, at + 50)); await wait(1); }
    return response.end();
  }
  if (request.url.startsWith('/v1/messages')) {
    if (request.url.endsWith('count_tokens')) return response.setHeader('Content-Type', 'application/json').end('{"input_tokens":12}');
    const { extra_params: extra, tools } = JSON.parse(body);
    const last = messages.at(-1);
    const usage = { cache_read_input_tokens: 0, input_tokens: 12, output_tokens: 3 };
    const start = { id: 'chatcmpl-1', type: 'message', role: 'assistant', model: option('--alias'), stop_sequence: null };
    // Repeats what the app wrote, and says what it was asked, like the real one.
    const said = last.role === 'assistant' ? `${last.content}and on` : JSON.stringify({ how, extra, last: last.content });
    if (!stream) return response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ ...start, content: [{ type: 'text', text: said }], stop_reason: 'end_turn', stop_sequence: said.includes('stop here') ? 'stop' : null, usage }));
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const event = (data) => response.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    event({ type: 'message_start', message: { ...start, content: [], stop_reason: null, usage } });
    event({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
    event({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Hm' } });
    // Like the real one: the second block starts before the first has ended.
    event({ type: 'content_block_start', index: 1, content_block: tools ? { type: 'tool_use', id: 'x1', name: 'weather' } : { type: 'text', text: '' } });
    if (tools) for (const part of ['{', '}']) { event({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: part } }); await wait(50); }
    else event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Test reply' } });
    for (let i = 0; said.includes('long') && i < 200 && !response.destroyed; i++) { event({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: ' word' } }); await wait(20); }
    if (said.includes('break')) { await wait(50); return response.destroy(); }
    event({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: '' } });
    event({ type: 'content_block_stop', index: 0 });
    event({ type: 'content_block_stop', index: 1 });
    event({ type: 'message_delta', delta: { stop_reason: tools ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 3 } });
    event({ type: 'message_stop' });
    return response.end();
  }
  const size = messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join('')).length, 0);
  if (size > 20_000) return response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 400, type: 'exceed_context_size_error', message: 'too many tokens', n_prompt_tokens: size / 4, n_ctx: 5000 } }));
  const { tools: given, tool_choice: choice } = JSON.parse(body);
  // For agents: calls what the last question asks for, such as 'call read_file {"path":"a.txt"}', and then repeats the results.
  const from = messages.findLastIndex((m) => m.role === 'user' && typeof m.content === 'string');
  // A small model gets the result of a program in words.
  const [, told] = /\(The program was run for this\. It said:\)\n([^\n]*)/.exec(String(messages[from]?.content ?? '')) ?? [];
  if (told) return response.writeHead(200, { 'Content-Type': 'text/event-stream' }).end(`data: ${JSON.stringify({ model: option('--alias'), choices: [{ delta: { content: `I got **${told}**.` } }] })}\n\ndata: [DONE]\n\n`);
  // 'file trip.html PGgxPg==' makes a file of any text, which is given in base64.
  const files = [...String(messages[from]?.content ?? '').matchAll(/file (\S+\.\w+) ([\w+/]{8,}=*)/g)].map(([, name, text]) => ['', 'create_file', JSON.stringify({ name, text: Buffer.from(text, 'base64').toString() })]);
  const orders = files.length ? files : [...String(messages[from]?.content ?? '').matchAll(/call (\w+) (\{.*?\})/g)];
  if (orders.length && (given?.length || messages.some((m) => m.role === 'tool'))) {
    const results = messages.slice(from + 1).filter((m) => m.role === 'tool');
    const open = orders[results.length];
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const tell = (delta, more = {}) => response.write(`data: ${JSON.stringify({ model: option('--alias'), choices: [{ delta }], ...more })}\n\n`);
    tell({ reasoning_content: 'I look at the **question**.' });
    await wait(60);
    if (open) tell({ tool_calls: [{ index: 0, id: `c${results.length}`, type: 'function', function: { name: open[1], arguments: open[2] } }] });
    else if (String(messages[from].content).includes('slowly')) for (const word of ['First ', 'word, ', 'then ', 'the ', 'last.']) { tell({ content: word }); await wait(700); }
    else tell({ content: `I got **${results.map((m) => m.content.split('\n')[0]).join(', ')}**.` });
    tell({}, { timings: { prompt_n: 20, cache_n: 0, predicted_n: 9, predicted_per_second: 41.5 } });
    return response.end('data: [DONE]\n\n');
  }
  // Tools that only the page of the app gives. They change nothing until a question asks for a file or fits a skill.
  const own = given?.length > 0 && given.every((t) => ['use_skill', 'create_file', 'edit_file', 'run_skill_program', 'install_package', 'web_search', 'read_web_page', 'youtube_video', 'weather', 'current_time', 'calculate'].includes(t.function.name));
  if ((given?.length && !own) || choice === 'none') {
    const free = choice !== 'none';
    // Like the real one.
    if (free && format) return response.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"Cannot use response_format or json_schema with tools."}}');
    const message = free && JSON.stringify(messages).includes('use a tool') ? { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'look', arguments: '{}' } }] } : { content: format ? '{"a":1}' : 'Without a schema' };
    if (!stream) return response.end(JSON.stringify({ choices: [{ message, finish_reason: message.content ? 'stop' : 'tool_calls' }] }));
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const delta of [{ role: 'assistant' }, message, {}]) { response.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`); await wait(5); }
    return response.end('data: [DONE]\n\n');
  }
  if (!stream) return response.end(JSON.stringify({ choices: [{ message: { content: 'Chat completions reply', ...(thinksAnyway ? { reasoning_content: 'Hm' } : {}) } }] }));
  const asked = JSON.stringify(messages.at(-1).content);
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const say = (delta, more = {}) => response.write(`data: ${JSON.stringify({ choices: [{ delta }], ...more })}\n\n`);
  // The name of a chat. Most tests look for the first words, so only this one gets a better name.
  if (asked.includes('give this chat a short title')) { if (JSON.stringify(messages).includes('sailing')) say({ content: '**Title:** "Sailing to Skye"' }); return response.end('data: [DONE]\n\n'); }
  // Thoughts that take their time, for the panel in which they pass by.
  if (how.enable_thinking && asked.includes('slow thoughts')) for (const part of Array(3).fill('The train leaves at ten past nine, and the walk to the station takes a quarter of an hour.\n\nSo the person has to leave before five to nine. **But** the question also says that the ticket is not bought yet, which takes a few minutes more.\n\n- With a queue it may be ten minutes.\n- Without one it is two.\n\nTo be safe, a quarter to nine is the better answer. ').join('').match(/\S+\s+/g)) { say({ reasoning_content: part }); await wait(35); }
  if (how.enable_thinking) say({ reasoning_content: `Checking the **question**.${asked.includes('much thinking') ? Array.from({ length: 40 }, (_, i) => `\n\nstep ${i + 1}`).join('') : ''}` });
  for (let i = 0; asked.includes('long') && i < 500 && !response.destroyed; i++) { say({ content: 'word ' }, { timings: { predicted_n: i + 1, predicted_per_second: 41.5 } }); await wait(20); }
  // A fast model that does not come to an end: about 200 words a second, with lists and bold words.
  if (asked.includes('a torrent')) for (let i = 0; i < 6000 && !response.destroyed; i++) { say({ content: i % 40 ? `word${i} ` : `\n- **Point ${i}** with \`code\` ` }); if (i % 2) await wait(5); }
  if (asked.includes('formula')) for (const part of ['So \\( \\fr', 'ac{2}{3} \\times 12 = 8 \\) holds.\n\n\\[\nx', '^2 = 4\n\\]\n\nIt costs $5.\n\n']) { say({ content: part }); await wait(20); }
  if (asked.includes('which level')) say({ content: `Level: ${JSON.parse(body).reasoning_effort}. ` });
  if (asked.includes('show page')) say({ content: '```html\n<!doctype html>\n<title>Tide clock</title>\n<h1>High at nine</h1>\n```\n\n' });
  if (asked.includes('show code')) say({ content: '```python\n# note\nprint("hi")\n```\n\n' });
  say({ content: asked.includes('input_audio') ? 'I hear a sound. It is short.' : asked.includes('image_url') ? 'I see an image.' : 'Test reply with `code`.' });
  say({}, { timings: { predicted_n: 6, predicted_per_second: 41.5 } });
  response.end('data: [DONE]\n\n');
}).on('upgrade', (request, socket) => {
  if (request.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  if (request.headers.upgrade === 'websocket') return live(request, socket);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: test\r\nConnection: Upgrade\r\n\r\n');
  socket.on('data', (data) => socket.write(`echo ${data}`));
  socket.on('error', () => {});
}).listen(Number(option('--port')), option('--host'));
