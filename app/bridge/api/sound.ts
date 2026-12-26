import { ApiError } from './errors.ts';

type Item = Record<string, unknown>;

/**
 * The engine refuses 'input_audio' in the Responses API, but reads any media sent as 'input_image' by its content.
 * This gives the same answers as sound in chat completions. Returns null when there is no sound.
 */
export function withSound(items: Item[], hears: boolean): Item[] | null {
  let found = false;
  const changed = items.map((item) => (!Array.isArray(item?.content) ? item : { ...item, content: item.content.map((part: Item | null) => {
    if (part?.type !== 'input_audio') return part;
    found = true;
    if (!hears) throw new ApiError(400, 'audio_not_supported', 'The loaded model cannot hear. Load one that takes sound.', 'input');
    const { data, format } = (part.input_audio ?? part) as { data?: unknown; format?: unknown };
    if (typeof data !== 'string' || !data || !['wav', 'mp3'].includes(String(format))) throw new ApiError(400, 'invalid_audio', "Sound needs base64 'data', and 'format' wav or mp3.", 'input');
    return { type: 'input_image', image_url: `data:audio/${format};base64,${data}` };
  }) }));
  return found ? changed : null;
}
