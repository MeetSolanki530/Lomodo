import type { Backend, Model } from '../backend/types.ts';
import { readWav } from '../wav.ts';
import type { Phrase } from './tune.ts';

/** Short on purpose: the answer often begins within two seconds. */
const lines = ['Hmm, let me think.', 'Okay, one moment.', 'Hmm, good question.', 'Let me see.'];

/** A few words in the voice of the model itself, so that the same person seems to think and to answer. Made once and kept on this PC. */
export async function phrasesOf({ speak }: Pick<Backend, 'speak'>, { id }: Pick<Model, 'id'>, voice: string, signal: AbortSignal): Promise<Phrase[]> {
  const kept = typeof caches === 'undefined' ? null : await caches.open('call-phrases').catch(() => null);
  const found: Phrase[] = [];
  for (const [i, line] of lines.entries()) {
    if (signal.aborted) break;
    const address = `/phrases/${encodeURIComponent(id)}/${encodeURIComponent(voice || 'first')}/${i}`;
    try {
      let file = await (await kept?.match(address))?.arrayBuffer();
      if (!file) {
        const made = await speak(line);
        file = await made.arrayBuffer();
        await kept?.put(address, new Response(file.slice(0), { headers: { 'Content-Type': 'audio/wav' } }));
      }
      const read = readWav(file);
      if (read) found.push(read);
    } catch { break; }
  }
  return found;
}
