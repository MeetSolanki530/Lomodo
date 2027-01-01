import type { ModelInput, ModelOutput } from '../../src/lib/backend/agents.ts';
import { readEvents, saidOnce } from '../../src/lib/backend/sse.ts';
import { unstow } from './media.ts';

interface Piece { thinking?: string; text?: string }
export interface Counts { tokensIn: number; tokensOut: number; perSecond?: number; first?: number; model?: string; /** The context was full. */ cut: boolean }

/** One question to the model. Fills in 'answer' while it comes. */
export async function askModel(ask: (body: Record<string, unknown>, signal: AbortSignal) => Promise<Response>, { model, messages, tools, settings }: ModelInput, media: string[], answer: ModelOutput, signal: AbortSignal, tell: (piece: Piece) => void): Promise<Counts> {
  const began = Date.now();
  const response = await ask({ ...(model ? { model } : {}), messages: unstow(messages, media), ...(tools.length ? { tools } : {}), ...settings, stream: true, stream_options: { include_usage: true } }, signal);
  if (!response.ok || !response.body) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(error?.message ?? `The model server answered with status ${response.status}.`);
  }
  const counts: Counts = { tokensIn: 0, tokensOut: 0, cut: false };
  // The pieces of several calls are told apart by their number.
  const calls = new Map<number, ModelOutput['calls'][number]>();
  const once = (settings.chat_template_kwargs as { enable_thinking?: boolean } | undefined)?.enable_thinking === false ? saidOnce() : (words: string) => words;
  for await (const line of readEvents(response.body)) {
    if (line === '[DONE]') break;
    const event = JSON.parse(line);
    if (event.error) throw new Error(event.error.message ?? 'The model server reported an error.');
    const [choice] = event.choices ?? [];
    const { reasoning_content: thinking, content, tool_calls: called } = choice?.delta ?? {};
    const text = content && once(content);
    if (thinking || text || called) counts.first ??= Date.now() - began;
    if (thinking) answer.thinking += thinking;
    if (text) answer.text += text;
    if (thinking || text) tell({ ...(thinking ? { thinking } : {}), ...(text ? { text } : {}) });
    for (const { index = 0, id, function: fn } of called ?? []) {
      let call = calls.get(index);
      if (!call) { call = { id: id ?? `call_${began.toString(36)}_${index}`, name: '', input: '' }; calls.set(index, call); answer.calls.push(call); }
      call.name += fn?.name ?? '';
      call.input += fn?.arguments ?? '';
    }
    if (choice?.finish_reason === 'length') counts.cut = true;
    if (event.model) counts.model = event.model;
    if (event.timings) {
      const { prompt_n: read = 0, cache_n: known = 0, predicted_n: wrote = 0, predicted_per_second: speed } = event.timings;
      Object.assign(counts, { tokensIn: read + known, tokensOut: wrote, perSecond: speed });
    }
    if (event.usage) Object.assign(counts, { tokensIn: event.usage.prompt_tokens, tokensOut: event.usage.completion_tokens });
  }
  signal.throwIfAborted();
  return counts;
}
