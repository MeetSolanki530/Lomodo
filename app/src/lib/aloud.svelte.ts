import { spokenParts } from './audio.ts';
import type { App } from './app.svelte.ts';
import { strings } from './strings.ts';
import { languageName, voiceFor } from './call/languages.ts';
import { type Speaker, isReadable, kindOfVoice, speakersOf } from './voices.ts';
import { readWav, wavBytes } from './wav.ts';

/** Plays pieces of sound one after the other, from the first one on. */
interface Player { add(samples: Float32Array, rate: number): void; /** Resolves when everything was heard. */ ended(): Promise<void>; close(): void }
export function speaker(): Player {
  const context = new AudioContext();
  let until = 0;
  let last: AudioBufferSourceNode | null = null;
  return {
    add(samples, rate) {
      if (!samples.length) return;
      const buffer = context.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      until = Math.max(until, context.currentTime + 0.05);
      source.start(until);
      until += buffer.duration;
      last = source;
    },
    ended: () => new Promise((resolve) => { if (!last || context.currentTime >= until || context.state === 'closed') return resolve(); last.onended = () => resolve(); }),
    close() { void context.close().catch(() => {}); },
  };
}

const LONG = 'aloud';
/** The page Text to speech: it goes on while other pages are open, and knows its voice and speed the next time. */
export class Aloud {
  text = $state('');
  state = $state<'idle' | 'starting' | 'reading' | 'playing' | 'done'>('idle');
  /** Seconds of sound that are there. */
  seconds = $state(0);
  /** The whole sound, once it is made. */
  sound = $state.raw<{ url: string; samples: Float32Array; rate: number; voice: string; text: string } | null>(null);
  problem = $state('');
  /** The id of a model, or 'windows'. */
  from = $state('');
  /** The id of a speaker, or the name of a voice of Windows. */
  voice = $state('');
  speed = $state(1);
  #control: AbortController | null = null;

  constructor(readonly app: App, readonly play: () => Player = speaker) {
    try { const kept = JSON.parse(localStorage.getItem(LONG) ?? '{}'); this.from = String(kept.from ?? ''); this.voice = String(kept.voice ?? ''); this.speed = Number(kept.speed) || 1; } catch { /* The usual ones. */ }
  }

  models = $derived.by(() => this.app.models.filter((m) => m.reads));
  /** The model that is chosen and still there. Null is Windows, which is also there without any model. */
  model = $derived(this.from === 'windows' ? null : this.models.find((m) => m.id === this.from) ?? this.models.find((m) => m.voice === 'kokoro') ?? this.models[0] ?? null);
  byWindows = $derived(this.model === null);
  speakers = $derived.by((): Speaker[] => (this.model ? speakersOf(this.model.voice ?? '') : (this.app.windowsVoices ?? []).map((v) => ({ id: v.name, name: `${v.name}, ${languageName(v.language)}` }))));
  chosen = $derived(this.speakers.find((s) => s.id === this.voice)?.id ?? this.speakers[0]?.id ?? '');
  /** Codes of what the model can read. */
  languages = $derived(this.model ? (this.model.languages?.length ? this.model.languages : kindOfVoice(this.model.voice ?? '').languages) : []);
  hasSpeed = $derived(this.model !== null && kindOfVoice(this.model.voice ?? '').speed);
  busy = $derived(this.state === 'starting' || this.state === 'reading' || this.state === 'playing');
  /** Known before it begins. */
  wrong = $derived.by(() => {
    if (!this.text.trim()) return '';
    if (!/[\p{L}\p{N}]/u.test(this.text)) return strings.speech.noWords;
    if (this.model) return isReadable(this.text, this.languages) ? '' : strings.speech.only(this.model.name, this.languages.map(languageName));
    const voices = this.app.windowsVoices ?? [];
    return voices.length && !voiceFor(this.text, voices) ? strings.speech.winOnly : '';
  });
  /** The sound that is there belongs to an earlier text. */
  older = $derived(this.sound !== null && this.sound.text !== this.text);

  choose(change: { from?: string; voice?: string; speed?: number }) {
    if (change.from !== undefined) this.from = change.from;
    if (change.voice !== undefined) this.voice = change.voice;
    if (change.speed !== undefined) this.speed = change.speed;
    localStorage.setItem(LONG, JSON.stringify({ from: this.from, voice: this.voice, speed: this.speed }));
  }

  async start() {
    const { text, chosen } = this;
    if (!text.trim() || !chosen || this.busy || this.wrong) return;
    this.app.silence();
    this.app.call?.hangUp('busy');
    this.forget();
    const control = new AbortController();
    this.#control = control;
    this.state = 'starting';
    this.problem = '';
    this.seconds = 0;
    const player = this.play();
    const parts: Float32Array[] = [];
    let rate = 24_000;
    control.signal.addEventListener('abort', () => player.close(), { once: true });
    try {
      for await (const piece of this.byWindows ? this.#byWindows(text, chosen) : this.app.backend.readText({ model: this.model!.id, input: text, voice: chosen, speed: this.hasSpeed ? this.speed : 1 }, control.signal)) {
        if (control.signal.aborted) break;
        this.state = 'reading';
        rate = piece.rate;
        parts.push(piece.samples);
        this.seconds += piece.samples.length / piece.rate;
        player.add(piece.samples, piece.rate);
      }
      // Voices of Windows skip letters that they do not know, without a word about it.
      const heard = parts.some((part) => part.some((one) => Math.abs(one) > 0.002));
      if (heard) this.#keep(parts, rate, chosen, text); else if (!control.signal.aborted) throw new Error(strings.speech.silent);
      if (!control.signal.aborted) { this.state = 'playing'; await player.ended(); }
    } catch (error) {
      if (!control.signal.aborted) this.problem = error instanceof Error ? error.message : String(error);
      if (this.seconds && !this.sound && parts.some((part) => part.some((one) => Math.abs(one) > 0.002))) this.#keep(parts, rate, chosen, text);
    } finally {
      player.close();
      if (this.#control === control) { this.#control = null; this.state = this.sound ? 'done' : 'idle'; }
    }
  }
  async *#byWindows(text: string, voice: string) {
    const all = this.app.windowsVoices ?? [];
    const usual = all.filter((v) => v.name === voice);
    // A sentence in other letters is read by the voice that knows them.
    for (const part of spokenParts(text)) { const file = readWav(await this.app.backend.readAloud(part, voiceFor(part, [...usual, ...all])?.name ?? voice)); if (file) yield file; }
  }
  /** Also of a text that was stopped: what is there can be heard again and saved. */
  #keep(parts: Float32Array[], rate: number, voice: string, text: string) {
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) { samples.set(part, at); at += part.length; }
    this.sound = { samples, rate, voice, text, url: URL.createObjectURL(new Blob([wavBytes(samples, rate)], { type: 'audio/wav' })) };
  }
  stop() { this.#control?.abort(); }
  forget() { if (this.sound) URL.revokeObjectURL(this.sound.url); this.sound = null; }

  async save(format: 'mp3' | 'wav') {
    const { sound } = this;
    if (!sound) return;
    await this.app.attempt(async () => {
      const wav = new Blob([wavBytes(sound.samples, sound.rate)], { type: 'audio/wav' });
      const data = format === 'wav' ? wav : await this.app.backend.pack(wav);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(data);
      link.download = `${sound.text.trim().split(/\s+/).slice(0, 5).join(' ').replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'speech'}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    });
  }
}
