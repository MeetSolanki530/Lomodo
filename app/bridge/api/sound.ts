import { readWav, wavBytes } from '../../src/lib/wav.ts';
import { RATE, decode, tooLarge } from './decode.ts';
import { ApiError } from './errors.ts';

type Item = Record<string, unknown>;
/** Reads an uploaded file. */
export type Shelf = (id: string) => { data: Buffer; name: string } | null;

/** The limits of OpenAI: for one sound inside a request, and for all sound of a request once it is unpacked. */
const INLINE = 50 * 1024 ** 2;
const UNPACKED = 64 * 1024 ** 2;
const TYPES: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', pcm: 'audio/pcm' };
const bad = (message: string) => new ApiError(400, 'invalid_audio', message, 'input');
export const typeOf = (name: string) => TYPES[name.split('.').at(-1)!.toLowerCase()] ?? '';

/** From the first bytes, because the given type is often wrong. */
function sniff(data: Buffer): string {
  const start = data.toString('latin1', 0, 12);
  if (/^RIFF.{4}WAVE/s.test(start)) return 'audio/wav';
  if (start.startsWith('fLaC')) return 'audio/flac';
  if (start.startsWith('OggS')) return 'audio/ogg';
  if (start.startsWith('ID3')) return 'audio/mpeg';
  if (start.slice(4, 8) === 'ftyp') return 'audio/mp4';
  if (data.length > 4 && data.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (data.length > 2 && data[0] === 0xff && (data[1]! & 0xe0) === 0xe0) return (data[1]! & 0x06) === 0 ? 'audio/aac' : 'audio/mpeg';
  return '';
}

/** Puts the head of a WAV file in front of plain samples of one channel. */
export function wavOf(samples: Buffer, rate = RATE): Buffer<ArrayBuffer> {
  const head = Buffer.alloc(44);
  head.write('RIFF'); head.writeUInt32LE(36 + samples.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

/** A sound in a form that the engines read. WAV stays as it is. The rest is unpacked, so that long ones can be split. */
export async function readable(data: Buffer, given: string, most: number): Promise<{ data: Buffer; type: string }> {
  const type = sniff(data) || given;
  if (type === 'audio/wav') {
    if (data.length > most) throw tooLarge(most);
    return { data, type };
  }
  const samples = await decode(data, type || 'audio/mpeg', most);
  if (samples) return { data: wavOf(samples), type: 'audio/wav' };
  // The engines read these two by themselves, in case Windows cannot.
  if (['audio/mpeg', 'audio/flac'].includes(type)) return { data, type };
  throw bad('This could not be read as sound. Use WAV, MP3, FLAC, M4A, WebM or OGG.');
}

/** Chat models that hear, such as LFM3 Omni, misunderstand telephone sound (8 kHz) unless it is doubled to the rate they expect. */
const LOWEST = 11_025;
const isLow = (data: Buffer) => sniff(data) === 'audio/wav' && data.length >= 28 && data.readUInt32LE(24) < LOWEST;
function lifted(data: Buffer): Buffer {
  const sound = isLow(data) ? readWav(new Uint8Array(data).buffer) : null;
  if (!sound) return data;
  const { samples, rate } = sound;
  return Buffer.from(wavBytes(Float32Array.from({ length: samples.length * 2 }, (_, i) => (i % 2 ? (samples[(i - 1) / 2]! + (samples[(i + 1) / 2] ?? 0)) / 2 : samples[i / 2]!)), rate * 2));
}

/** The sound of one 'input_audio' part, in any of the forms that OpenAI describes. */
async function take(part: Item, shelf: Shelf, most: number): Promise<{ data: Buffer; type: string }> {
  const { data, format, audio_url: address, file_id: id } = { ...part, ...(part.input_audio as Item | undefined) };
  const plain = format as { type?: unknown; sample_rate?: unknown } | undefined;
  const raw = (samples: Buffer) => {
    const rate = Number(plain?.sample_rate);
    if (plain?.type !== 'audio/pcm' || !Number.isInteger(rate) || rate < 8000 || rate > 48_000) throw bad("Plain samples need 'format' with the type 'audio/pcm' and a 'sample_rate' from 8000 to 48000.");
    if (!samples.length || samples.length % 2) throw bad('Plain samples must be 16 bits each, in one channel.');
    if (samples.length > most) throw tooLarge(UNPACKED);
    return { data: wavOf(samples, rate), type: 'audio/wav' };
  };
  if (typeof id === 'string') {
    const file = shelf(id);
    if (!file) throw new ApiError(404, 'file_not_found', `There is no file '${id}'. It was deleted, or its time was over.`, 'input');
    return typeOf(file.name) === 'audio/pcm' || plain?.type === 'audio/pcm' ? raw(file.data) : readable(file.data, typeOf(file.name), most);
  }
  if (typeof address === 'string') {
    const [, type, text] = /^data:([\w./+-]+)(?:;[\w=."+-]+)*;base64,([A-Za-z0-9+/_=\s-]+)$/.exec(address.length > INLINE ? '' : address) ?? [];
    if (address.length > INLINE) throw new ApiError(400, 'audio_too_large', 'A sound inside a request can have 50 MB. Upload it at /v1/files, and send its file_id.', 'input');
    if (!type || !text) throw bad("'audio_url' must be a data URL with base64, such as data:audio/mpeg;base64,... Lomodo does not open web addresses.");
    const bytes = Buffer.from(text, 'base64');
    return type === 'audio/pcm' ? raw(bytes) : readable(bytes, type, most);
  }
  if (typeof data !== 'string' || !data || typeof format !== 'string' || !TYPES[format] || format === 'pcm') throw bad("Sound needs a 'file_id', an 'audio_url', or base64 'data' with a 'format' such as wav or mp3.");
  return readable(Buffer.from(data, 'base64'), TYPES[format], most);
}

/** Changes every 'input_audio' part of a conversation, one after another. Null when there is none. */
async function eachSound(items: Item[], hears: boolean, change: (sound: { data: Buffer; type: string }) => Item, shelf: Shelf, only: (part: Item) => boolean = () => true): Promise<Item[] | null> {
  let left = UNPACKED;
  let found = false;
  const swap = async (content: unknown) => {
    if (!Array.isArray(content)) return content;
    const parts: unknown[] = [];
    for (const part of content as (Item | null)[]) {
      if (part?.type !== 'input_audio' || !only(part)) { parts.push(part); continue; }
      if (!hears) throw new ApiError(400, 'audio_not_supported', 'The loaded model cannot hear. Load one that takes sound.', 'input');
      found = true;
      const sound = await take(part, shelf, left).catch((error) => { throw error.code === 'audio_too_large' && !String(error.message).includes('/v1/files') ? tooLarge(UNPACKED) : error; });
      left -= sound.data.length;
      parts.push(change({ ...sound, data: lifted(sound.data) }));
    }
    return parts;
  };
  const changed: Item[] = [];
  // The result of a tool can hold sound too.
  for (const item of items) {
    changed.push(Array.isArray(item?.content) ? { ...item, content: await swap(item.content) } : Array.isArray(item?.output) ? { ...item, output: await swap(item.output) } : item);
  }
  return found ? changed : null;
}

/**
 * The engine refuses 'input_audio' in the Responses API, but reads any media sent as 'input_image' by its content.
 * This gives the same answers as sound in chat completions.
 */
export const withSound = (items: Item[], hears: boolean, shelf: Shelf = () => null) =>
  eachSound(items, hears, ({ data, type }) => ({ type: 'input_image', image_url: `data:${type};base64,${data.toString('base64')}` }), shelf);

/** Chat completions take WAV and MP3 as they are. Other sounds are changed to WAV. */
export const withChatSound = (messages: Item[], hears: boolean, shelf: Shelf = () => null) =>
  eachSound(messages, hears, ({ data, type }) => ({ type: 'input_audio', input_audio: { data: data.toString('base64'), format: type === 'audio/mpeg' ? 'mp3' : 'wav' } }), shelf,
    (part) => {
      const { format, data } = (part.input_audio ?? {}) as Item;
      return !['wav', 'mp3'].includes(String(format)) || isLow(Buffer.from(String(data).slice(0, 64), 'base64'));
    });
