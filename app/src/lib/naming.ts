import type { Message, StreamChat } from './backend/types.ts';

/** Asked at the end of the same conversation, so the model has read nearly all of it already and the next question stays as quick. */
export const REQUEST = 'Stop here and give this chat a short title of 2 to 5 words that says what I want or ask about, in the language I wrote in. Do not answer me. Write only the title. If I only said hello so far, write: Greeting';
const LONGEST = 48;
const PATIENCE = 20_000;
/** What models write when there is no topic yet, such as after "hello". The first words of the person say more. */
const EMPTY = /^(?:(?:a|the|new|short|general|casual|simple|friendly|initial)\s+)*(?:conversation|chat|topic|title|name|untitled|greetings?|hello|introduction|no topic)(?:\s+(?:topic|title|name|start|starter|exchange|message|conversation|chat|assistance|and|greetings?|introduction))*$/i;

/** The name in what a model wrote, or nothing when that is no name. */
export function cleanName(text: string): string {
  const line = text.split('\n').map((l) => l.replace(/[*#`_"“”„«»]/g, '').trim()).find(Boolean) ?? '';
  const name = line.replace(/^(?:conversation |chat )?(?:title|name|topic)\s*[:：-]\s*/i, '').replace(/^(?:the |this )?(?:conversation|chat|topic|title)(?: of (?:the|this) (?:conversation|chat))? (?:is about|is|was)[:：]?\s+/i, '').replace(/^\p{Ll}/u, (l) => l.toUpperCase()).replace(/^['‘’]+|['‘’.。!,;:]+$/g, '').replace(/\s+/g, ' ').trim();
  return name.length > LONGEST || EMPTY.test(name) ? '' : name;
}

/** A short name for a conversation. Empty when the model gave none, was too slow or was needed for something else. */
export async function nameOf(streamChat: StreamChat, modelId: string, messages: Message[], signal: AbortSignal): Promise<string> {
  const control = new AbortController();
  const late = setTimeout(() => control.abort(), PATIENCE);
  let text = '';
  try {
    for await (const delta of streamChat({ modelId, messages: [...messages, { id: '', role: 'user', text: REQUEST }], effort: 'off' }, AbortSignal.any([signal, control.signal]))) {
      // The chat did not fit any more, so this would name only its end.
      if (delta.type === 'shortened') return '';
      if (delta.type === 'text') text += delta.text;
      // An answer instead of a name.
      if (text.length > 200) { control.abort(); return ''; }
    }
    return signal.aborted ? '' : cleanName(text);
  } catch { return ''; } finally { clearTimeout(late); }
}
