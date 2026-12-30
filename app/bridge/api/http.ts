import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiError } from './errors.ts';

type Item = Record<string, unknown>;
/** Room for 64 MB of sound as base64, which is what a request can have. */
const LIMIT = 128 * 1024 * 1024;

export function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

const read = new WeakMap<IncomingMessage, Promise<Buffer<ArrayBuffer>>>();
/** The whole body. A second call gives the same one, because the model is looked up before the request is handled. */
export function readAll(message: IncomingMessage, limit = LIMIT): Promise<Buffer<ArrayBuffer>> {
  let body = read.get(message);
  if (!body) read.set(message, (body = collect(message, limit)));
  return body;
}

/** Another body for the calls that read it later. */
export function replaceBody(message: IncomingMessage, body: Item) { read.set(message, Promise.resolve(Buffer.from(JSON.stringify(body)))); }

async function collect(message: IncomingMessage, limit: number): Promise<Buffer<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message) {
    if ((size += chunk.length) > limit) throw new ApiError(413, 'too_large', `The request is larger than ${Math.floor(limit / 1024 ** 2)} MB.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function parse(data: Buffer): Item {
  try {
    const body = JSON.parse(data.toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Same answer below. */ }
  throw new ApiError(400, 'invalid_json', 'The request body is not a JSON object.');
}

export const readJson = async (request: IncomingMessage) => parse(await readAll(request));
