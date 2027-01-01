import type { Model } from './backend/types.ts';

export type EndpointId = 'voices' | 'characters' | 'makeCharacter' | 'character' | 'removeCharacter' | 'skills' | 'makeSkill' | 'skill' | 'removeSkill' | 'agents' | 'makeAgent' | 'runAgent' | 'runs' | 'run' | 'approve' | 'chat' | 'responses' | 'response' | 'removeResponse' | 'messages' | 'countTokens' | 'embeddings' | 'decide' | 'upload' | 'files' | 'file' | 'removeFile' | 'speech' | 'transcription' | 'realtime' | 'image' | 'editImage' | 'models' | 'model';
/** What the loaded model must be able to do. */
export type Need = 'chats' | 'embeds' | 'decides' | 'speaks' | 'talks' | 'hears' | 'draws';
export interface Endpoint {
  id: EndpointId;
  method: 'GET' | 'POST' | 'DELETE';
  /** Below /v1. ':id' is filled in by the reader. */
  path: string;
  need?: Need;
  /** The names of the fields, with their type. A star marks what must be sent. The texts are in strings.ts. */
  fields: Record<string, string>;
  body?: (model: string) => object;
}

/** Worth a thought, and long enough to see the answer grow. */
export const question = 'My bread dough stood in a warm kitchen all night and came out of the oven flat. What went wrong? Two sentences, please.';
/** A text to decide about, and a question that can be answered with yes or no. */
export const complaint = 'The new kettle came today. It has the same crack as the first one, and now the lid is missing too.';
export const angry = { type: 'noul', instructions: 'Is this customer losing patience?' };
const messages = [{ role: 'user', content: question }];

/** The whole public API, in the order of the page. */
export const groups: { id: 'agents' | 'text' | 'anthropic' | 'numbers' | 'decisions' | 'sound' | 'images' | 'characters' | 'skills' | 'files' | 'list'; endpoints: Endpoint[] }[] = [
  { id: 'text', endpoints: [
    { id: 'chat', method: 'POST', path: '/chat/completions', need: 'chats', body: (model) => ({ model, messages }),
      fields: { 'messages*': 'list', model: 'string', stream: 'boolean', max_tokens: 'number', temperature: 'number', skills: 'list', tools: 'list', tool_choice: 'string or object', parallel_tool_calls: 'boolean', response_format: 'object', chat_template_kwargs: 'object' } },
    { id: 'responses', method: 'POST', path: '/responses', need: 'chats', body: (model) => ({ model, input: question }),
      fields: { 'input*': 'string or list', model: 'string', instructions: 'string', previous_response_id: 'string', reasoning: 'object', stream: 'boolean', store: 'boolean', max_output_tokens: 'number', tools: 'list', tool_choice: 'string or object', parallel_tool_calls: 'boolean', text: 'object' } },
    { id: 'response', method: 'GET', path: '/responses/:id', fields: { 'id*': 'string' } },
    { id: 'removeResponse', method: 'DELETE', path: '/responses/:id', fields: { 'id*': 'string' } },
  ] },
  { id: 'anthropic', endpoints: [
    { id: 'messages', method: 'POST', path: '/messages', need: 'chats', body: (model) => ({ model, max_tokens: 2000, messages }),
      fields: { 'messages*': 'list', model: 'string', max_tokens: 'number', system: 'string', container: 'object', thinking: 'object', stream: 'boolean', temperature: 'number', tools: 'list', tool_choice: 'object', output_config: 'object' } },
    { id: 'countTokens', method: 'POST', path: '/messages/count_tokens', need: 'chats', body: (model) => ({ model, messages }),
      fields: { 'messages*': 'list', model: 'string', system: 'string', tools: 'list' } },
  ] },
  { id: 'agents', endpoints: [
    { id: 'agents', method: 'GET', path: '/agents', fields: {} },
    { id: 'makeAgent', method: 'POST', path: '/agents', body: () => ({ name: 'tide-table', description: 'Knows when to sail.', instructions: 'Answer in one sentence. Use calculate for sums.', tools: [{ name: 'calculate' }, { name: 'current_time' }] }),
      fields: { 'name*': 'string', instructions: 'string', description: 'string', model: 'string', kind: 'string', tools: 'list', agents: 'list', folder: 'string', output_schema: 'object', save_as: 'string', must_use: 'boolean', max_turns: 'number', rounds: 'number', temperature: 'number', thinking: 'string' } },
    { id: 'runAgent', method: 'POST', path: '/agents/:id/runs', body: () => ({ input: 'High water is at 04:10. A tide lasts 12 hours and 25 minutes. When is the next high water?' }),
      fields: { 'id*': 'string', 'input*': 'string or list', stream: 'boolean', thread_id: 'string', values: 'object', background: 'boolean' } },
    { id: 'runs', method: 'GET', path: '/runs', fields: {} },
    { id: 'run', method: 'GET', path: '/runs/:id', fields: { 'id*': 'string' } },
    { id: 'approve', method: 'POST', path: '/runs/:id/approve', body: () => ({ approve: true }), fields: { 'id*': 'string', 'approve*': 'boolean', step_id: 'string', input: 'object', reason: 'string', always: 'boolean' } },
  ] },
  { id: 'numbers', endpoints: [
    { id: 'embeddings', method: 'POST', path: '/embeddings', need: 'embeds', body: (model) => ({ model, input: ['The boiler knocks at night', 'Cold radiator in the hall'] }),
      fields: { 'input*': 'string or list', model: 'string', dimensions: 'number', encoding_format: 'string' } },
  ] },
  { id: 'decisions', endpoints: [
    { id: 'decide', method: 'POST', path: '/systemone', need: 'decides', body: (model) => ({ model, state: complaint, questions: { angry } }),
      fields: { 'state*': 'string, object or list', 'questions*': 'object', model: 'string', files: 'list' } },
  ] },
  { id: 'sound', endpoints: [
    { id: 'speech', method: 'POST', path: '/audio/speech', need: 'speaks', body: (model) => ({ model, voice: 'alloy', input: 'Mind the cat on your way out.', response_format: 'wav' }),
      fields: { 'input*': 'string', model: 'string', voice: 'string', response_format: 'string', speed: 'number', stream_format: 'string' } },
    { id: 'voices', method: 'GET', path: '/audio/voices', fields: {} },
    { id: 'transcription', method: 'POST', path: '/audio/transcriptions', need: 'hears', body: (model) => ({ model, response_format: 'json' }),
      fields: { 'file*': 'file', model: 'string', response_format: 'string', 'timestamp_granularities[]': 'string', language: 'string', prompt: 'string', stream: 'boolean', temperature: 'number' } },
    { id: 'realtime', method: 'GET', path: '/realtime', need: 'talks', fields: {}, body: () => ({}) },
  ] },
  { id: 'images', endpoints: [
    { id: 'image', method: 'POST', path: '/images/generations', need: 'draws', body: (model) => ({ model, prompt: 'A red bicycle leaning on a blue garden door, morning light, photo', size: 'auto' }),
      fields: { 'prompt*': 'string', model: 'string', n: 'number', size: 'string', quality: 'string', steps: 'number', guidance: 'number', negative_prompt: 'string', seed: 'number', output_format: 'string', output_compression: 'number', stream: 'boolean', partial_images: 'number' } },
    { id: 'editImage', method: 'POST', path: '/images/edits', need: 'draws', body: (model) => ({ model, prompt: 'The same scene in deep snow', image: 'data:image/png;base64,PICTURE', strength: 0.6 }),
      fields: { 'prompt*': 'string', 'image*': 'file', mask: 'file', strength: 'number', model: 'string', size: 'string', n: 'number', quality: 'string', steps: 'number', guidance: 'number', negative_prompt: 'string', seed: 'number', output_format: 'string' } },
  ] },
  { id: 'characters', endpoints: [
    { id: 'characters', method: 'GET', path: '/characters', fields: {} },
    { id: 'makeCharacter', method: 'POST', path: '/characters', body: () => ({ name: 'Captain Ada', who: 'Captain of a steamer in 1880. Knows nothing that came after her time.', manner: 'Short, dry sentences.', first_message: 'The barometer has dropped since noon. What do you want to know?', examples: [{ user: 'Is a red sky bad?', character: 'In the morning, aye. I lost a good hat to a red dawn off Lisbon.' }] }),
      fields: { 'name*': 'string', who: 'string', manner: 'string', rules: 'string', first_message: 'string', examples: 'list', about: 'string', starters: 'list', emoji: 'string', model: 'string', temperature: 'number' } },
    { id: 'character', method: 'GET', path: '/characters/:id', fields: { 'id*': 'string' } },
    { id: 'removeCharacter', method: 'DELETE', path: '/characters/:id', fields: { 'id*': 'string' } },
  ] },
  { id: 'skills', endpoints: [
    { id: 'skills', method: 'GET', path: '/skills', fields: {} },
    { id: 'makeSkill', method: 'POST', path: '/skills', fields: { 'files[]*': 'file' }, body: () => ({}) },
    { id: 'skill', method: 'GET', path: '/skills/:id', fields: { 'id*': 'string' } },
    { id: 'removeSkill', method: 'DELETE', path: '/skills/:id', fields: { 'id*': 'string' } },
  ] },
  { id: 'files', endpoints: [
    { id: 'upload', method: 'POST', path: '/files', body: () => ({ purpose: 'user_data' }), fields: { 'file*': 'file', 'purpose*': 'string' } },
    { id: 'files', method: 'GET', path: '/files', fields: {} },
    { id: 'file', method: 'GET', path: '/files/:id', fields: { 'id*': 'string' } },
    { id: 'removeFile', method: 'DELETE', path: '/files/:id', fields: { 'id*': 'string' } },
  ] },
  { id: 'list', endpoints: [
    { id: 'models', method: 'GET', path: '/models', fields: {} },
    { id: 'model', method: 'GET', path: '/models/:id', fields: { 'id*': 'string' } },
  ] },
];

/** Can write down what it hears. Some models hear and only answer typed questions. */
export const writesSpeech = (model: Model) => model.audioIn && (model.chats || model.transcribes);

export function can(need: Need | undefined, model: Model | null | undefined): boolean {
  if (!need) return true;
  if (!model) return false;
  return { chats: model.chats, embeds: model.embeds, decides: model.decides, speaks: model.audioOut, talks: model.audioOut && model.chats, hears: writesSpeech(model), draws: false }[need];
}
