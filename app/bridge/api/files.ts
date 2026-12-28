import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { ApiError } from './errors.ts';
import { json, readAll } from './http.ts';

interface Kept { id: string; object: 'file'; bytes: number; created_at: number; expires_at?: number; filename: string; purpose: string; status: 'processed' }
/** Of one uploaded file, as in OpenAI's API. */
const LARGEST = 100 * 1024 ** 2;
const DAYS_30 = 30 * 86_400;
const PURPOSES = ['user_data', 'assistants', 'vision'];
const now = () => Math.floor(Date.now() / 1000);

/** Uploaded files (/v1/files), so that a recording can be used in several requests. Each is kept with a note that says what it is. */
export class Files {
  readonly folder: string;
  constructor(folder: string) { this.folder = folder; }

  #all(): Kept[] {
    if (!existsSync(this.folder)) return [];
    const kept = readdirSync(this.folder).filter((n) => n.endsWith('.json')).flatMap((n): Kept[] => {
      try { return [JSON.parse(readFileSync(join(this.folder, n), 'utf8'))]; } catch { this.#delete(n.slice(0, -5)); return []; } // Damaged, for example when the power went out.
    });
    const isOld = (f: Kept) => f.expires_at !== undefined && f.expires_at <= now();
    kept.filter(isOld).forEach((f) => this.#delete(f.id));
    return kept.filter((f) => !isOld(f)).sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  }

  #delete(id: string) { for (const name of [`${id}.json`, id]) rmSync(join(this.folder, name), { force: true }); }
  #find = (id: string) => this.#all().find((f) => f.id === id);

  read(id: string): { data: Buffer; name: string } | null {
    const found = this.#find(id);
    return found ? { data: readFileSync(join(this.folder, id)), name: found.filename } : null;
  }

  async handle(request: IncomingMessage, response: ServerResponse, url: URL) {
    const [, id, content] = /^\/v1\/files(?:\/([\w-]+)(\/content)?)?\/?$/.exec(url.pathname) ?? [];
    if (!id && request.method === 'POST') return json(response, 200, await this.#add(request));
    if (!id && request.method === 'GET') return json(response, 200, this.#list(url.searchParams));
    if (!id || !['GET', 'DELETE'].includes(request.method ?? '')) throw new ApiError(405, 'method_not_allowed', 'Use POST or GET for /v1/files, and GET or DELETE for one file.');
    const found = this.#find(id);
    if (!found) throw new ApiError(404, 'file_not_found', `There is no file '${id}'.`, 'id');
    if (request.method === 'DELETE') {
      this.#delete(id);
      return json(response, 200, { id, object: 'file', deleted: true });
    }
    if (!content) return json(response, 200, found);
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': found.bytes, 'X-Content-Type-Options': 'nosniff' }).end(readFileSync(join(this.folder, id)));
  }

  async #add(request: IncomingMessage): Promise<Kept> {
    const form = await new Response(await readAll(request, LARGEST + 1024 ** 2), { headers: { 'Content-Type': request.headers['content-type'] ?? '' } }).formData()
      .catch((error) => { if (error instanceof ApiError) throw error; throw new ApiError(400, 'invalid_form', "Send a form with 'file' and 'purpose'."); });
    const file = form.get('file');
    const purpose = String(form.get('purpose') ?? '');
    if (!(file instanceof File)) throw new ApiError(400, 'invalid_form', "The file is missing. Send it as 'file'.", 'file');
    if (!PURPOSES.includes(purpose)) throw new ApiError(400, 'invalid_purpose', "'purpose' must be user_data.", 'purpose');
    if (!file.size) throw new ApiError(400, 'invalid_file', 'The file is empty.', 'file');
    if (file.size > LARGEST) throw new ApiError(413, 'too_large', 'A file can have 100 MB.', 'file');
    // As in OpenAI's API, a file stays until it is deleted, unless the request gives it an end.
    const [anchor, after] = [form.get('expires_after[anchor]'), form.get('expires_after[seconds]')];
    const seconds = Number(after);
    if ((anchor !== null || after !== null) && !(anchor === 'created_at' && Number.isInteger(seconds) && seconds >= 3600 && seconds <= DAYS_30)) {
      throw new ApiError(400, 'invalid_expiry', "'expires_after' needs the anchor 'created_at', and from 3600 to 2592000 seconds.", 'expires_after');
    }
    const id = `file-${randomBytes(12).toString('hex')}`;
    const kept: Kept = { id, object: 'file', bytes: file.size, created_at: now(), ...(after === null ? {} : { expires_at: now() + seconds }), filename: file.name.slice(0, 200), purpose, status: 'processed' };
    mkdirSync(this.folder, { recursive: true });
    // The note is written last, so a file that was not finished is never found.
    writeFileSync(join(this.folder, id), Buffer.from(await file.arrayBuffer()));
    writeFileSync(join(this.folder, `${id}.json`), JSON.stringify(kept));
    return kept;
  }

  #list(asked: URLSearchParams) {
    const purpose = asked.get('purpose');
    let all = this.#all().filter((f) => !purpose || f.purpose === purpose);
    if (asked.get('order') === 'asc') all.reverse();
    const after = all.findIndex((f) => f.id === asked.get('after'));
    if (after >= 0) all = all.slice(after + 1);
    const data = all.slice(0, Math.max(1, Number(asked.get('limit')) || 10_000));
    return { object: 'list', data, has_more: data.length < all.length, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null };
  }
}
