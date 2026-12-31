import type { Backend, LiveEvent, LiveLine, Message, Model, WindowsVoice } from '../backend/types.ts';
import { readWav, wavAddress } from '../wav.ts';
import { isForeign, languageName, spokenBy, voiceFor } from './languages.ts';
import { thinkingLine } from './line.ts';
import { Pace } from './pace.ts';
import { type CallSound, type OpenSound, fromText, openSound, toText } from './sound.ts';
import { BLOCK, type Hearing, LONGEST_QUESTION, RATE, SpeechFinder, loudness } from './speech.ts';
import type { Chime, Phrase, Tune } from './tune.ts';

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
  /** Seconds after the start of the call. */
  at: number;
  /** What the model thought before it answered. */
  thought?: string;
}
/** What the person chose before or during the call. */
export interface CallChoices {
  hearing?: Hearing;
  microphone?: string;
  tune?: Tune;
  /** Signals when one joins, mutes and leaves, and music while one is muted. */
  music?: boolean;
  /** In the voice of the model, for the start of its thinking. */
  phrases?: Phrase[];
  /** How the model thinks before each answer. 'off' is the quickest. */
  effort?: string;
  /** How fast it speaks. 1 is as the voice does by itself. */
  pace?: number;
  /** Of the model itself, or of Windows for a model without one. Empty is the usual one. */
  voice?: string;
  /** All voices of the model. On its live line it only speaks with the first one, whatever is asked for. */
  voices?: string[];
}
/** What the person should know. The texts are in strings.ts. */
export type CallNote =
  | 'blocked' | 'missing' | 'taken' | 'unplugged' | 'silent'
  | 'refused' | 'occupied' | 'lost' | 'slow' | 'full' | 'idle' | 'busy' | 'language' | 'voiceless' | 'unread';

/** About 40 seconds of speech. Without a limit, an answer in a language the model does not speak never ends. */
const LONGEST_ANSWER = 750;
/** Tokens for one second of a question. LFM3 Omni takes 12.5. */
const PER_SECOND = 15;
const SECOND = 1000;
/** Letters that a voice speaks in a second, until the length of the answer is known. */
const LETTERS = 15;
/** What is kept of the microphone until the line is open: 30 seconds. */
const EARLY = (LONGEST_QUESTION * RATE) / BLOCK;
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
  /** Only heard while the space bar is held. */
  hold = $state(false);
  /** How much of what the model can remember is used, from 0 to 1. */
  memory = $state(0);
  readonly answers = $derived(this.turns.filter((t) => t.wait !== undefined).length);
  /** The middle of all waiting times, in ms. */
  readonly usual = $derived.by(() => { const all = this.turns.flatMap((t) => t.wait ?? []).sort((a, b) => a - b); return all.length ? all[Math.floor((all.length - 1) / 2)]! : 0; });
  /** Can think before it answers, which only works for models without a voice of their own. */
  readonly canThink: boolean;
  effort = $state('off');
  tune = $state<Tune>('bells');
  music = $state(true);
  /** The voice that was chosen. */
  voice = $state('');
  readonly began = Date.now();
  /** Called after each piece of the microphone, twenty times a second. Also when the page is hidden, where timers sleep. */
  onbeat: (() => void) | null = null;
  onended: (() => void) | null = null;

  #line: LiveLine | null = null;
  #sound: CallSound | null = null;
  #finder: SpeechFinder;
  /** Perhaps an interruption. The answer goes on softly until it is certain. */
  #maybe: Float32Array[] | null = null;
  /** What was said in each question, for a chat that is saved. */
  #said = new Map<string, Float32Array[]>();
  #question: Float32Array[] = [];
  /** Said before the line was open, and how loud the speaker was at that moment. */
  #early: [Float32Array, number][] = [];
  /** The engine is writing an answer. */
  #writing = false;
  /** The rest of an interrupted answer is still on its way. */
  #skip = false;
  #asked = 0;
  #used = 0;
  #loudest = 0;
  #connected = 0;
  #phrases: Phrase[];
  #pace = new Pace();
  #speed = $state(1);
  #microphone: string;
  #humming: ReturnType<typeof setTimeout> | undefined;
  #clock: ReturnType<typeof setInterval> | undefined;
  #waiting: ReturnType<typeof setTimeout> | undefined;
  #lastWord = Date.now();
  #speaks: string[] | null;
  /** For a model without a voice of its own. */
  #voices: WindowsVoice[] = [];
  /** The voice of the live line. */
  #usualVoice: string;
  /** The model writes, and speaks each sentence with the chosen voice. */
  #reads = false;
  /** Stops the sentence that is being spoken. */
  #speech: AbortController | null = null;
  /** Text that waits for the end of its sentence. */
  #unread = '';
  #reading: Promise<void> = Promise.resolve();
  /** Sentences on their way to the speaker. */
  #sentences = 0;

  constructor(readonly backend: Pick<Backend, 'openLine' | 'windowsVoices' | 'readAloud' | 'streamChat' | 'speakLive'>, readonly model: Model, readonly context: number, readonly open: OpenSound = openSound, { hearing = 'normal', microphone = '', tune = 'bells', phrases = [], effort = 'off', music = true, pace = 1, voice = '', voices = [] }: CallChoices = {}) {
    this.#finder = new SpeechFinder(hearing);
    this.canThink = model.thinking && !model.audioOut;
    this.effort = effort;
    this.tune = tune;
    this.music = music;
    this.voice = voice;
    this.#usualVoice = voices[0] ?? '';
    this.#reads = this.#needsReading(voice);
    this.pace = pace;
    this.#phrases = phrases;
    this.#microphone = microphone;
    this.#speaks = spokenBy(model);
  }

  /** The microphone does not wait for anything. 'phrases' are still being made by the engine, which does one thing at a time. */
  async start(phrases?: Promise<Phrase[]>) {
    const voices = this.model.audioOut ? null : this.backend.windowsVoices().catch(() => []);
    try {
      const sound = await this.open({ heard: (block) => this.#heard(block), quiet: () => this.#quiet(), lost: () => this.hangUp('unplugged') }, this.#microphone);
      // Hung up while Windows was asking for the microphone.
      if (this.state === 'ended') return sound.close();
      this.#sound = sound;
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      return this.hangUp(name === 'NotAllowedError' ? 'blocked' : name === 'NotFoundError' ? 'missing' : 'taken');
    }
    // From now on nothing that is said gets lost.
    this.#chime('join');
    if (voices) {
      this.#voices = await voices;
      if (!this.#voices.length) return this.hangUp('voiceless');
      this.#speaks = [...new Set(this.#voices.map((v) => languageName(v.language)))];
    }
    if (phrases) this.#phrases = await phrases;
    if (this.ended) return;
    // The first sentence need not wait for the voice to start.
    if (this.#voices[0]) this.backend.readAloud(' ', this.#voiceOf(' ').name).catch(() => {});
    const lost = () => this.hangUp(this.state === 'connecting' ? 'refused' : 'lost');
    this.#line = this.#writes ? thinkingLine(this.backend, this.model, () => this.effort, (event) => this.#event(event), lost) : this.backend.openLine((event) => this.#event(event), lost);
    this.#expect(15, () => this.hangUp('refused'));
  }

  /** The model only writes, and what it writes is read aloud. */
  get #writes() { return this.canThink || this.#reads; }
  #needsReading(voice: string) { return this.model.audioOut && voice !== '' && this.#usualVoice !== '' && voice !== this.#usualVoice; }

  /** Counts from the next answer. */
  setVoice(voice: string) {
    this.voice = voice;
    if (this.state === 'listening') this.#change();
  }
  /** Leaves the live line for the other one, which knows all voices and gets what was said until now. */
  #change() {
    if (this.#reads || !this.#needsReading(this.voice)) return;
    this.#reads = true;
    const old = this.#line;
    this.#line = null;
    old?.close();
    clearTimeout(this.#waiting);
    this.#skip = false;
    this.#line = thinkingLine(this.backend, this.model, () => this.effort, (event) => this.#event(event), () => this.hangUp('lost'), this.messages());
  }

  /** Asked again after each wait. */
  get ended() { return this.state === 'ended'; }

  /** Counts from the next sound that is made. */
  get pace() { return this.#speed; }
  set pace(speed: number) { this.#speed = this.#pace.speed = speed; }

  /** The chosen voice, or another one when only that knows the letters of the text. */
  #voiceOf(text: string) {
    const chosen = this.#voices.filter((v) => v.name === this.voice);
    return voiceFor(text, [...chosen, ...this.#voices]) ?? chosen[0] ?? this.#voices[0]!;
  }

  set hearing(level: Hearing) { this.#finder.hearing = level; }

  /** The state, and the tune that belongs to it. */
  #go(state: Call['state']) {
    if (this.state !== state) {
      clearTimeout(this.#humming);
      if (state === 'thinking') {
        // A quick answer needs no tune.
        this.#humming = setTimeout(() => this.#sound?.hum(this.tune, this.#phrase()), 700);
      }
    }
    const before = this.state;
    this.state = state;
    if (before !== state && state !== 'thinking') this.#background();
  }
  /** One of its phrases, as fast as its answers. */
  #phrase() {
    const phrase = this.#phrases[Math.floor(Math.random() * this.#phrases.length)];
    if (!phrase || this.pace === 1) return phrase;
    const pace = new Pace();
    pace.speed = this.pace;
    return { ...phrase, samples: pace.push(phrase.samples, phrase.rate, true) };
  }
  /** As on the phone, there is music while one is muted and nobody speaks. */
  #background() {
    if (this.music && this.muted && !this.hold && this.state === 'listening') this.#sound?.hum('music');
    else if (this.state !== 'thinking') this.#sound?.calm();
  }
  #chime(chime: Chime) { if (this.music) this.#sound?.chime(chime); }
  setMusic(on: boolean) { this.music = on; this.#background(); }
  setTune(tune: Tune) {
    this.tune = tune;
    // At once, for one who listens to the choices.
    if (this.state === 'thinking') this.#sound?.hum(tune);
  }
  async use(microphone: string) {
    this.#microphone = microphone;
    try { await this.#sound?.use(microphone); } catch { this.note = 'taken'; }
  }

  setHold(on: boolean) { this.hold = on; this.mute(on); this.#background(); }
  /** The space bar goes down or up. */
  press(down: boolean) { if (this.hold && this.muted === down) this.mute(!down); }

  /** A typed question, for names, numbers and links. The model answers with its voice. 'page' is what stands behind a link. */
  say(text: string, page = '') {
    const words = text.trim();
    if (!words || this.state === 'connecting' || this.state === 'ended') return;
    if (this.state === 'hearing') { this.#finder.stop(); this.#maybe = null; this.#send({ type: 'input_audio_buffer.clear' }); this.turns.pop(); }
    if (this.#maybe) this.#falseAlarm();
    this.interrupt();
    this.note = '';
    this.turns.push({ id: crypto.randomUUID(), who: 'you', text: words, seconds: 0, at: this.#now() });
    const all = page ? `${words}\n\n${page}` : words;
    this.#use(Math.ceil(all.length / 3) + 10);
    this.#send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: all }] } });
    this.#ask(performance.now());
  }
  #now() { return this.#connected ? (Date.now() - this.#connected) / SECOND : 0; }
  #use(tokens: number) {
    this.#used += tokens;
    this.memory = Math.min(1, this.#used / Math.max(1, this.context - LONGEST_ANSWER - LONGEST_QUESTION * PER_SECOND - 100));
  }
  /** The question is complete. */
  #ask(asked: number) {
    this.turns.push({ id: crypto.randomUUID(), who: 'model', text: '', seconds: 0, heard: 0, at: this.#now() });
    this.#lastWord = Date.now();
    this.#asked = asked;
    this.#writing = true;
    this.#go('thinking');
    this.#send({ type: 'response.create' });
    this.#expect(30, () => this.#late());
  }

  /** Ends the call. What was said stays to read. */
  hangUp(why: CallNote | '' = '') {
    if (this.state === 'ended') return;
    if (this.#writing) this.#interrupted();
    this.#go('ended');
    this.note = why;
    // A question that was not finished.
    if (this.turns.at(-1)?.who === 'you') this.turns.pop();
    clearInterval(this.#clock);
    clearTimeout(this.#waiting);
    this.#speech?.abort();
    if (this.#connected) this.#chime('leave');
    this.#sound?.close();
    const line = this.#line;
    this.#line = null;
    line?.close();
    this.onended?.();
  }

  mute(muted = !this.muted) {
    // The space bar is pressed too often for a signal each time.
    if (muted !== this.muted && !this.hold && this.state !== 'connecting' && this.state !== 'ended') this.#chime(muted ? 'mute' : 'unmute');
    this.muted = muted;
    this.#background();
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
    this.#go('listening');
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
      const spoken = { at: Math.round(turn.at), seconds: Math.round(turn.seconds * 10) / 10, ...(turn.wait === undefined ? {} : { wait: Math.round(turn.wait) }), ...(turn.loud ? { loud: turn.loud.map((v) => Math.round(v * 100) / 100) } : {}) };
      if (turn.who === 'model') {
        if (turn.text.trim()) messages.push({ id: turn.id, role: 'assistant', text: turn.text.trim(), spoken, ...(turn.thought?.trim() ? { thinking: turn.thought.trim(), thinkingMs: turn.wait ?? 0 } : {}), ...(turn.end === 'interrupted' ? { end: 'stopped' } : {}) });
        continue;
      }
      const said = this.#said.get(turn.id);
      const audio = said ? [wavAddress(said, RATE)] : [];
      // Two questions in a row, because the answer to the first was interrupted before its first word.
      if (last?.role === 'user') Object.assign(last, { text: [last.text, turn.text].filter(Boolean).join('\n') }, audio.length ? { audio: [...(last.audio ?? []), ...audio] } : {});
      else messages.push({ id: turn.id, role: 'user', text: turn.text, spoken, ...(audio.length ? { audio } : {}) });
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

  #heard(block: Float32Array, playing = this.#sound?.level() ?? 0) {
    if (this.state === 'ended') return;
    if (this.state === 'connecting') {
      if (this.muted) return;
      this.#early.push([block, playing]);
      if (this.#early.length > EARLY) this.#early.shift();
      return;
    }
    this.onbeat?.();
    const level = loudness(block);
    this.#loudest = Math.max(this.#loudest, level);
    if (this.note === 'silent' && level > 0.0005) this.note = '';
    const answering = this.state === 'thinking' || this.state === 'speaking';
    if (this.state === 'speaking') this.#follow();
    if (this.muted || (answering && !this.voiceStops)) return;
    const heard = this.#finder.hear(block, this.state === 'speaking' ? Math.max(playing, 0.001) : playing);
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
    let from = Math.max(0, this.#now() - 0.5);
    if (begins) {
      const first = answering ? this.#goesOn() : null;
      if (first) parts = [...this.#question, ...parts];
      this.#question = [];
      if (answering) this.#interrupted();
      if (first) {
        // One question, and not two of which the first makes no sense.
        from = first.at;
        this.turns.splice(this.turns.indexOf(first));
        this.#said.delete(first.id);
        this.#finder.longer(first.seconds);
      }
      this.#sound?.soften(false);
      this.#go('hearing');
      this.note = '';
      this.turns.push({ id: crypto.randomUUID(), who: 'you', text: '', seconds: 0, loud: [], at: from });
    }
    const turn = this.turns.at(-1)!;
    for (const part of parts) { turn.seconds += part.length / RATE; turn.loud!.push(Math.min(1, loudness(part) * 5)); }
    this.#question.push(...parts);
    for (const audio of parts) this.#send({ type: 'input_audio_buffer.append', audio: toText(audio) });
    this.#lastWord = Date.now();
  }

  /** The question before, when the person only made a pause in it: they speak again soon, and have hardly heard an answer. */
  #goesOn(): Turn | null {
    const [question, answer] = [this.turns.at(-2), this.turns.at(-1)];
    if (question?.who !== 'you' || answer?.who !== 'model' || !this.#question.length || question.text || question.seconds > 12) return null;
    const heard = this.state === 'thinking' ? 0 : answer.seconds - (this.#sound?.left() ?? 0);
    return performance.now() - this.#asked < 4 * SECOND && heard < 0.9 ? question : null;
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
      this.#go('listening');
      return;
    }
    const question = this.turns.at(-1)!;
    const { id, seconds } = question;
    // The pause at the end was waited for, not spoken.
    if (pause) question.loud = question.loud!.slice(0, -Math.round((pause * RATE) / BLOCK));
    question.seconds = Math.max(0, seconds - pause);
    this.#said.set(id, this.#question);
    this.#use(Math.ceil(seconds * PER_SECOND) + 30);
    this.#send({ type: 'input_audio_buffer.commit' });
    this.#ask(performance.now() - pause * SECOND);
  }

  #late() {
    this.interrupt();
    this.note = 'slow';
  }

  #interrupted() {
    const turn = this.turns.at(-1);
    if (turn?.who === 'model') turn.end = 'interrupted';
    this.#sound?.silence();
    this.#pace.clear();
    this.#unread = '';
    this.#sentences = 0;
    this.#speech?.abort();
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
    const letters = this.#writing || this.#sentences ? spoken * LETTERS * this.pace : (turn.text.length * spoken) / turn.seconds;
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
    this.#change();
    this.#go('listening');
  }

  #event(event: LiveEvent) {
    if (this.state === 'ended') return;
    if (event.type === 'open') {
      return this.#send({
        type: 'session.update',
        session: { type: 'realtime', output_modalities: this.model.audioOut && !this.#reads ? ['text', 'audio'] : ['text'], instructions: this.model.audioOut && !this.#reads ? instructions : written, max_output_tokens: LONGEST_ANSWER, audio: { input: { format: { type: 'audio/pcm', rate: RATE }, turn_detection: null }, } },
      });
    }
    if (event.type === 'session.updated' && this.state === 'connecting') {
      clearTimeout(this.#waiting);
      this.#lastWord = this.#connected = Date.now();
      this.#clock = setInterval(() => this.#tick(), SECOND);
      this.#next();
      const early = this.#early;
      this.#early = [];
      for (const [block, playing] of early) this.#heard(block, playing);
      return;
    }
    if (event.type === 'error') return this.hangUp(event.error?.code === 'line_busy' ? 'occupied' : this.state === 'connecting' ? 'refused' : 'lost');
    if (event.type === 'response.done') {
      // Thoughts are not kept for the next question.
      const wrote = this.#writes ? Math.ceil((this.turns.at(-1)?.text.length ?? 0) / 3) : event.response?.usage?.output_tokens ?? LONGEST_ANSWER;
      this.#use(wrote);
      if (this.#skip) {
        this.#skip = false;
        // The next question may already wait for its answer.
        if (this.#writing) this.#expect(30, () => this.#late()); else clearTimeout(this.#waiting);
        return;
      }
      return this.#answered(this.#writes ? 0 : event.response?.usage?.output_tokens ?? 0);
    }
    if (this.#skip || !this.#writing) return;
    this.#expect(30, () => this.#late());
    const turn = this.turns.at(-1)!;
    if (event.type === 'thinking.delta') turn.thought = (turn.thought ?? '') + (event.delta ?? '');
    if (event.type === 'response.output_text.delta') {
      turn.text += event.delta ?? '';
      if (!this.model.audioOut || this.#reads) this.#read(turn, event.delta ?? '');
    }
    if (event.type !== 'response.output_audio.delta') return;
    this.#play(turn, fromText(event.delta ?? ''), RATE);
  }

  /** 'last' is the end of a sentence or an answer: nothing waits for more. */
  #play(turn: Turn, sound: Float32Array, rate: number, last = false) {
    const samples = this.#pace.push(sound, rate, last);
    if (!samples.length) return;
    turn.wait ??= performance.now() - this.#asked;
    turn.seconds += samples.length / rate;
    this.#go('speaking');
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

  /** In a voice of the model, which is played while it is still being made. */
  #speak(turn: Turn, text: string) {
    this.#sentences++;
    this.#reading = this.#reading.then(async () => {
      const over = () => turn.end === 'interrupted' || this.ended;
      if (over()) return;
      const control = (this.#speech = new AbortController());
      let last = RATE;
      try {
        for await (const { samples, rate } of this.backend.speakLive(text, this.voice, control.signal)) { if (over()) return; last = rate; this.#play(turn, samples, rate); }
      } catch { if (over()) return; this.note = 'unread'; }
      if (over()) return;
      this.#sentences--;
      this.#play(turn, new Float32Array(0), last, true);
      if (!this.#sound?.playing() && !this.#writing && !this.#sentences) this.#next();
    });
  }

  #say(turn: Turn, text: string) {
    if (this.#reads) return this.#speak(turn, text);
    this.#sentences++;
    const voice = this.#voiceOf(text);
    const sound = this.backend.readAloud(text, voice.name).then((file) => readWav(file), () => null);
    // Made ahead, but played in order.
    this.#reading = this.#reading.then(async () => {
      const wav = await sound;
      if (turn.end === 'interrupted' || this.state === 'ended') return;
      this.#sentences--;
      if (wav) this.#play(turn, wav.samples, wav.rate, true);
      else this.note = 'unread';
      if (!this.#sound?.playing() && !this.#writing && !this.#sentences) this.#next();
    });
  }

  #answered(tokens: number) {
    clearTimeout(this.#waiting);
    this.#writing = false;
    const turn = this.turns.at(-1)!;
    if (!this.model.audioOut || this.#reads) this.#read(turn, '', true);
    else this.#play(turn, new Float32Array(0), RATE, true);
    if (!turn.text.trim() && !turn.seconds) turn.end = 'nothing';
    else if (tokens >= LONGEST_ANSWER) turn.end = 'limit';
    if (this.#speaks && isForeign(turn.text, this.#speaks)) this.note = 'language';
    if (!this.#sound?.playing() && !this.#sentences) this.#next();
  }
}
