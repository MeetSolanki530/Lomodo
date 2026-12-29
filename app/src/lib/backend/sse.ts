import { strings } from '../strings.ts';
import type { ChatRequest, Delta, Message, StreamChat } from './types.ts';

/** Yields the payload of each `data:` line, whatever the network chunk borders are. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (line.startsWith('data:')) yield line.slice(5).trim();
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

export function toDeltas(payload: string): Delta[] {
  const event = JSON.parse(payload);
  if (event.error) throw new Error(event.error.message ?? 'The model server reported an error.');
  const deltas: Delta[] = [];
  const delta = event.choices?.[0]?.delta;
  if (delta?.reasoning_content) deltas.push({ type: 'thinking', text: delta.reasoning_content });
  if (delta?.content) deltas.push({ type: 'text', text: delta.content });
  if (event.choices?.[0]?.finish_reason === 'length') deltas.push({ type: 'full' });
  if (event.timings) {
    deltas.push({
      type: 'stats',
      stats: { tokens: event.timings.predicted_n, perSecond: event.timings.predicted_per_second },
    });
  }
  return deltas;
}

export function toApiMessage({ role, text, images = [], audio = [] }: Message) {
  if (!images.length && !audio.length) return { role, content: text };
  return {
    role,
    content: [
      ...images.map((url) => ({ type: 'image_url', image_url: { url } })),
      ...audio.map((url) => ({ type: 'input_audio', input_audio: { data: url.slice(url.indexOf(',') + 1), format: 'wav' } })),
      ...(text ? [{ type: 'text', text }] : []),
    ],
  };
}

/** The chat without its oldest turns, until about `tokens` fewer remain. Null when only the last question is left. */
export function shorten(messages: Message[], tokens: number): Message[] | null {
  // Few characters per token, so that this never removes much more than needed. A picture or sound counts as 200 tokens.
  const size = (m: Message) => m.text.length / 3 + 200 * ((m.images?.length ?? 0) + (m.audio?.length ?? 0));
  let from = 0;
  for (let gone = 0; from === 0 || gone < tokens;) {
    let next = from + 1;
    while (next < messages.length && messages[next]!.role !== 'user') next++;
    if (next >= messages.length) break;
    gone += messages.slice(from, next).reduce((n, m) => n + size(m), 0);
    from = next;
  }
  return from ? messages.slice(from) : null;
}

/** Chat over the OpenAI-compatible API of llama-server. */
export function httpChat(url: string, request: typeof fetch = fetch): StreamChat {
  return async function* (chat: ChatRequest, signal: AbortSignal) {
    let messages = chat.messages;
    const send = () => request(url, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: chat.modelId,
        stream: true,
        // Reports the speed with every piece, not only at the end.
        timings_per_token: true,
        messages: [...(chat.instructions ? [{ role: 'system', content: chat.instructions }] : []), ...messages.map(toApiMessage)],
        chat_template_kwargs: { enable_thinking: chat.effort !== 'off' },
        ...(['off', 'on'].includes(chat.effort) ? {} : { reasoning_effort: chat.effort }),
      }),
    });
    let response = await send();
    while (!response.ok || !response.body) {
      const detail = await response.json().catch(() => null);
      if (detail?.error?.type === 'exceed_context_size_error') {
        const { n_prompt_tokens: asked = 0, n_ctx: room = 0 } = detail.error;
        // Also leaves a quarter free for the answer.
        const shorter = shorten(messages, asked - room * 0.75);
        if (!shorter) throw new Error(strings.chat.tooLong);
        messages = shorter;
        response = await send();
        continue;
      }
      throw new Error(detail?.error?.message ?? `The model server answered with status ${response.status}.`);
    }
    if (messages !== chat.messages) yield { type: 'shortened' };
    for await (const payload of readEvents(response.body)) {
      if (payload === '[DONE]') return;
      yield* toDeltas(payload);
    }
  };
}
