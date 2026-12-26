import { toSpokenHtml } from './markdown.ts';
import { wavBytes } from './wav.ts';

export const RATE = 16_000;

export const toWav = (samples: Float32Array, rate = RATE) => new Blob([wavBytes(samples, rate)], { type: 'audio/wav' });

/** Turns any sound the browser can play into the form speech models expect: one channel at this rate. */
export async function samplesOf(sound: Blob): Promise<Float32Array> {
  const decoder = new OfflineAudioContext(1, 1, RATE);
  const decoded = await decoder.decodeAudioData(await sound.arrayBuffer());
  const mixer = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const source = mixer.createBufferSource();
  source.buffer = decoded;
  source.connect(mixer.destination);
  source.start();
  return (await mixer.startRendering()).getChannelData(0);
}

export const speechWav = async (sound: Blob) => toWav(await samplesOf(sound));

/** Records the microphone until stop() is called. */
export async function record(): Promise<{ stop: () => Promise<Blob> }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const pieces: Blob[] = [];
  recorder.ondataavailable = (event) => pieces.push(event.data);
  recorder.start();
  return {
    stop: () => new Promise((resolve, reject) => {
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        speechWav(new Blob(pieces, { type: recorder.mimeType })).then(resolve, reject);
      };
      recorder.stop();
    }),
  };
}

/** What to say for an answer: no code blocks, cut into short parts, because speech models stop after about 40 seconds. */
export function spokenParts(markdown: string, max = 220): string[] {
  const page = new DOMParser().parseFromString(toSpokenHtml(markdown), 'text/html');
  page.querySelectorAll('pre, table').forEach((block) => block.remove());
  page.querySelectorAll('p, li, h1, h2, h3, h4').forEach((block) => block.append('\n'));
  const parts: string[] = [];
  for (const line of (page.body.textContent ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    let part = '';
    for (const sentence of line.match(/[^.!?。！？]+[.!?。！？]*\s*|[.!?。！？]+\s*/g) ?? [line]) {
      for (const piece of sentence.length > max ? sentence.match(new RegExp(`.{1,${max}}(?:\\s|$)|.{1,${max}}`, 'g'))! : [sentence]) {
        if (part && (part + piece).length > max) { parts.push(part.trim()); part = ''; }
        part += piece;
      }
    }
    if (part.trim()) parts.push(part.trim());
  }
  return parts;
}

/** Speaks parts one after another. The next part is made while the current one plays. */
export async function playParts(parts: string[], make: (text: string) => Promise<Blob>, signal: AbortSignal) {
  let next = parts[0] ? make(parts[0]) : null;
  for (let i = 0; next && !signal.aborted; i++) {
    const sound = await next;
    const coming = parts[i + 1];
    next = coming && !signal.aborted ? make(coming) : null;
    next?.catch(() => {});
    if (signal.aborted) return;
    const url = URL.createObjectURL(sound);
    const player = new Audio(url);
    try {
      await new Promise<void>((resolve, reject) => {
        player.onended = () => resolve();
        player.onerror = () => reject(new Error('This sound could not be played.'));
        signal.addEventListener('abort', () => { player.pause(); resolve(); }, { once: true });
        player.play().catch(reject);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}
