import type { EndpointId } from './endpoints.ts';
import type { Body } from './examples.ts';

/** The three ways in which other apps talk with a model. */
export type Form = 'chat' | 'responses' | 'messages';
export const forms: Form[] = ['chat', 'responses', 'messages'];

/** What the reader chose beside the conversation. Empty or null is left out of the request. */
export interface Setup {
  model: string;
  form: Form;
  instructions: string;
  /** Empty is the usual choice of the model. */
  effort: string;
  /** A JSON schema. */
  schema: string | null;
  temperature: number | null;
  longest: number | null;
  stream: boolean;
  /** Functions as JSON: a list with name, description and parameters. */
  tools: string | null;
  mustUse: boolean;
  /** Names of skills that the model follows. */
  skills: string[];
}
export interface Call { name: string; input: string; /** What the function gave. Null while the reader has not said it. */ result: string | null }
/** One message of the conversation, in a form that fits all three. Pictures and sounds are data addresses. */
export interface Turn { role: 'user' | 'assistant'; text: string; images: string[]; sounds: string[]; calls: Call[] }

export const setup = (): Setup => ({ model: '', form: 'responses', instructions: '', effort: '', schema: null, temperature: null, longest: null, stream: true, tools: null, mustUse: false, skills: [] });
export const said = (text: string, more: Partial<Turn> = {}): Turn => ({ role: 'user', text, images: [], sounds: [], calls: [], ...more });

export const sampleSchema = JSON.stringify({ type: 'object', properties: { title: { type: 'string' }, day: { type: 'string' }, time: { type: 'string' } }, required: ['title', 'day', 'time'], additionalProperties: false }, null, 2);
export const sampleTools = JSON.stringify([{ name: 'track_parcel', description: 'Tells where a parcel is', parameters: { type: 'object', properties: { number: { type: 'string' } }, required: ['number'] } }], null, 2);

interface Tool { name: string; description?: string; parameters?: object }
/** What is wrong with the JSON the reader typed: 'schema', 'tools', or null. */
export function broken({ schema, tools }: Pick<Setup, 'schema' | 'tools'>): 'schema' | 'tools' | null {
  if (schema !== null) try { const read = JSON.parse(schema); if (!read || typeof read !== 'object' || Array.isArray(read)) return 'schema'; } catch { return 'schema'; }
  if (tools !== null) try { const read = JSON.parse(tools); if (!Array.isArray(read) || read.some((t) => typeof t?.name !== 'string')) return 'tools'; } catch { return 'tools'; }
  return null;
}

const split = (file: string) => { const [, type = 'image/png', data = file] = /^data:([^;,]+)[^,]*,(.*)$/s.exec(file) ?? []; return { type, data }; };
const idOf = (turn: number, call: number) => `call_${turn + 1}_${call + 1}`;
const input = (call: Call) => { try { return JSON.parse(call.input || '{}') as unknown; } catch { return {}; } };

const contents: Record<Form, (turn: Turn) => unknown> = {
  chat: (t) => [...t.images.map((url) => ({ type: 'image_url', image_url: { url } })), ...t.sounds.map((s) => ({ type: 'input_audio', input_audio: { data: split(s).data, format: 'wav' } })), ...(t.text ? [{ type: 'text', text: t.text }] : [])],
  responses: (t) => [...t.images.map((image_url) => ({ type: 'input_image', image_url })), ...t.sounds.map((audio_url) => ({ type: 'input_audio', audio_url })), ...(t.text ? [{ type: 'input_text', text: t.text }] : [])],
  messages: (t) => [...t.images.map((i) => { const { type, data } = split(i); return { type: 'image', source: { type: 'base64', media_type: type, data } }; }), ...(t.text ? [{ type: 'text', text: t.text }] : [])],
};
/** Plain text stays a plain text, as in the examples of the makers. */
const content = (form: Form, turn: Turn) => (turn.images.length || turn.sounds.length ? contents[form](turn) : turn.text);

function conversation(form: Form, turns: Turn[]): unknown[] {
  return turns.flatMap((turn, i): unknown[] => {
    if (turn.role === 'user') return [{ role: 'user', content: content(form, turn) }];
    const calls = turn.calls.map((c, n) => ({ ...c, id: idOf(i, n), result: c.result ?? '' }));
    if (form === 'chat') return [{ role: 'assistant', content: turn.text, ...(calls.length ? { tool_calls: calls.map(({ id, name, input: args }) => ({ id, type: 'function', function: { name, arguments: args } })) } : {}) }, ...calls.map((c) => ({ role: 'tool', tool_call_id: c.id, content: c.result }))];
    if (form === 'responses') return [...(turn.text ? [{ role: 'assistant', content: turn.text }] : []), ...calls.flatMap((c) => [{ type: 'function_call', call_id: c.id, name: c.name, arguments: c.input }, { type: 'function_call_output', call_id: c.id, output: c.result }])];
    if (!calls.length) return [{ role: 'assistant', content: turn.text }];
    return [{ role: 'assistant', content: [...(turn.text ? [{ type: 'text', text: turn.text }] : []), ...calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: input(c) }))] }, { role: 'user', content: calls.map((c) => ({ type: 'tool_result', tool_use_id: c.id, content: c.result })) }];
  });
}

/** The request for a conversation. Give only settings whose JSON can be read. */
export function bodyFor(s: Setup, turns: Turn[]): { id: EndpointId; body: Body } {
  const schema = s.schema === null ? null : JSON.parse(s.schema) as object;
  const tools = s.tools === null ? [] : JSON.parse(s.tools) as Tool[];
  const parameters = (t: Tool) => t.parameters ?? { type: 'object', properties: {} };
  const must = tools.length > 0 && s.mustUse;
  const talk = conversation(s.form, turns);
  const shared: Body = { ...(s.temperature === null ? {} : { temperature: s.temperature }), ...(s.stream ? { stream: true } : {}) };
  const fixed = ['on', 'off'].includes(s.effort);
  if (s.form === 'chat') return { id: 'chat', body: {
    model: s.model, messages: [...(s.instructions.trim() ? [{ role: 'system', content: s.instructions }] : []), ...talk],
    ...(s.effort ? (fixed ? { chat_template_kwargs: { enable_thinking: s.effort === 'on' } } : { reasoning_effort: s.effort }) : {}), ...(s.longest === null ? {} : { max_tokens: s.longest }),
    ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } } : {}), ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { ...t, parameters: parameters(t) } })) } : {}), ...(must ? { tool_choice: 'required' } : {}), ...(s.skills.length ? { skills: s.skills } : {}), ...shared,
  } };
  if (s.form === 'responses') {
    const only = turns.length === 1 ? (talk[0] as { content: unknown }).content : null;
    return { id: 'responses', body: {
      model: s.model, ...(s.instructions.trim() ? { instructions: s.instructions } : {}), input: typeof only === 'string' ? only : talk,
      ...(s.effort ? { reasoning: { effort: s.effort === 'off' ? 'none' : s.effort === 'on' ? 'medium' : s.effort } } : {}), ...(s.longest === null ? {} : { max_output_tokens: s.longest }),
      ...(schema ? { text: { format: { type: 'json_schema', name: 'answer', schema } } } : {}), ...(tools.length || s.skills.length ? { tools: [...tools.map((t) => ({ type: 'function', ...t, parameters: parameters(t) })), ...(s.skills.length ? [{ type: 'shell', environment: { type: 'container_auto', skills: s.skills.map((skill_id) => ({ type: 'skill_reference', skill_id })) } }] : [])] } : {}), ...(must ? { tool_choice: 'required' } : {}), ...shared,
    } };
  }
  return { id: 'messages', body: {
    model: s.model, max_tokens: s.longest ?? 2000, ...(s.instructions.trim() ? { system: s.instructions } : {}), messages: talk,
    ...(s.effort && s.effort !== 'off' ? { thinking: { type: 'enabled', budget_tokens: 1024 } } : {}),
    ...(schema ? { output_config: { format: { type: 'json_schema', schema } } } : {}), ...(s.skills.length ? { container: { skills: s.skills.map((skill_id) => ({ type: 'custom', skill_id, version: 'latest' })) } } : {}), ...(tools.length || s.skills.length ? { tools: [...tools.map(({ parameters: _, ...t }, i) => ({ ...t, input_schema: parameters(tools[i]!) })), ...(s.skills.length ? [{ type: 'code_execution_20260521', name: 'code_execution' }] : [])] } : {}), ...(must ? { tool_choice: { type: 'any' } } : {}), ...shared,
  } };
}

/** Pictures and recordings are too long to read, so the code opens them from files. */
export function withFiles(turns: Turn[], form: Form): Turn[] {
  return turns.map((t) => ({ ...t, images: t.images.map((i) => (form === 'messages' ? `data:${split(i).type};base64,PICTURE` : 'data:image/jpeg;base64,PICTURE')), sounds: t.sounds.map(() => 'data:audio/wav;base64,SAMPLE') }));
}
