import type { Model } from './backend/types.ts';
import { languageName } from './call/languages.ts';
import { type EndpointId, angry, complaint, question } from './endpoints.ts';
import { heardBy } from './heard.ts';

/** What the API page can try with one call. Each fills in the request, which the reader can still change. */
export type Trial = 'text' | 'json' | 'tool' | 'picture' | 'recording' | 'words' | 'subtitles' | 'times' | 'typed' | 'spoken' | 'yesNo' | 'choice' | 'score';
export type Switch = 'stream' | 'think';
type Body = Record<string, unknown>;

const schema = { type: 'object', properties: { title: { type: 'string' }, day: { type: 'string' }, time: { type: 'string' }, bring: { type: 'string' } }, required: ['title', 'day', 'time', 'bring'], additionalProperties: false };
const about = 'The dentist moved my appointment to Thursday, quarter past four. I have to bring the old X-rays.';
const parcel = 'Has parcel 7Q-2218 left the depot yet?';
const tool = { name: 'track_parcel', description: 'Tells where a parcel is' };
const parameters = { type: 'object', properties: { number: { type: 'string' } }, required: ['number'] };
const colour = 'This is a paint sample. Which colour is it, and would it go with a mustard sofa? One sentence.';
/** A blue square. */
const picture = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsEtiMLMbxgi+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELgtbJkE8luPvCgAAAABJRU5ErkJggg==';
const heard = 'Write down what is said, word for word.';
/** The service puts a real recording in its place, which would be too long to read here. */
const sample = 'data:audio/wav;base64,SAMPLE';
const user = (content: unknown) => [{ role: 'user', content }];

const requests: Partial<Record<EndpointId, Partial<Record<Trial, Body>>>> = {
  chat: {
    text: { messages: user(question) },
    json: { messages: user(about), response_format: { type: 'json_schema', json_schema: { name: 'appointment', schema } } },
    tool: { messages: user(parcel), tools: [{ type: 'function', function: { ...tool, parameters } }] },
    picture: { messages: user([{ type: 'image_url', image_url: { url: `data:image/png;base64,${picture}` } }, { type: 'text', text: colour }]) },
    recording: { messages: user([{ type: 'input_audio', input_audio: { data: 'SAMPLE', format: 'wav' } }, { type: 'text', text: heard }]) },
  },
  responses: {
    text: { input: question },
    json: { input: about, text: { format: { type: 'json_schema', name: 'appointment', schema } } },
    tool: { input: parcel, tools: [{ type: 'function', ...tool, parameters }] },
    picture: { input: user([{ type: 'input_image', image_url: `data:image/png;base64,${picture}` }, { type: 'input_text', text: colour }]) },
    recording: { input: user([{ type: 'input_audio', audio_url: sample }, { type: 'input_text', text: heard }]) },
  },
  transcription: {
    words: { response_format: 'json' },
    subtitles: { response_format: 'srt' },
    times: { response_format: 'verbose_json', 'timestamp_granularities[]': 'word' },
  },
  messages: {
    text: { max_tokens: 2000, messages: user(question) },
    json: { max_tokens: 2000, messages: user(about), output_config: { format: { type: 'json_schema', schema } } },
    tool: { max_tokens: 2000, messages: user(parcel), tools: [{ ...tool, input_schema: parameters }] },
    picture: { max_tokens: 2000, messages: user([{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: picture } }, { type: 'text', text: colour }]) },
  },
  decide: {
    yesNo: { state: complaint, questions: { angry } },
    choice: { state: complaint, questions: { team: { type: 'choice', instructions: 'Which team should handle this?', criteria: { returns: 'Broken or wrong goods', delivery: 'Parcels that are late or lost', billing: null } } } },
    score: { state: complaint, questions: { urgency: { type: 'score', instructions: 'How urgent is this?', criteria: ['can wait', 'this week', 'today', 'right now'] } } },
    picture: { state: 'A paint sample that a customer sent.', files: [`data:image/png;base64,${picture}`], questions: { colour: { type: 'choice', instructions: 'Which colour is the sample?', criteria: { red: null, green: null, blue: null } } } },
  },
  realtime: {
    typed: { events: [
      { type: 'session.update', session: { type: 'realtime', output_modalities: ['text', 'audio'], instructions: 'Respond with interleaved text and audio.' } },
      { type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'I have two eggs, half an onion and stale bread. What can I cook?' }] } }, { type: 'response.create' },
    ] },
    spoken: { events: [
      { type: 'session.update', session: { type: 'realtime', output_modalities: ['text', 'audio'], instructions: 'Respond with interleaved text and audio.', audio: { input: { format: { type: 'audio/pcm', rate: 8000 } } } } },
      { type: 'input_audio_buffer.append', audio: 'SAMPLE' }, { type: 'input_audio_buffer.commit' }, { type: 'response.create' },
    ] },
  },
};

export function trialsFor(id: EndpointId, model: Model | null | undefined): Trial[] {
  return (Object.keys(requests[id] ?? {}) as Trial[]).filter((t) => (t === 'picture' ? model?.vision : t === 'recording' ? model?.audioIn : t === 'subtitles' || t === 'times' ? model?.whisper : true));
}

export function switchesFor(id: EndpointId, model: Model | null | undefined): Switch[] {
  if (id === 'transcription') return ['stream'];
  return ['chat', 'responses', 'messages'].includes(id) ? ['stream', ...(model?.thinking ? ['think' as const] : [])] : [];
}

/** One field of a request that is chosen from a list beside it. Without a choice the field is left out. */
export interface Pick { field: string; options: [value: string, label: string][] }
/** 'model' is the one that the request names, and 'all' are those on this PC. */
export function picksFor(id: EndpointId, model: Model | null | undefined, all: Model[]): Pick[] {
  if (id === 'transcription' && model?.whisper) return [{ field: 'language', options: heardBy(model, all).map((code) => [code, languageName(code)]) }];
  // Those that OpenAI names, and the usual two of smaller models.
  if (id === 'image' || id === 'editImage') return [{ field: 'size', options: ['auto', '512x512', '768x768', '1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792'].map((s) => [s, s.replace('x', ' × ')]) }, { field: 'quality', options: ['low', 'medium', 'high', 'xhigh', 'max'].map((q) => [q, q]) }, { field: 'output_format', options: [['jpeg', 'JPEG'], ['webp', 'WebP']] }];
  return [];
}
export function picked(field: string, value: string, body: Body): Body {
  const { [field]: _, ...rest } = body;
  return value ? { ...rest, [field]: value } : rest;
}
/** What the reader chose stays when another trial fills in the request. */
const KEPT: Partial<Record<EndpointId, string[]>> = { transcription: ['language'] };

/** Read from the request itself, so that it also follows what the reader types. */
export function isOn(id: EndpointId, what: Switch, body: Body): boolean {
  if (what === 'stream') return body.stream === true;
  // Anthropic's API thinks when asked. The others think until told not to.
  if (id === 'messages') return ['enabled', 'adaptive'].includes((body.thinking as { type?: string } | undefined)?.type ?? '');
  if (id === 'responses') return !['none', 'minimal'].includes((body.reasoning as { effort?: string } | undefined)?.effort ?? '');
  return (body.chat_template_kwargs as { enable_thinking?: boolean } | undefined)?.enable_thinking !== false;
}

export function turn(id: EndpointId, what: Switch, body: Body, on: boolean): Body {
  const { stream, thinking, reasoning, chat_template_kwargs: how, ...rest } = body;
  const kept: Body = { stream, thinking, reasoning, chat_template_kwargs: how };
  if (what === 'stream') kept.stream = on || undefined;
  else if (id === 'messages') kept.thinking = on ? { type: 'enabled', budget_tokens: 1024 } : undefined;
  else if (id === 'responses') kept.reasoning = on ? undefined : { effort: 'none' };
  else kept.chat_template_kwargs = on ? undefined : { enable_thinking: false };
  return { ...rest, ...Object.fromEntries(Object.entries(kept).filter(([, value]) => value !== undefined)) };
}

/** The request for a trial. Keeps the switches of the one before. */
export function requestFor(id: EndpointId, trial: Trial, model: string, before: Body = {}): Body {
  let body: Body = id === 'realtime' ? { ...requests[id]![trial] } : { model, ...requests[id]![trial] };
  for (const field of KEPT[id] ?? []) if (before[field]) body = { ...body, [field]: before[field] };
  for (const what of ['stream', 'think'] as const) if (id !== 'realtime' && isOn(id, what, before) !== isOn(id, what, body)) body = turn(id, what, body, isOn(id, what, before));
  return body;
}
