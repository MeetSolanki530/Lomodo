import type { IncomingMessage, ServerResponse } from 'node:http';
import { Busy } from '../media/maker.ts';
import type { Atelier } from '../media/atelier.ts';
import type { PictureModel } from '../media/pictures.ts';
import { NoRoom } from '../media/place.ts';
import { ApiError } from './errors.ts';
import { json, parse, readAll } from './http.ts';
import { isPictureName, pictureAnswer, pictureEvent, pictureWish } from './images.ts';

/** /v1/images/generations and /v1/images/edits, in the form of OpenAI. */
type Item = Record<string, unknown>;
const bad = (code: string, message: string, field: string) => new ApiError(400, code, message, field);

/** Pictures of a JSON request. Only those that are in it: Lomodo fetches nothing from an address that a request names. */
function inside(value: unknown, field: string): Buffer[] {
  return (Array.isArray(value) ? value : value ? [value] : []).map((one: unknown) => {
    const address = typeof one === 'string' ? one : (one as { image_url?: unknown } | null)?.image_url;
    const [, data] = /^data:image\/[\w.+-]+;base64,([\w+/=\s]+)$/.exec(typeof address === 'string' ? address : '') ?? [];
    if (!data) throw bad('invalid_image', `Send each picture in '${field}' as a data address (data:image/png;base64,...), or the whole request as a form with files.`, field);
    return Buffer.from(data, 'base64');
  });
}

export class PictureApi {
  constructor(readonly atelier: Atelier) {}

  /** As they stand in the list of models. */
  models(): Item[] {
    const loaded = this.atelier.maker.loaded;
    return this.atelier.models().map(({ id, short, name }) => ({
      id: short, object: 'model', created: 0, owned_by: 'stable-diffusion.cpp', type: 'model', display_name: name, created_at: new Date(0).toISOString(),
      architecture: { input_modalities: ['text', 'image'], output_modalities: ['image'] }, status: { value: loaded === id ? 'loaded' : 'unloaded' },
    }));
  }
  /** Whether a request for a chat names a model for images. */
  knows(name: string | undefined) { return name !== undefined && this.atelier.models().some((m) => m.id === name || m.short === name.toLowerCase()); }

  async #read(request: IncomingMessage): Promise<{ body: Item; images: Buffer[]; mask: Buffer | null }> {
    const data = await readAll(request);
    const type = request.headers['content-type'] ?? '';
    if (!type.startsWith('multipart/')) {
      const body = parse(data);
      return { body, images: inside(body.images ?? body.image, body.images ? 'images' : 'image'), mask: inside(body.mask, 'mask')[0] ?? null };
    }
    const form = await new Response(data, { headers: { 'Content-Type': type } }).formData().catch(() => { throw new ApiError(400, 'invalid_form', 'This form cannot be read.'); });
    const bytes = (field: string) => Promise.all([...form.getAll(field), ...form.getAll(`${field}[]`)].map(async (file) => {
      if (typeof file === 'string') throw bad('invalid_image', `Send '${field}' as a file.`, field);
      return Buffer.from(await file.arrayBuffer());
    }));
    return { images: await bytes('image'), mask: (await bytes('mask'))[0] ?? null, body: Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')) };
  }

  #model(named: unknown): PictureModel {
    const wanted = typeof named === 'string' && named && !isPictureName(named) ? named : undefined;
    let model: PictureModel | null;
    try { model = this.atelier.model(wanted); } catch (error) { throw new ApiError(409, 'model_not_complete', (error as Error).message, 'model'); }
    if (!model) throw new ApiError(404, 'model_not_found', wanted ? `There is no model for images called '${wanted}'. GET /v1/models lists them.` : 'There is no model for images on this PC. Download one in Lomodo: Playground, Images.', 'model');
    return model;
  }

  /** Gives the short name of the model that was used, for the log. */
  async handle(request: IncomingMessage, response: ServerResponse, pathname: string): Promise<string> {
    const edits = pathname === '/v1/images/edits';
    if (!edits && pathname !== '/v1/images/generations') throw new ApiError(404, 'not_found', `There is nothing at ${pathname}. Images are made at /v1/images/generations and changed at /v1/images/edits.`);
    if (request.method !== 'POST') throw new ApiError(405, 'method_not_allowed', `${pathname} is asked with POST.`);
    const { body, images, mask } = await this.#read(request);
    if (edits && !images.length) throw bad('image_missing', "Send the picture that should change in 'image'.", 'image');
    const model = this.#model(body.model);
    const wish = pictureWish(model, body, edits ? images : [], edits ? mask : null);
    const streams = body.stream === true || body.stream === 'true';
    const partial = body.partial_images === undefined || body.partial_images === null ? 0 : Number(body.partial_images);
    if (!Number.isInteger(partial) || partial < 0 || partial > 3) throw bad('invalid_value', "'partial_images' must be a whole number from 0 to 3.", 'partial_images');
    const control = new AbortController();
    response.once('close', () => { if (!response.writableFinished) control.abort(); });
    const kind = edits ? 'image_edit' : 'image_generation';
    let sent = 0;
    const seen = ({ preview, done, of }: { preview?: string; done?: number | null; of?: number | null }) => {
      // Spread over the work: one of two comes after a third of the steps, and the other after two thirds.
      if (!streams || !preview || !done || !of || sent >= partial || done / of < (sent + 1) / (partial + 1)) return;
      if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      response.write(pictureEvent(kind, 'partial_image', preview.slice(preview.indexOf(',') + 1), wish, { partial_image_index: sent++, output_format: 'png' }));
    };
    try {
      const { files } = await this.atelier.make(model, wish, 'api', control.signal, seen);
      if (!streams) { json(response, 200, pictureAnswer(files, wish, model.short)); return model.short; }
      if (!response.headersSent) response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      for (const { data } of files) response.write(pictureEvent(kind, 'completed', Buffer.from(data).toString('base64'), wish));
      response.end();
    } catch (error) {
      if (control.signal.aborted) return model.short;
      const known = error instanceof ApiError ? error : error instanceof Busy ? new ApiError(429, 'too_many_requests', error.message) : error instanceof NoRoom ? new ApiError(503, 'not_enough_memory', error.message) : new ApiError(500, 'image_failed', (error as Error).message);
      if (!response.headersSent) throw known;
      response.end(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { code: known.code, message: known.message } })}\n\n`);
    }
    return model.short;
  }
}
