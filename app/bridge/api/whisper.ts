import { type IncomingMessage, request } from 'node:http';
import { WHISPER_LANGUAGES } from '../../src/lib/heard.ts';
import { languageName } from '../models/tiny.ts';
import { ApiError } from './errors.ts';

/** What OpenAI's own Whisper can answer with. */
export const FORMATS = ['json', 'text', 'srt', 'vtt', 'verbose_json'] as const;
export type Format = (typeof FORMATS)[number];
export const LANGUAGES = new Set(WHISPER_LANGUAGES);
interface Word { word: string; start: number; end: number }
interface Segment { id: number; text: string; start: number; end: number; tokens?: number[]; words?: Word[]; temperature: number; avg_logprob: number; no_speech_prob: number }
export interface Written { language: string; duration: number; text: string; segments: Segment[] }

/** Sends a sound to whisper.cpp. Not with fetch, which gives up after five minutes: a long recording takes longer without a graphics card. */
export async function write(url: string, sound: Blob, fields: Record<string, string>, signal: AbortSignal): Promise<Written> {
  const form = new FormData();
  form.append('file', sound, 'sound');
  for (const [name, value] of Object.entries({ temperature: '0', ...fields, response_format: 'verbose_json' })) form.append(name, value);
  const packed = new Response(form);
  const body = Buffer.from(await packed.arrayBuffer());
  const answer = await new Promise<IncomingMessage>((resolve, reject) => {
    const sent = request(`${url}/inference`, { method: 'POST', signal, headers: { 'Content-Type': packed.headers.get('content-type')!, 'Content-Length': body.length } }, resolve);
    sent.once('error', reject);
    sent.end(body);
  });
  const chunks: Buffer[] = [];
  for await (const chunk of answer) chunks.push(chunk);
  const said = Buffer.concat(chunks).toString('utf8');
  if (answer.statusCode === 400) throw new ApiError(400, 'invalid_audio', 'This file could not be read as sound.', 'file');
  if (answer.statusCode === 422) throw new ApiError(400, 'language_not_installed', `This is ${languageName(String(JSON.parse(said).error))}, and no TinyASR on this PC knows it. Download the one for this language on the Models page, or load a Whisper model.`, 'language');
  if (answer.statusCode !== 200) throw new ApiError(502, 'engine_error', `The speech engine answered with status ${answer.statusCode}.`);
  const { language, duration, text, segments = [] } = JSON.parse(said) as Written;
  // Lines are cut anywhere, and each begins with its own space where the language has one.
  // TinyASR gives the code, and Whisper the name.
  return { language: /^[a-z]{2,3}$/.test(language) ? languageName(language).toLowerCase() : language, duration, text: text.replaceAll('\n', '').trim(), segments };
}

/** The engine gives pieces of words. The first piece of each begins with a space. */
function wordsOf(segments: Segment[]): Word[] {
  const words: Word[] = [];
  for (const { words: pieces = [] } of segments) for (const { word, start, end } of pieces) {
    const last = words.at(-1);
    if (last && !/^\s/.test(word) && !/[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]/.test(word)) {
      last.word += word;
      if (/\p{L}|\p{N}/u.test(word)) last.end = end;
    } else words.push({ word: word.trimStart(), start, end });
  }
  return words.filter(({ word }) => word);
}

function clock(seconds: number, comma: string): string {
  const ms = Math.round(seconds * 1000);
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${comma}${String(ms % 1000).padStart(3, '0')}`;
}

/** A transcript in the form that was asked for, as OpenAI describes it. */
export function shape(written: Written, format: Format, parts: string[] = []): { type: string; body: string } {
  const { language, duration, text, segments } = written;
  const lines = segments.filter((s) => s.text.trim());
  switch (format) {
    case 'text': return { type: 'text/plain; charset=utf-8', body: text };
    case 'srt': return { type: 'application/x-subrip; charset=utf-8', body: lines.map((s, i) => `${i + 1}\n${clock(s.start, ',')} --> ${clock(s.end, ',')}\n${s.text.trim()}\n\n`).join('') };
    case 'vtt': return { type: 'text/vtt; charset=utf-8', body: `WEBVTT\n\n${lines.map((s) => `${clock(s.start, '.')} --> ${clock(s.end, '.')}\n${s.text.trim()}\n\n`).join('')}` };
    case 'json': return { type: 'application/json', body: JSON.stringify({ text }) };
    case 'verbose_json': return { type: 'application/json', body: JSON.stringify({
      task: 'transcribe', language, duration, text,
      ...(parts.includes('word') ? { words: wordsOf(segments) } : {}),
      ...(!parts.length || parts.includes('segment') ? { segments: lines.map(({ words: _, ...s }, id) => ({ ...s, id })) } : {}),
    }) };
  }
}
