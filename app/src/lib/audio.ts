import { toSpokenHtml } from './markdown.ts';

const RATE = 16_000;

/** Packs samples as a 16-bit mono WAV file. */
export function toWav(samples: Float32Array, rate = RATE): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true));
  return new Blob([view], { type: 'audio/wav' });
}

/** Turns any sound the browser can play into the form speech models expect: 16 kHz, one channel. */
export async function speechWav(sound: Blob): Promise<Blob> {
  const decoder = new OfflineAudioContext(1, 1, RATE);
  const decoded = await decoder.decodeAudioData(await sound.arrayBuffer());
  const mixer = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
  const source = mixer.createBufferSource();
  source.buffer = decoded;
  source.connect(mixer.destination);
  source.start();
  return toWav((await mixer.startRendering()).getChannelData(0));
}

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
