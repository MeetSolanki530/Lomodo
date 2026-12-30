import type { Backend, LiveEvent, LiveLine, Message, Model } from '../backend/types.ts';
import { wavAddress } from '../wav.ts';
import { fromText } from './sound.ts';
import { RATE } from './speech.ts';

/**
 * The live line of the engine never lets a model think. This one speaks the same few events, but asks through the chat,
 * where thinking works, and where each sentence can be spoken with any voice of the model. 'effort' is asked again for each question.
 * 'said' is what was talked about before, when a call changes to this line.
 */
export function thinkingLine(backend: Pick<Backend, 'streamChat'>, model: Pick<Model, 'id'>, effort: () => string, onEvent: (event: LiveEvent) => void, onLost: () => void, said: Message[] = []): LiveLine {
  let open = true;
  let instructions = '';
  let sound: Float32Array[] = [];
  let answer: AbortController | null = null;
  const messages: Message[] = [...said];
  const tell = (event: LiveEvent) => { if (open) onEvent(event); };
  const add = (more: Partial<Message>) => {
    const last = messages.at(-1);
    // The answer to the question before was stopped before its first word.
    if (last?.role === 'user') Object.assign(last, { text: [last.text, more.text].filter(Boolean).join('\n'), audio: [...(last.audio ?? []), ...(more.audio ?? [])] });
    else messages.push({ id: '', role: 'user', text: '', ...more });
  };
  async function respond() {
    const control = new AbortController();
    answer = control;
    let [text, tokens] = ['', 0];
    try {
      for await (const delta of backend.streamChat({ modelId: model.id, messages: messages.map((m) => ({ ...m })), effort: effort(), instructions }, control.signal)) {
        if (delta.type === 'thinking') tell({ type: 'thinking.delta', delta: delta.text });
        else if (delta.type === 'text') { text += delta.text; tell({ type: 'response.output_text.delta', delta: delta.text }); } else if (delta.type === 'stats') tokens = delta.stats.tokens;
      }
    } catch (error) {
      if (!control.signal.aborted) { tell({ type: 'error', error: { message: error instanceof Error ? error.message : String(error) } }); return onLost(); }
    }
    if (text.trim()) messages.push({ id: '', role: 'assistant', text: text.trim() });
    if (answer === control) answer = null;
    tell({ type: 'response.done', response: { status: control.signal.aborted ? 'cancelled' : 'completed', usage: { output_tokens: tokens } } });
  }
  queueMicrotask(() => tell({ type: 'open' }));
  return {
    send(event) {
      switch (event.type) {
        case 'session.update': instructions = String((event.session as { instructions?: string }).instructions ?? ''); queueMicrotask(() => tell({ type: 'session.updated' })); break;
        case 'input_audio_buffer.append': sound.push(fromText(String(event.audio))); break;
        case 'input_audio_buffer.clear': sound = []; break;
        case 'input_audio_buffer.commit': add({ audio: [wavAddress(sound, RATE)] }); sound = []; break;
        case 'conversation.item.create': add({ text: ((event.item as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n') }); break;
        case 'response.create': void respond(); break;
        case 'response.cancel': answer?.abort(); break;
      }
    },
    close() { open = false; answer?.abort(); },
  };
}
