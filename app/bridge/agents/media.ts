type Item = Record<string, unknown>;
const REF = /^media:(\d+)$/;

/**
 * Pictures and sounds are kept once for each run. In the steps only 'media:0' stands in their place,
 * because every question to the model repeats the whole conversation.
 */
export function stow(content: unknown, media: string[]): unknown {
  if (!Array.isArray(content)) return content;
  const keep = (value: unknown): unknown => {
    if (typeof value !== 'string' || value.length < 200) return value;
    const known = media.indexOf(value);
    return `media:${known >= 0 ? known : media.push(value) - 1}`;
  };
  return content.map((part: Item) => {
    if (part?.type === 'image_url') { const image = part.image_url as Item; return { ...part, image_url: { ...image, url: keep(image?.url) } }; }
    if (part?.type !== 'input_audio') return part;
    const sound = { ...part, ...(part.input_audio ? { input_audio: { ...(part.input_audio as Item), data: keep((part.input_audio as Item).data) } } : {}) } as Item;
    return part.audio_url === undefined ? sound : { ...sound, audio_url: keep(part.audio_url) };
  });
}

/** Puts them back for the model. */
export function unstow(messages: Item[], media: string[]): Item[] {
  const swap = (value: unknown): unknown => {
    if (typeof value === 'string') { const at = REF.exec(value)?.[1]; return at === undefined ? value : media[Number(at)] ?? value; }
    if (Array.isArray(value)) return value.map(swap);
    return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swap(v)])) : value;
  };
  return messages.map((m) => (Array.isArray(m.content) ? { ...m, content: swap(m.content) } : m));
}

/** A data address as a part of a message. */
export function partOf(address: string): Item {
  const [, type = '', data = ''] = /^data:([\w./+-]+)(?:;[\w=."+-]+)*;base64,(.*)$/s.exec(address) ?? [];
  if (type.startsWith('image/')) return { type: 'image_url', image_url: { url: address } };
  if (type === 'audio/wav' || type === 'audio/x-wav') return { type: 'input_audio', input_audio: { data, format: 'wav' } };
  if (type.startsWith('audio/')) return { type: 'input_audio', audio_url: address };
  throw new Error('Only pictures and sound can be added.');
}
/** The references in a message, for the page. */
export const refsIn = (content: unknown): string[] => (Array.isArray(content) ? (JSON.stringify(content).match(/"media:\d+"/g) ?? []).map((r) => r.slice(1, -1)) : []);
export const needs = (messages: Item[]) => {
  const kinds = new Set(messages.flatMap((m) => (Array.isArray(m.content) ? m.content.map((p: Item) => p?.type) : [])));
  return { sees: kinds.has('image_url'), hears: kinds.has('input_audio') };
};
