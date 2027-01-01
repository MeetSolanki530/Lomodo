import { LONGEST } from '../../src/lib/transcript.ts';

/** What other apps get when a request fails: a status, a code for the program and a reason for the reader. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly param: string | null = null) { super(message); }
}

/** From platform.claude.com/docs/en/api/errors. Any other 4xx is an invalid_request_error, and any other 5xx an api_error. */
export const ANTHROPIC_ERRORS: Record<number, string> = { 401: 'authentication_error', 403: 'permission_error', 404: 'not_found_error', 413: 'request_too_large' };

export const refusal = async (answer: Response, path: string) => refused(answer.status, await answer.text().catch(() => ''), path);

/** Puts an error of the engine in the form that OpenAI clients read, with a code and what to do. */
export function refused(status: number, body: string, path: string): ApiError {
  let error: { message?: unknown; type?: unknown; n_prompt_tokens?: unknown; n_ctx?: unknown } = {};
  try { error = JSON.parse(body).error ?? {}; } catch { /* Not JSON. */ }
  const said = String(error.message ?? '');
  if (error.type === 'exceed_context_size_error') {
    return new ApiError(400, 'context_length_exceeded', `The request has ${error.n_prompt_tokens} tokens, and the model reads at most ${error.n_ctx} now. Shorten it, or choose a longer context length in the settings of Lomodo.`,
      path === '/v1/responses' ? 'input' : path.includes('audio') ? 'file' : 'messages');
  }
  const [, long, most] = /input \((\d+) tokens\) is too large to process.*?batch size: (\d+)/s.exec(said) ?? [];
  if (long && path === '/v1/systemone') return new ApiError(400, 'context_length_exceeded', `The text and its questions have ${long} tokens, and this model reads at most ${most} now. Shorten them, or choose a longer context length in the settings of Lomodo.`, 'state');
  if (/image input for decisions/i.test(said)) return new ApiError(400, 'files_not_supported', 'This model cannot read files, or was downloaded without its second file for images.', 'files');
  if (/audio may be too long/i.test(said)) {
    return new ApiError(400, 'audio_too_long', `This model takes at most ${LONGEST} seconds in this format. Send a 16-bit WAV file, which Lomodo splits by itself, or send shorter parts.`, 'file');
  }
  const [, kind] = /(image|audio|video) input is not supported/i.exec(said) ?? [];
  if (kind) return new ApiError(400, 'not_supported', `This model takes no ${kind} input. Choose one that does, and download it with its second file (mmproj).`, 'model');
  if (/failed to load image or audio/i.test(said)) {
    return path.includes('audio') ? new ApiError(400, 'invalid_audio', 'This file could not be read as sound. Use WAV, MP3 or FLAC.', 'file')
      : new ApiError(400, 'invalid_media', 'An image or sound in the request could not be read.', path === '/v1/responses' ? 'input' : 'messages');
  }
  if (/out of memory|failed to allocate|unable to allocate/i.test(said)) return new ApiError(503, 'out_of_memory', 'There was not enough memory for this request. Choose a smaller model or a shorter context length.');
  if (/json schema error/i.test(said)) return new ApiError(400, 'invalid_json_schema', said, path === '/v1/responses' ? 'text.format.schema' : 'response_format');
  if (status === 404) return new ApiError(404, 'not_found', `There is nothing at ${path}.`);
  if (status === 501) return new ApiError(400, 'not_supported', said || 'The loaded model cannot do this.', 'model');
  return new ApiError(status, status < 500 ? 'invalid_request' : 'engine_error', said || `The engine answered with status ${status}.`);
}
