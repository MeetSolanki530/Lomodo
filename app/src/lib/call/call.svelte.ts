import type { Backend, LiveEvent, LiveLine, Message, Model, WindowsVoice } from '../backend/types.ts';
import { readWav, wavBytes } from '../wav.ts';
import { isForeign, languageName, spokenBy, voiceFor } from './languages.ts';
import { type CallSound, type OpenSound, fromText, openSound, toText } from './sound.ts';
import { BLOCK, type Hearing, LONGEST_QUESTION, RATE, SpeechFinder, loudness } from './speech.ts';

/** One side of the talk, in the order it was said. */
export interface Turn {
  id: string;
  who: 'you' | 'model';
  text: string;
  /** Seconds of sound. */
  seconds: number;
  /** Of a question: how loud each moment was, from 0 to 1. */
  loud?: number[];
  /** Of an answer: how many letters were spoken so far. */
  heard?: number;
  /** From the last word of the question to the first sound of the answer, in ms. */
  wait?: number;
  end?: 'interrupted' | 'limit' | 'nothing';
}
/** What the person should know. The texts are in strings.ts. */
export type CallNote =
  | 'blocked' | 'missing' | 'taken' | 'unplugged' | 'silent'
  | 'refused' | 'lost' | 'slow' | 'full' | 'idle' | 'busy' | 'language' | 'voiceless' | 'unread';

/** About 40 seconds of speech. Without a limit, an answer in a language the model does not speak never ends. */
const LONGEST_ANSWER = 750;
/** Tokens for one second of a question. LFM3 Omni takes 12.5. */
const PER_SECOND = 15;
const SECOND = 1000;
/** Letters that a voice speaks in a second, until the length of the answer is known. */
const LETTERS = 15;
const instructions = 'Respond with interleaved text and audio.';
/** For a model without a voice. What it writes is read aloud. */
const written = 'You are on a phone call. Your answer is read aloud, so answer in a few short spoken sentences, without lists, formatting or emoji.';
/** The first sentence, once the next one begins. A very short piece may be "Dr." or "e.g." */
const SENTENCE = /^\s*(.{8,}?[.!?…।。！？]+["”')]*)(?:\s+|(?<=[。！？]))/su;

/** A spoken conversation with the model in use. */
export class Call {
  state = $state<'connecting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'ended'>('connecting');
  turns = $state<Turn[]>([]);
  seconds = $state(0);
  muted = $state(false);
  /** Whether speaking interrupts the answer. */
  voiceStops = $state(true);
  note = $state<CallNote | ''>('');

  #line: LiveLine | null = null;
  #sound: CallSound | null = null;
  #finder: SpeechFinder;
  /** Perhaps an interruption. The answer goes on softly until it is certain. */
  #maybe: Float32Array[] | null = null;
  /** What was said in each question, for a chat that is saved. */
  #said = new Map<string, Float32Array[]>();
  #question: Float32Array[] = [];
  /** The engine is writing an answer. */
  #writing = false;
  /** The rest of an interrupted answer is still on its way. */
  #skip = false;
  #asked = 0;
  #used = 0;
  #loudest = 0;
  #clock: ReturnType<typeof setInterval> | undefined;
  #waiting: ReturnType<typeof setTimeout> | undefined;
  #lastWord = Date.now();
  #speaks: string[] | null;
  /** For a model without a voice of its own. */
  #voices: WindowsVoice[] = [];
  /** Text that waits for the end of its sentence. */
  #unread = '';
  #reading: Promise<void> = Promise.resolve();
  /** Sentences on their way to the speaker. */
  #sentences = 0;

  constructor(readonly backend: Pick<Backend, 'openLine' | 'windowsVoices' | 'readAloud'>, readonly model: Model, readonly context: number, readonly open: OpenSound = openSound, hearing: Hearing = 'normal') {
    this.#finder = new SpeechFinder(hearing);
    this.#speaks = spokenBy(model);
  }

  async start() {
    if (!this.model.audioOut) {
      this.#voices = await this.backend.windowsVoices().catch(() => []);
      if (!this.#voices.length) return this.hangUp('voiceless');
      this.#speaks = [...new Set(this.#voices.map((v) => languageName(v.language)))];
      if (this.state === 'ended') return;
    }
    try {
      const sound = await this.open({ heard: (block) => this.#heard(block), quiet: () => this.#quiet(), lost: () => this.hangUp('unplugged') });
      // Hung up while Windows was asking for the microphone.
      if (this.state === 'ended') return sound.close();
      this.#sound = sound;
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      return this.hangUp(name === 'NotAllowedError' ? 'blocked' : name === 'NotFoundError' ? 'missing' : 'taken');
    }
    // The first sentence need not wait for the voice to start.
    if (this.#voices[0]) this.backend.readAloud(' ', this.#voices[0].name).catch(() => {});
    this.#line = this.backend.openLine((event) => this.#event(event), () => this.hangUp(this.state === 'connecting' ? 'refused' : 'lost'));
    this.#expect(15, () => this.hangUp('refused'));
  }

  set hearing(level: Hearing) { this.#finder.hearing = level; }

  /** Ends the call. What was said stays to read. */
  hangUp(why: CallNote | '' = '') {
    if (this.state === 'ended') return;
    if (this.#writing) this.#interrupted();
    this.state = 'ended';
    this.note = why;
    // A question that was not finished.
    if (this.turns.at(-1)?.who === 'you') this.turns.pop();
    clearInterval(this.#clock);
    clearTimeout(this.#waiting);
    this.#sound?.close();
    const line = this.#line;
    this.#line = null;
    line?.close();
  }

  mute(muted = !this.muted) {
    this.muted = muted;
    if (!muted || !this.#finder.speaking) return;
    // What was said until now counts.
    const enough = this.#finder.stop();
    if (this.#maybe) this.#falseAlarm();
    else this.#finished(enough);
  }

  /** Stops the answer at once. */
  interrupt() {
    if (this.state !== 'speaking' && this.state !== 'thinking') return;
    this.#interrupted();
    this.state = 'listening';
  }

  /** For the picture of the sound. */
  spectrum(who: 'you' | 'model') {
    return this.#sound?.spectrum(who) ?? null;
  }

  /** The talk as messages of a chat, with the recorded questions. */
  messages(): Message[] {
    const messages: Message[] = [];
    for (const turn of this.turns) {
      const last = messages.at(-1);
      if (turn.who === 'model') {
        if (turn.text.trim()) messages.push({ id: turn.id, role: 'assistant', text: turn.text.trim(), ...(turn.end === 'interrupted' ? { end: 'stopped' } : {}) });
        continue;
      }
      const audio = [toWavAddress(this.#said.get(turn.id) ?? [])];
      // Two questions in a row, because the answer to the first was interrupted before its first word.
      if (last?.role === 'user') last.audio!.push(...audio);
      else messages.push({ id: turn.id, role: 'user', text: '', audio });
    }
    if (messages.at(-1)?.role === 'user') messages.pop();
    return messages;
  }

  #send(event: Record<string, unknown>) {
    this.#line?.send(event);
  }

  /** Does something about an engine that says nothing for so long. */
  #expect(seconds: number, late: () => void) {
    clearTimeout(this.#waiting);
    this.#waiting = setTimeout(late, seconds * SECOND);
  }

  #tick() {
    this.seconds++;
    if (this.seconds === 8 && !this.muted && this.#loudest < 0.0005) this.note = 'silent';
    // Before the engine frees the memory of the model, which it does after five minutes at the earliest.
    if (Date.now() - this.#lastWord > 240 * SECOND && this.state === 'listening') this.hangUp('idle');
  }

  #heard(block: Float32Array) {
    if (this.state === 'ended' || this.state === 'connecting') return;
    const level = loudness(block);
    this.#loudest = Math.max(this.#loudest, level);
    if (this.note === 'silent' && level > 0.0005) this.note = '';
    const playing = this.#sound?.level() ?? 0;
    const answering = this.state === 'thinking' || this.state === 'speaking';
    if (this.state === 'speaking') this.#follow();
    if (this.muted || (answering && !this.voiceStops)) return;
    const heard = this.#finder.hear(block, this.state === 'speaking' ? Math.max(playing, 0.001) : 0);
    if (heard.type === 'nothing') return;
    if (heard.type !== 'speech') return this.#maybe ? this.#falseAlarm() : this.#finished(heard.type === 'end', heard.pause);
    let parts = heard.sound;
    let begins = heard.begins;
    if (this.#maybe || (begins && answering)) {
      if (begins) this.#sound?.soften(true);
      this.#maybe = [...(this.#maybe ?? []), ...parts];
      // The answer may also have ended in the meantime.
      if (answering && !this.#finder.sure) return;
      parts = this.#maybe;
      this.#maybe = null;
      begins = true;
    }
    if (begins) {
      this.#question = [];
      if (answering) this.#interrupted();
      this.#sound?.soften(false);
      this.state = 'hearing';
      this.note = '';
      this.turns.push({ id: crypto.randomUUID(), who: 'you', text: '', seconds: 0, loud: [] });
    }
    const turn = this.turns.at(-1)!;
    for (const part of parts) { turn.seconds += part.length / RATE; turn.loud!.push(Math.min(1, loudness(part) * 5)); }
    this.#question.push(...parts);
    for (const audio of parts) this.#send({ type: 'input_audio_buffer.append', audio: toText(audio) });
    this.#lastWord = Date.now();
  }

  /** It was a noise, or the answer itself in the microphone. The answer was never stopped. */
  #falseAlarm() {
    this.#maybe = null;
    this.#sound?.soften(false);
  }

  /** The person stopped speaking. */
  #finished(enough: boolean, pause = 0) {
    if (!enough) {
      this.#send({ type: 'input_audio_buffer.clear' });
      this.turns.pop();
      this.state = 'listening';
      return;
    }
    const question = this.turns.at(-1)!;
    const { id, seconds } = question;
    // The pause at the end was waited for, not spoken.
    if (pause) question.loud = question.loud!.slice(0, -Math.round((pause * RATE) / BLOCK));
    question.seconds = Math.max(0, seconds - pause);
    this.#said.set(id, this.#question);
    this.turns.push({ id: crypto.randomUUID(), who: 'model', text: '', seconds: 0, heard: 0 });
    this.#used += Math.ceil(seconds * PER_SECOND) + 30;
    this.#asked = performance.now() - pause * SECOND;
    this.#writing = true;
    this.state = 'thinking';
    this.#send({ type: 'input_audio_buffer.commit' });
    this.#send({ type: 'response.create' });
    this.#expect(30, () => this.#late());
  }

  #late() {
    this.interrupt();
    this.note = 'slow';
  }

  #interrupted() {
    const turn = this.turns.at(-1);
    if (turn?.who === 'model') turn.end = 'interrupted';
    this.#sound?.silence();
    this.#unread = '';
    this.#sentences = 0;
    if (!this.#writing) return;
    this.#writing = false;
    this.#skip = true;
    this.#send({ type: 'response.cancel' });
    // An engine that does not even take back an answer is stuck.
    this.#expect(5, () => this.hangUp('lost'));
  }

  /** The text is written faster than it is spoken, so this finds the word that is spoken now. */
  #follow() {
    const turn = this.turns.at(-1)!;
    const spoken = Math.max(0, turn.seconds - (this.#sound?.left() ?? 0));
    const letters = this.#writing || this.#sentences ? spoken * LETTERS : (turn.text.length * spoken) / turn.seconds;
    turn.heard = Math.min(turn.text.length, Math.max(turn.heard ?? 0, letters));
  }

  /** The last sound was played. */
  #quiet() {
    if (this.state === 'speaking' && !this.#writing && !this.#sentences) this.#next();
  }

  #next() {
    this.#lastWord = Date.now();
    const turn = this.turns.at(-1);
    if (turn?.who === 'model') turn.heard = turn.text.length;
    // The engine crashes when a conversation no longer fits, so the call ends before that.
    if (this.#used + LONGEST_ANSWER + LONGEST_QUESTION * PER_SECOND + 100 > this.context) return this.hangUp('full');
    this.state = 'listening';
  }

  #event(event: LiveEvent) {
    if (this.state === 'ended') return;
    if (event.type === 'open') {
      return this.#send({
        type: 'session.update',
        session: { type: 'realtime', output_modalities: this.model.audioOut ? ['text', 'audio'] : ['text'], instructions: this.model.audioOut ? instructions : written, max_output_tokens: LONGEST_ANSWER, audio: { input: { format: { type: 'audio/pcm', rate: RATE }, turn_detection: null } } },
      });
    }
    if (event.type === 'session.updated' && this.state === 'connecting') {
      clearTimeout(this.#waiting);
      this.#lastWord = Date.now();
      this.#clock = setInterval(() => this.#tick(), SECOND);
      return this.#next();
    }
    if (event.type === 'error') return this.hangUp(this.state === 'connecting' ? 'refused' : 'lost');
    if (event.type === 'response.done') {
      this.#used += event.response?.usage?.output_tokens ?? LONGEST_ANSWER;
      if (this.#skip) { this.#skip = false; clearTimeout(this.#waiting); return; }
      return this.#answered(event.response?.usage?.output_tokens ?? 0);
    }
    if (this.#skip || !this.#writing) return;
    this.#expect(30, () => this.#late());
    const turn = this.turns.at(-1)!;
    if (event.type === 'response.output_text.delta') {
      turn.text += event.delta ?? '';
      if (!this.model.audioOut) this.#read(turn, event.delta ?? '');
    }
    if (event.type !== 'response.output_audio.delta') return;
    this.#play(turn, fromText(event.delta ?? ''), RATE);
  }

  #play(turn: Turn, samples: Float32Array, rate: number) {
    if (!samples.length) return;
    turn.wait ??= performance.now() - this.#asked;
    turn.seconds += samples.length / rate;
    this.state = 'speaking';
    this.#sound?.play(samples, rate);
  }

  /** Hands over each sentence as soon as it is complete. */
  #read(turn: Turn, more: string, last = false) {
    this.#unread += more;
    for (let found; (found = SENTENCE.exec(this.#unread));) {
      this.#unread = this.#unread.slice(found[0].length);
      this.#say(turn, found[1]!);
    }
    if (last && this.#unread.trim()) this.#say(turn, this.#unread.trim());
    if (last) this.#unread = '';
  }

  #say(turn: Turn, text: string) {
    this.#sentences++;
    const voice = voiceFor(text, this.#voices) ?? this.#voices[0]!;
    const sound = this.backend.readAloud(text, voice.name).then((file) => readWav(file), () => null);
    // Made ahead, but played in order.
    this.#reading = this.#reading.then(async () => {
      const wav = await sound;
      if (turn.end === 'interrupted' || this.state === 'ended') return;
      this.#sentences--;
      if (wav) this.#play(turn, wav.samples, wav.rate);
      else this.note = 'unread';
      if (!this.#sound?.playing() && !this.#writing && !this.#sentences) this.#next();
    });
  }

  #answered(tokens: number) {
    clearTimeout(this.#waiting);
    this.#writing = false;
    const turn = this.turns.at(-1)!;
    if (!this.model.audioOut) this.#read(turn, '', true);
    if (!turn.text.trim() && !turn.seconds) turn.end = 'nothing';
    else if (tokens >= LONGEST_ANSWER) turn.end = 'limit';
    if (this.#speaks && isForeign(turn.text, this.#speaks)) this.note = 'language';
    if (!this.#sound?.playing() && !this.#sentences) this.#next();
  }
}

function toWavAddress(parts: Float32Array[]): string {
  const all = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  const bytes = new Uint8Array(wavBytes(all, RATE));
  return `data:audio/wav;base64,${btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))}`;
}
