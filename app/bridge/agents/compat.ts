import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { Agent, Run, RunEvent } from '../../src/lib/backend/agents.ts';
import { ApiError } from '../api/errors.ts';
import { json } from '../api/http.ts';
import { type Say, spokenAnswer, spokenStream, voiceOf, withSpoken } from '../api/voiced.ts';
import type { Runner } from './runner.ts';

type Item = Record<string, unknown>;
interface History { history(id: string): Item[] | null; addResponse(input: Item[], response: { id: string; output: Item[]; previous_response_id?: string | null }): void }
const newId = (kind: string) => `${kind}_${randomBytes(18).toString('hex')}`;

const refuse = (message: string, param = 'input') => { throw new ApiError(400, 'agent_not_supported', message, param); };
const words = (parts: Item[]) => parts.map((p) => (p.type === 'text' ? String(p.text) : '')).filter(Boolean).join('\n');

/** The parts of a message in the form of chat completions, from any of the three APIs. Text alone stays text. */
function partsOf(content: unknown): Item[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (!Array.isArray(content)) return [];
  return content.flatMap((part: Item): Item[] => {
    const source = (part?.source ?? {}) as { type?: string; media_type?: string; data?: string; url?: string };
    switch (part?.type) {
      case 'text': case 'input_text': case 'output_text': return [{ type: 'text', text: String(part.text ?? '') }];
      case 'refusal': return [{ type: 'text', text: String(part.refusal ?? '') }];
      case 'image_url': case 'input_audio': return [part];
      case 'input_image': return typeof part.image_url === 'string' ? [{ type: 'image_url', image_url: { url: part.image_url } }] : refuse("Send the picture as a data URL in 'image_url'.");
      case 'image': return [{ type: 'image_url', image_url: { url: source.type === 'base64' ? `data:${source.media_type};base64,${source.data}` : source.type === 'url' ? source.url : refuse("An image needs a source of the type 'base64' or 'url'.", 'messages') } }];
      case 'document': return source.type === 'text' ? [{ type: 'text', text: [part.title, source.data].filter(Boolean).join('\n') }] : refuse('Only plain text documents can be read. Send the text of a PDF instead.', 'messages');
      case 'input_file': case 'file': return refuse('Files are not read by agents. Send their text, or give the agent a folder with file tools.');
      default: return refuse(`'${part?.type}' cannot be given to an agent. Send text, pictures or sound.`);
    }
  });
}
const contentOf = (content: unknown): string | Item[] => { const parts = partsOf(content); return parts.every((p) => p.type === 'text') ? words(parts) : parts; };

/** The input of a run: parts, or a list of messages of which the last is the question. */
export function inputOf(input: unknown): { input: string; content?: Item[] } {
  if (!Array.isArray(input) || !input.length) throw new ApiError(400, 'invalid_input', "'input' must be a text, or a list of parts with text, pictures and sound.", 'input');
  const parts = partsOf((input as Item[]).some((i) => i?.role) ? (input as Item[]).at(-1)!.content : input);
  return { input: words(parts), content: parts };
}

/** Lets programs made for OpenAI or Anthropic use an agent like a model. */
export async function answerAs(form: 'chat' | 'responses' | 'messages', agent: Agent, body: Item, runner: Runner, log: History, say: Say | null, response: ServerResponse) {
  if (Array.isArray(body.tools) && body.tools.length) throw new ApiError(400, 'agent_not_supported', 'An agent uses its own tools. Leave out tools.', 'tools');
  const previous = form === 'responses' ? (body.previous_response_id as string | null | undefined) : null;
  const voice = form === 'chat' ? voiceOf(body) : null;
  if (voice && !say) throw new ApiError(400, 'speech_not_supported', 'Agents cannot speak here.', 'modalities');
  const given = form === 'chat' ? withSpoken(body.messages) : form === 'messages' ? body.messages : typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input;
  if (!Array.isArray(given)) throw new ApiError(400, 'invalid_input', form !== 'responses' ? "'messages' must be a list." : 'The input must be text or a list.', form !== 'responses' ? 'messages' : 'input');
  const earlier = previous ? log.history(previous) : [];
  if (!earlier) throw new ApiError(400, 'previous_response_not_found', `Previous response with id '${previous}' not found.`, 'previous_response_id');
  const all = [...earlier, ...(given as Item[])].filter((m) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system' || m.role === 'developer')).map((m) => ({ role: String(m.role), content: contentOf(m.content) }));
  const extra = [form === 'responses' && typeof body.instructions === 'string' ? body.instructions : form === 'messages' ? words(partsOf(body.system)) : '', ...all.filter((m) => m.role === 'system' || m.role === 'developer').map((m) => words(partsOf(m.content)))].filter(Boolean).join('\n\n');
  const talk = all.filter((m) => m.role === 'user' || m.role === 'assistant');
  const last = talk.pop();
  if (last?.role !== 'user' || !(typeof last.content === 'string' ? last.content.trim() : last.content.length)) throw new ApiError(400, 'invalid_input', 'The last message must be from the user.', form !== 'responses' ? 'messages' : 'input');

  const model = `agent/${agent.name}`;
  const created = Math.floor(Date.now() / 1000);
  const id = newId({ chat: 'chatcmpl', responses: 'resp', messages: 'msg' }[form]);
  const item = newId('msg');
  const write = (event: Item) => { if (!response.destroyed) response.write(form === 'chat' ? `data: ${JSON.stringify(event)}\n\n` : `event: ${event.type}\ndata: ${JSON.stringify(form === 'messages' ? event : { ...event, sequence_number: count++ })}\n\n`); };
  let count = 0;
  let said = '';
  const usage = ({ tokensIn, tokensOut }: Run) => (form === 'chat' ? { prompt_tokens: tokensIn, completion_tokens: tokensOut, total_tokens: tokensIn + tokensOut } : { input_tokens: tokensIn, output_tokens: tokensOut, total_tokens: tokensIn + tokensOut });
  const message = (text: string, status = 'completed') => ({ id: item, type: 'message', role: 'assistant', status, content: status === 'completed' ? [{ type: 'output_text', text, annotations: [] }] : [] });
  const whole = (status: string, output: Item[], more: Item = {}) => ({ id, object: 'response', created_at: created, status, model, output, parallel_tool_calls: false, tools: [], tool_choice: 'auto', error: null, incomplete_details: null, instructions: body.instructions ?? null, previous_response_id: previous ?? null, metadata: body.metadata ?? {}, ...more });

  const asked = typeof last.content === 'string' ? { input: last.content } : { input: words(last.content), content: last.content };
  let run: Run;
  try { run = runner.start({ agentId: agent.id, input: asked.input }, { by: 'api', before: talk, extra, alone: true, content: asked.content }); } catch (error) { throw new ApiError(400, 'invalid_request', (error as Error).message, form === 'responses' ? 'input' : 'messages'); }
  const control = new AbortController();
  response.once('close', () => control.abort());
  response.once('close', () => { if (!response.writableEnded) runner.stop(run.id); });
  const failed = (ended: Run) => new ApiError(500, 'agent_failed', ended.error ?? 'The agent was stopped.');
  const finish = (ended: Run, text: string) => {
    const result = whole('completed', [message(text)], { usage: usage(ended), metadata: { ...(body.metadata as Item | undefined), run_id: ended.id } });
    if (body.store !== false) log.addResponse(given as Item[], result);
    return result;
  };
  /** Anthropic's form of the answer. */
  const letter = (content: Item[], reason: string | null, { tokensIn, tokensOut }: Pick<Run, 'tokensIn' | 'tokensOut'>): Item => ({ id, type: 'message', role: 'assistant', model, content, stop_reason: reason, stop_sequence: null, usage: { input_tokens: tokensIn, output_tokens: tokensOut } });
  if (body.stream !== true) {
    const ended = await runner.done(run.id);
    if (ended.state !== 'done') throw failed(ended);
    if (form === 'messages') return json(response, 200, letter([{ type: 'text', text: ended.output }], 'end_turn', ended));
    if (form === 'responses') return json(response, 200, finish(ended, ended.output));
    const answer = { id, object: 'chat.completion', created, model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: ended.output } }], usage: usage(ended), run_id: ended.id };
    return json(response, 200, voice ? await spokenAnswer(answer, voice, say!, control.signal) : answer);
  }

  // Read out when it is complete.
  if (voice) {
    const ended = await runner.done(run.id);
    if (ended.state !== 'done') throw failed(ended);
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const frame = { id, object: 'chat.completion.chunk', created, model };
    const lines = [{ ...frame, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] }, { ...frame, choices: [{ index: 0, delta: { content: ended.output }, finish_reason: null }] }, { ...frame, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], run_id: ended.id }];
    return await spokenStream((async function* () { for (const line of lines) yield Buffer.from(`data: ${JSON.stringify(line)}\n`); })(), response, voice, say!, control.signal);
  }
  response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  const chunk = (delta: Item, reason: string | null = null, more: Item = {}) => write({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: reason }], ...more });
  const tell = (text: string) => { said += text; if (form === 'chat') chunk({ content: text }); else if (form === 'messages') write({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }); else write({ type: 'response.output_text.delta', item_id: item, output_index: 0, content_index: 0, delta: text }); };
  if (form === 'chat') chunk({ role: 'assistant', content: '' });
  else if (form === 'messages') {
    write({ type: 'message_start', message: letter([], null, { tokensIn: 0, tokensOut: 0 }) });
    write({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  } else {
    write({ type: 'response.created', response: whole('in_progress', []) });
    write({ type: 'response.output_item.added', output_index: 0, item: message('', 'in_progress') });
    write({ type: 'response.content_part.added', item_id: item, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
  }
  // Only the agents that talk with the user are heard while they write. What others say to each other is no answer.
  let speaking = '';
  const off = runner.on((event: RunEvent) => {
    if (event.type !== 'piece' || event.run !== run.id) return;
    const now = runner.run(run.id)!;
    const step = now.steps.find((s) => s.id === event.step);
    if (now.steps.find((s) => s.id === step?.parent)?.parent !== null) return;
    if (event.thinking && form === 'chat') chunk({ reasoning_content: event.thinking });
    if (!event.text) return;
    if (speaking && speaking !== event.step && said) tell('\n\n');
    speaking = event.step;
    tell(event.text);
  });
  const ended = await runner.done(run.id);
  off();
  if (response.destroyed) return;
  if (ended.state !== 'done') {
    const { code, message: why } = failed(ended);
    if (form === 'chat') write({ error: { message: why, type: 'server_error', code } });
    else if (form === 'messages') write({ type: 'error', error: { type: 'api_error', message: why } });
    else write({ type: 'response.failed', response: whole('failed', [], { error: { code, message: why } }) });
    return void response.end();
  }
  if (!said) tell(ended.output);
  if (form === 'chat') {
    chunk({}, 'stop', { run_id: ended.id });
    if ((body.stream_options as { include_usage?: boolean } | undefined)?.include_usage) write({ id, object: 'chat.completion.chunk', created, model, choices: [], usage: usage(ended) });
    return void response.end('data: [DONE]\n\n');
  }
  if (form === 'messages') {
    write({ type: 'content_block_stop', index: 0 });
    write({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { input_tokens: ended.tokensIn, output_tokens: ended.tokensOut } });
    write({ type: 'message_stop' });
    return void response.end();
  }
  write({ type: 'response.output_text.done', item_id: item, output_index: 0, content_index: 0, text: said });
  write({ type: 'response.content_part.done', item_id: item, output_index: 0, content_index: 0, part: { type: 'output_text', text: said, annotations: [] } });
  write({ type: 'response.output_item.done', output_index: 0, item: message(said) });
  write({ type: 'response.completed', response: finish(ended, said) });
  response.end();
}
