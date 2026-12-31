import { spawn } from 'node:child_process';
import type { ServerResponse } from 'node:http';
import { isReadable, kindOfVoice, speakerFor, speakersOf } from '../../src/lib/voices.ts';
import { languageName } from '../../src/lib/call/languages.ts';
import type { LocalModel } from '../models/library.ts';
import { type VoiceEngine, VOICE_RATE } from '../engine/voice.ts';
import { program } from './decode.ts';
import { ApiError } from './errors.ts';
import { wavOf } from './sound.ts';
import { languageOf } from './spoken.ts';

type Item = Record<string, unknown>;
const TYPES: Record<string, string> = { wav: 'audio/wav', pcm: `audio/pcm;rate=${VOICE_RATE};encoding=signed-int;bits=16`, mp3: 'audio/mpeg', aac: 'audio/aac', flac: 'audio/flac' };
/** Letters in one request. OpenAI takes 4,096. This is about two hours of speech. */
const LONGEST = 100_000;
/** The names of the voice models of OpenAI. Apps that were made for it send them. */
export const isVoiceName = (name: unknown) => typeof name === 'string' && /^(tts-1|gpt-[\w.-]*tts)/.test(name);

/** Packs samples with the encoders of Windows. */
export function pack(samples: Buffer, format: string, rate = VOICE_RATE): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const file = program();
    const failed = () => reject(new ApiError(500, 'encoder_failed', `Windows could not make ${format} on this PC. Ask for wav instead.`, 'response_format'));
    if (!file) return failed();
    const child = spawn(file, ['--encode', format, String(rate)], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 120_000 });
    const parts: Buffer[] = [];
    child.stdout.on('data', (part) => parts.push(part));
    child.once('error', failed);
    child.once('close', (code) => (code === 0 && parts.length ? resolve(Buffer.concat(parts)) : failed()));
    child.stdin.on('error', () => {});
    child.stdin.end(samples);
  });
}

export interface Wish { text: string; voice: string; speed: number }
/** Checks what a voice is asked to read, and says what is wrong in words that help. */
export function wishOf(model: Pick<LocalModel, 'voice' | 'languages' | 'name'>, { input, voice, speed = 1 }: Item): Wish {
  if (typeof input !== 'string' || !/[\p{L}\p{N}]/u.test(input)) throw new ApiError(400, 'invalid_input', "'input' must be the text to read.", 'input');
  if (input.length > LONGEST) throw new ApiError(400, 'input_too_long', `The text has ${input.length} letters, and ${LONGEST} are possible in one request.`, 'input');
  const kind = model.voice ?? '';
  const knows = model.languages?.length ? model.languages : kindOfVoice(kind).languages;
  const language = languageOf(input);
  // A few foreign words are fine. A text in another language would come out as noise.
  if (!isReadable(input, knows) || (language !== null && !knows.includes(language))) throw new ApiError(400, 'language_not_supported', `${model.name} only reads ${knows.map(languageName).join(', ')}.`, 'input');
  const named = typeof voice === 'object' ? (voice as Item | null)?.id : voice;
  const speaker = speakerFor(kind, String(named ?? ''));
  if (!speaker) throw new ApiError(400, 'voice_not_found', `There is no voice '${String(named)}'. These exist: ${speakersOf(kind).map((s) => s.id).join(', ')}.`, 'voice');
  if (typeof speed !== 'number' || !(speed >= 0.25 && speed <= 4)) throw new ApiError(400, 'invalid_speed', "'speed' must be from 0.25 to 4.", 'speed');
  if (speed !== 1 && !kindOfVoice(kind).speed) throw new ApiError(400, 'speed_not_supported', `${model.name} has only one speed. Leave out 'speed'.`, 'speed');
  return { text: input, voice: speaker.id, speed };
}

/** The voices of all models that read aloud. */
export const voicesOf = (models: LocalModel[]) => ({ voices: models.flatMap((m) => speakersOf(m.voice ?? '').map(({ id, name, accent, sex }) => ({ id, name, languages: accent ? [accent] : m.languages?.length ? m.languages : kindOfVoice(m.voice ?? '').languages, ...(sex ? { gender: sex === 'f' ? 'female' : 'male' } : {}), model: m.short }))) });

/** Answers a request for speech in the form of OpenAI (developers.openai.com/api/reference, read on 2026-12-31). Without a format it sends WAV, as this app always did. */
export async function speech(engine: VoiceEngine, model: LocalModel, body: Item, response: ServerResponse, signal: AbortSignal) {
  const format = String(body.response_format ?? 'wav');
  if (!TYPES[format]) throw new ApiError(400, 'unsupported_format', `'${format}' is not possible. Use mp3, wav, pcm, aac or flac.`, 'response_format');
  const events = body.stream_format === 'sse';
  const sound = engine.speak(model, wishOf(model, body), signal);
  // The first piece is there before the answer begins, so that what goes wrong until then gets a proper error.
  const first = await sound.next().catch((error: Error) => { throw signal.aborted ? error : new ApiError(503, /memory/i.test(error.message) ? 'out_of_memory' : 'model_failed', error.message, 'model'); });
  const all = (async function* () { if (!first.done) yield first.value; yield* sound; })();
  const send = (event: Item) => response.write(`data: ${JSON.stringify(event)}\n\n`);
  if (events) response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  if (format === 'pcm' || (format === 'wav' && body.stream_format === 'audio')) {
    if (!events) {
      response.writeHead(200, { 'Content-Type': TYPES[format] });
      // The length is not known yet, so it says the longest one, which players take for "until the end".
      if (format === 'wav') { const head = wavOf(Buffer.alloc(0), VOICE_RATE); head.writeUInt32LE(0xffff_ffff, 4); head.writeUInt32LE(0xffff_ffff, 40); response.write(head); }
    }
    for await (const piece of all) if (events) send({ type: 'speech.audio.delta', audio: piece.toString('base64') }); else response.write(piece);
  } else {
    const parts: Buffer[] = [];
    for await (const piece of all) parts.push(piece);
    const samples = Buffer.concat(parts);
    const packed = format === 'wav' ? wavOf(samples, VOICE_RATE) : await pack(samples, format);
    if (!events) return void response.writeHead(200, { 'Content-Type': TYPES[format], 'Content-Length': packed.length }).end(packed);
    for (let at = 0; at < packed.length; at += 48_000) send({ type: 'speech.audio.delta', audio: packed.toString('base64', at, at + 48_000) });
  }
  if (events) send({ type: 'speech.audio.done' });
  response.end();
}
