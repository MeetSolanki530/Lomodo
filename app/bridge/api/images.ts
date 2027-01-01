import { randomInt } from 'node:crypto';
import { LARGEST, type PictureModel, type PictureWish } from '../media/pictures.ts';
import { ApiError } from './errors.ts';

/**
 * Requests for images in the form of OpenAI (developers.openai.com/api/reference/resources/images, read on 2027-01-01), and the fields
 * that local models have besides, by the names that other programs use for them.
 */
type Item = Record<string, unknown>;
const FORMATS = ['png', 'jpeg', 'webp'] as const;
/** OpenAI lets its models work longer for a better picture. Here that means more steps. */
const QUALITY: Record<string, number> = { auto: 1, standard: 1, medium: 1, low: 0.6, high: 1.5, hd: 1.5, xhigh: 2, max: 2 };
/** As long as OpenAI allows. */
const LONGEST = 32_000;
/** The longest side that OpenAI allows. */
const SIDE = 3840;
const bad = (code: string, message: string, field: string) => new ApiError(400, code, message, field);
const given = (value: unknown) => value !== undefined && value !== null && value !== '';
/** The names of the image models of OpenAI. Apps that were made for it send them. */
export const isPictureName = (name: unknown) => typeof name === 'string' && /^(gpt-image-|dall-e-|chatgpt-image)/.test(name);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPicture = (data: Buffer) => data.subarray(0, 8).equals(PNG) || data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP');

/** Width and height of a picture, from its first bytes. Null when they cannot be read. */
export function sizeIn(data: Buffer): [number, number] | null {
  try {
    if (data.subarray(0, 8).equals(PNG)) return [data.readUInt32BE(16), data.readUInt32BE(20)];
    if (data.toString('latin1', 0, 4) === 'RIFF') {
      const kind = data.toString('latin1', 12, 16);
      if (kind === 'VP8X') return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
      if (kind === 'VP8L') { const bits = data.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
      return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    }
    for (let at = 2; at < data.length;) {
      const [mark, kind] = [data[at], data[at + 1]!];
      if (mark !== 0xff) return null;
      if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
      at += 2 + data.readUInt16BE(at + 2);
    }
  } catch { /* It ends too early. */ }
  return null;
}

/** A number of a request, which forms send as text. The first of its names that is there counts. */
function number(body: Item, fields: string[], usual: number, least: number, most: number, whole = true): number {
  const field = fields.find((name) => given(body[name]));
  if (!field) return usual;
  const value = Number(body[field]);
  if (!Number.isFinite(value) || value < least || value > most || (whole && !Number.isInteger(value))) throw bad('invalid_value', `'${field}' must be ${whole ? 'a whole number ' : ''}from ${least} to ${most}.`, field);
  return value;
}

/** The size that comes next to the one that was asked for, and that the model can make. 'like' is the picture that is changed. */
export function sizeFor(body: Item, { width, height, multiple }: PictureModel['recipe'], like: [number, number] | null = null): [number, number] {
  const round = (n: number) => Math.round(n / multiple) * multiple;
  const { size } = body;
  let [x, y] = [width, height];
  let field = 'size';
  if (given(size) && size !== 'auto') {
    const [, w, h] = /^(\d{1,5})x(\d{1,5})$/.exec(String(size)) ?? [];
    if (!w) throw bad('invalid_size', `'size' must be auto, or width and height like 1024x1024, 1536x1024 or 1024x1536.`, 'size');
    [x, y] = [Number(w), Number(h)];
  } else if (given(body.width) || given(body.height)) {
    field = given(body.width) ? 'width' : 'height';
    [x, y] = [number(body, ['width'], width, 1, 99_999), number(body, ['height'], height, 1, 99_999)];
  } else if (like && like[0] && like[1]) {
    // As many pixels as the model likes best, in the shape of the picture.
    const more = Math.sqrt((width * height) / (like[0] * like[1]));
    [x, y] = like.map((n) => Math.min(SIDE, Math.max(2 * multiple, round(n * more)))) as [number, number];
  }
  if (Math.min(x, y) < 64 || Math.max(x, y) > SIDE || x * y > LARGEST) throw bad('invalid_size', `${x}x${y} is not possible. Each side can have from 64 to ${SIDE} pixels, and the whole picture up to ${LARGEST.toLocaleString('en')}.`, field);
  return [Math.max(multiple, round(x)), Math.max(multiple, round(y))];
}

export function pictureWish(model: PictureModel, body: Item, images: Buffer[] = [], mask: Buffer | null = null): PictureWish {
  const { recipe } = model;
  const { prompt, output_format: format = 'png', negative_prompt: not = '', quality } = body;
  if (typeof prompt !== 'string' || !prompt.trim()) throw bad('invalid_prompt', "'prompt' must say what the picture shows.", 'prompt');
  for (const [name, text] of [['prompt', prompt], ['negative_prompt', String(not ?? '')]] as const) if (text.length > LONGEST) throw bad('prompt_too_long', `'${name}' can have ${LONGEST.toLocaleString('en')} letters, and this one has ${text.length.toLocaleString('en')}.`, name);
  if (!FORMATS.includes((format ?? 'png') as never)) throw bad('unsupported_format', `'${String(format)}' is not possible. Use png, jpeg or webp.`, 'output_format');
  if (body.response_format === 'url') throw bad('unsupported_format', "Pictures are sent as 'b64_json'. They are also in the library of Lomodo.", 'response_format');
  if (body.background === 'transparent') throw bad('unsupported_background', 'This model makes pictures without transparent parts. Leave out background.', 'background');
  if (given(quality) && !Object.hasOwn(QUALITY, String(quality))) throw bad('invalid_value', `'quality' can be ${Object.keys(QUALITY).join(', ')}.`, 'quality');
  const most = recipe.edits ? 4 : 1;
  if (images.length > most) throw bad('too_many_images', most === 1 ? `${model.name} can change one picture at a time.` : `Up to ${most} pictures can go in.`, 'image');
  if (mask && !images.length) throw bad('image_missing', "A 'mask' needs the picture that it belongs to.", 'image');
  for (const [name, image] of [...images.map((i) => ['image', i] as const), ...(mask ? [['mask', mask] as const] : [])]) if (!isPicture(image)) throw bad('invalid_image', 'This is not a picture. Use PNG, JPEG or WebP.', name);
  const [width, height] = sizeFor(body, recipe, images[0] ? sizeIn(images[0]) : null);
  // Fast models are made for an exact number of steps, and more of them make the picture worse.
  const steps = recipe.guidance === 1 ? recipe.steps : Math.min(100, Math.max(1, Math.round(recipe.steps * (QUALITY[String(quality ?? 'auto')] ?? 1))));
  const seed = number(body, ['seed'], -1, -1, 2 ** 31 - 1);
  return {
    prompt: prompt.trim(), not: String(not ?? ''), width, height, images, mask, format: (format ?? 'png') as PictureWish['format'],
    count: number(body, ['n', 'batch_size'], 1, 1, 10), steps: number(body, ['steps', 'num_inference_steps'], steps, 1, 100), guidance: number(body, ['guidance', 'guidance_scale', 'cfg_scale'], recipe.guidance, 0, 30, false),
    compression: number(body, ['output_compression'], 100, 0, 100), strength: number(body, ['strength', 'denoising_strength'], 0.75, 0, 1, false), seed: seed < 0 ? randomInt(2 ** 31) : seed,
  };
}

/** What both the whole answer and the last event of a stream say about a picture. */
const facts = (wish: PictureWish) => ({ background: 'opaque', output_format: wish.format, size: `${wish.width}x${wish.height}` });
export const pictureAnswer = (files: { data: Uint8Array }[], wish: PictureWish, model: string) => ({ created: Math.floor(Date.now() / 1000), model, data: files.map(({ data }, i) => ({ b64_json: Buffer.from(data).toString('base64'), seed: (wish.seed + i) % 2 ** 31 })), ...facts(wish), steps: wish.steps });
/** Events as OpenAI streams them. */
export const pictureEvent = (kind: 'image_generation' | 'image_edit', stage: 'partial_image' | 'completed', b64: string, wish: PictureWish, more: Item = {}) => {
  const type = `${kind}.${stage}`;
  return `event: ${type}\ndata: ${JSON.stringify({ type, b64_json: b64, created_at: Math.floor(Date.now() / 1000), ...facts(wish), ...more })}\n\n`;
};
