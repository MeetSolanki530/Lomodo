import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import { ApiError } from './errors.ts';

type Item = Record<string, unknown>;
/** Makes speech from a text: a WAV file, or plain samples of 16 bits. */
export type Say = (text: string, voice: unknown, format: 'wav' | 'pcm', signal: AbortSignal) => Promise<Response>;
const HOUR = 3600;
const PIECE = 48_000;

/** What was said in each spoken answer, because a later request may only name its id. */
const kept = new Map<string, { text: string; until: number }>();
const now = () => Math.floor(Date.now() / 1000);

/** The voice and format of a request for a spoken answer (developers.openai.com/api/docs/guides/audio-chat-completions, read on 2026-12-29). Null for a written one. */
export function voiceOf(body: Item): { voice: unknown; format: 'wav' | 'pcm16' } | null {
  if (!Array.isArray(body.modalities) || !body.modalities.includes('audio')) return null;
  const { voice, format = 'wav' } = (body.audio ?? {}) as Item;
  if (!body.audio) throw new ApiError(400, 'invalid_request', "A spoken answer needs 'audio' with a voice and a format.", 'audio');
  if (body.stream === true && format !== 'pcm16') throw new ApiError(400, 'unsupported_format', "A streamed answer can only be spoken in the format 'pcm16'.", 'audio.format');
  if (format !== 'wav' && format !== 'pcm16') throw new ApiError(400, 'unsupported_format', `'${format}' is not possible. Use wav or pcm16.`, 'audio.format');
  return { voice: typeof voice === 'object' ? (voice as Item | null)?.id : voice, format };
}

/** Earlier spoken answers are sent as an id. The model reads what was said. */
export function withSpoken(messages: unknown): unknown {
  if (!Array.isArray(messages)) return messages;
  return messages.map((m: Item) => {
    const id = (m?.audio as Item | null | undefined)?.id;
    if (m?.role !== 'assistant' || typeof id !== 'string') return m;
    const { audio: _, ...rest } = m;
    if (typeof m.content === 'string' && m.content) return rest;
    const known = kept.get(id);
    if (!known || known.until < now()) throw new ApiError(400, 'audio_not_found', `The spoken answer '${id}' is no longer kept. Send its text as 'content' instead.`, 'messages');
    return { ...rest, content: known.text };
  });
}

function remember(text: string) {
  const id = `audio_${randomBytes(12).toString('hex')}`;
  for (const [old, { until }] of kept) if (until < now() || kept.size > 500) kept.delete(old);
  kept.set(id, { text, until: now() + HOUR });
  return { id, expires_at: now() + HOUR };
}

/** A whole answer with its sound. The text is then in the transcript, as with OpenAI. */
export async function spokenAnswer(answer: Item, voice: NonNullable<ReturnType<typeof voiceOf>>, say: Say, signal: AbortSignal): Promise<Item> {
  const [choice] = answer.choices as { message: Item }[];
  const text = String(choice!.message.content ?? '');
  // A call of a tool is not read out.
  if (!text.trim()) return answer;
  const sound = Buffer.from(await (await say(text, voice.voice, voice.format === 'wav' ? 'wav' : 'pcm', signal)).arrayBuffer());
  return { ...answer, choices: [{ ...choice, message: { ...choice!.message, content: null, audio: { ...remember(text), data: sound.toString('base64'), transcript: text } } }] };
}

/** Passes a streamed answer on. The words come as they are written, and the sound follows them. */
export async function spokenStream(body: AsyncIterable<Uint8Array>, response: ServerResponse, voice: NonNullable<ReturnType<typeof voiceOf>>, say: Say, signal: AbortSignal) {
  const send = (event: Item) => { if (!response.destroyed) response.write(`data: ${JSON.stringify(event)}\n\n`); };
  const decoder = new StringDecoder('utf8');
  const { id, expires_at } = remember('');
  let text = '';
  let pending = '';
  let frame: Item = {};
  const last: Item[] = [];
  const part = (audio: Item) => send({ ...frame, choices: [{ index: 0, delta: { audio: { id, ...audio } }, finish_reason: null }] });
  for await (const chunk of body) {
    const lines = (pending + decoder.write(Buffer.from(chunk))).split('\n');
    pending = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: {')) continue;
      const event = JSON.parse(line.slice(6)) as Item & { choices?: { delta?: Item; finish_reason?: unknown }[] };
      if (event.error) { send(event); continue; }
      const { choices: _, usage: __, timings: ___, ...head } = event;
      frame = head;
      const choice = event.choices?.[0];
      // The end waits for the sound.
      if (!choice || choice.finish_reason) { last.push(event); continue; }
      const words = choice.delta?.content;
      if (typeof words !== 'string') { send(event); continue; }
      text += words;
      part({ transcript: words });
    }
  }
  kept.set(id, { text, until: expires_at });
  if (text.trim()) {
    let rest = Buffer.alloc(0);
    for await (const chunk of (await say(text, voice.voice, 'pcm', signal)).body ?? []) {
      rest = Buffer.concat([rest, chunk]);
      for (; rest.length >= PIECE; rest = rest.subarray(PIECE)) part({ data: rest.toString('base64', 0, PIECE) });
    }
    if (rest.length) part({ data: rest.toString('base64') });
    part({ expires_at });
  }
  last.forEach(send);
  response.end('data: [DONE]\n\n');
}
