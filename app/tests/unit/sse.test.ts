import { describe, expect, it } from 'vitest';
import { httpChat, readEvents, shorten, toApiMessage, toDeltas } from '../../src/lib/backend/sse.ts';
import type { ChatRequest, Delta } from '../../src/lib/backend/types.ts';

const stream = (bytes: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(c) { for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size)); c.close(); },
  });
const request: ChatRequest = { modelId: 'm', thinking: false, messages: [{ id: '1', role: 'user', text: 'hi' }] };
const collect = async (it: AsyncIterable<Delta>) => { const all: Delta[] = []; for await (const d of it) all.push(d); return all; };

describe('readEvents', () => {
  it.each([1, 3, 1000])('joins events split into %i-byte chunks, including emoji and CRLF', async (size) => {
    const bytes = new TextEncoder().encode('data: {"a":"héllo 🙂"}\r\n\r\n: ping\n\ndata: [DONE]');
    const seen: string[] = [];
    for await (const event of readEvents(stream(bytes, size))) seen.push(event);
    expect(seen).toEqual(['{"a":"héllo 🙂"}', '[DONE]']);
  });
});

describe('toDeltas', () => {
  it('keeps thinking apart from the answer', () => {
    expect(toDeltas('{"choices":[{"delta":{"reasoning_content":"hm"}}]}')).toEqual([{ type: 'thinking', text: 'hm' }]);
    expect(toDeltas('{"choices":[{"delta":{"content":"yes"}}]}')).toEqual([{ type: 'text', text: 'yes' }]);
  });
  it('reads speed, and accepts an event without choices', () => {
    expect(toDeltas('{"choices":[],"timings":{"predicted_n":9,"predicted_per_second":30.5}}'))
      .toEqual([{ type: 'stats', stats: { tokens: 9, perSecond: 30.5 } }]);
  });
  it('throws an error sent in the middle of a reply', () => {
    expect(() => toDeltas('{"error":{"message":"out of memory"}}')).toThrow('out of memory');
  });
});

describe('httpChat', () => {
  it('sends the thinking switch and images, and stops at [DONE]', async () => {
    let body: any;
    const fake = (async (_: unknown, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return new Response('data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: [DONE]\n\ndata: broken\n\n');
    }) as unknown as typeof fetch;
    expect(await collect(httpChat('', fake)(request, new AbortController().signal))).toEqual([{ type: 'text', text: 'a' }]);
    expect(body).toMatchObject({ model: 'm', stream: true, chat_template_kwargs: { enable_thinking: false } });
    expect(toApiMessage({ id: '2', role: 'user', text: 'what?', images: ['data:x'] }).content).toEqual([
      { type: 'image_url', image_url: { url: 'data:x' } }, { type: 'text', text: 'what?' },
    ]);
  });
  it('leaves out the oldest turns when the chat is too long, and says so', async () => {
    const long = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i), role: i % 2 ? 'assistant' as const : 'user' as const, text: `${i} ${'x'.repeat(300)}` }));
    const sent: any[][] = [];
    const fake = (async (_: unknown, init: RequestInit) => {
      const { messages } = JSON.parse(init.body as string);
      sent.push(messages);
      const tokens = messages.length * 100;
      return tokens > 800 ? new Response(JSON.stringify({ error: { type: 'exceed_context_size_error', message: 'x', n_prompt_tokens: tokens, n_ctx: 800 } }), { status: 400 })
        : new Response('data: {"choices":[{"delta":{"content":"a"},"finish_reason":"length"}]}\n\n');
    }) as unknown as typeof fetch;
    const ask = (messages: ChatRequest['messages']) => collect(httpChat('', fake)({ ...request, messages }, new AbortController().signal));
    expect(await ask(long(21))).toEqual([{ type: 'shortened' }, { type: 'text', text: 'a' }, { type: 'full' }]);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.length).toBeGreaterThanOrEqual(5);
    expect([sent[1]![0].role, sent[1]!.at(-1).content.slice(0, 3)]).toEqual(['user', '20 ']);
    expect(await ask(long(3))).toEqual([{ type: 'text', text: 'a' }, { type: 'full' }]);
    expect(shorten(long(1), 10)).toBeNull();
    const refuse = (async () => new Response('{"error":{"type":"exceed_context_size_error","n_prompt_tokens":900,"n_ctx":800}}', { status: 400 })) as unknown as typeof fetch;
    await expect(collect(httpChat('', refuse)({ ...request, messages: long(3) }, new AbortController().signal))).rejects.toThrow('too long for the model');
  });
  it('sends sound, and leaves out empty text', () => {
    expect(toApiMessage({ id: '3', role: 'user', text: '', audio: ['data:audio/wav;base64,UklG'] }).content).toEqual([{ type: 'input_audio', input_audio: { data: 'UklG', format: 'wav' } }]);
  });
  it("shows the server's own error, or the status when there is none", async () => {
    const reply = (r: Response) => httpChat('', (async () => r) as typeof fetch)(request, new AbortController().signal);
    await expect(collect(reply(Response.json({ error: { message: 'Invalid API Key' } }, { status: 401 })))).rejects.toThrow('Invalid API Key');
    await expect(collect(reply(new Response('x', { status: 503 })))).rejects.toThrow('503');
  });
});
