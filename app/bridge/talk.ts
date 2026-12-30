import { spawn } from 'node:child_process';
import { emitKeypressEvents } from 'node:readline';
import type { Backend, Model, Settings, WindowsVoice } from '../src/lib/backend/types.ts';
import { Call } from '../src/lib/call/call.svelte.ts';
import { paces } from '../src/lib/call/pace.ts';
import type { CallSoundEvents, OpenSound } from '../src/lib/call/sound.ts';
import { RATE } from '../src/lib/call/speech.ts';
import { heardOf } from '../src/lib/call/view.ts';
import { clock } from '../src/lib/format.ts';
import { strings } from '../src/lib/strings.ts';
import { program } from './api/decode.ts';
import { Reader } from './api/reader.ts';
import { bold, columns, gpu, grey, main, ram, red, widthOf } from './ink.ts';
import { Prose } from './prose.ts';

// "lomodo talk": the call of the app, with the microphone and speaker of Windows and a few lines of text.
const text = strings.talk;
const BLOCK_BYTES = 8 + 2400;

/** To the rate of the speaker, on straight lines between the samples. */
export function resampled(samples: Float32Array, from: number): Float32Array {
  if (from === RATE) return samples;
  return Float32Array.from({ length: Math.floor((samples.length * RATE) / from) }, (_, i) => {
    const at = (i * from) / RATE;
    const left = Math.floor(at);
    return samples[left]! + (samples[Math.min(left + 1, samples.length - 1)]! - samples[left]!) * (at - left);
  });
}

const tones: Record<string, number[]> = { join: [523, 784], leave: [784, 523], mute: [440], unmute: [587] };
function chimeOf(name: string): Float32Array {
  const each = RATE * 0.13;
  return Float32Array.from({ length: each * (tones[name]?.length ?? 0) }, (_, i) => { const at = i % each; return 0.09 * Math.sin((2 * Math.PI * tones[name]![Math.floor(i / each)]! * at) / RATE) * Math.min(1, at / 200) * Math.exp(-at / 900); });
}

/** The microphone and the speaker, through the helper of the app (core/cli/src/call.rs). */
export const terminalSound = (command: () => string[] = () => [program(), '--call']): OpenSound => async (events: CallSoundEvents) => {
  const [file = '', ...args] = command();
  const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let why = '';
  child.stderr.on('data', (part) => (why += part));
  child.stdin.on('error', () => {});
  const send = (kind: string, data: Uint8Array = new Uint8Array(0)) => {
    if (!child.stdin.writable) return;
    const head = Buffer.alloc(5);
    head.write(kind);
    head.writeUInt32LE(data.length, 1);
    child.stdin.write(Buffer.concat([head, data]));
  };
  let [waiting, level, sent, closed] = [0, 0, 0, false];
  const play = (samples: Float32Array, rate = RATE) => {
    const all = resampled(samples, rate);
    const data = Buffer.alloc(all.length * 2);
    all.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 2 * i));
    send('p', data);
    waiting += all.length;
    sent = Date.now();
  };
  let got = Buffer.alloc(0);
  let begin!: () => void;
  const begun = new Promise<void>((done, fail) => {
    begin = done;
    child.once('error', fail);
    child.once('close', () => { fail(Object.assign(new Error(why.trim()), { name: 'NotReadableError' })); if (!closed) events.lost(); });
  });
  child.stdout.on('data', (part: Buffer) => {
    begin();
    got = Buffer.concat([got, part]);
    while (got.length >= BLOCK_BYTES && !closed) {
      const left = got.readUInt32LE(0);
      level = got.readFloatLE(4);
      const block = Float32Array.from({ length: 1200 }, (_, i) => got.readInt16LE(8 + 2 * i) / 32768);
      got = got.subarray(BLOCK_BYTES);
      // What was sent just now is not counted there yet.
      if (Date.now() - sent > 150) { const played = waiting > 0 && left === 0; waiting = left; if (played) events.quiet(); }
      events.heard(block);
    }
  });
  await begun;
  return {
    play, silence() { send('s'); waiting = 0; }, playing: () => waiting > 0, left: () => waiting / RATE, level: () => level,
    // The tunes of the app stay out of a terminal.
    hum() {}, calm() {}, chime: (name) => play(chimeOf(name)), use: async () => {},
    soften: (on) => send('v', Uint8Array.of(on ? 20 : 100)), spectrum: () => new Float32Array(14),
    // The signal at the end is still heard.
    close() { closed = true; setTimeout(() => child.kill(), 450); },
  };
};

type View = Pick<Call, 'state' | 'turns' | 'muted' | 'seconds' | 'pace' | 'note'>;
/** The lines that change: the answer so far, and what goes on. */
export function drawn(call: View, level: number, typing: string | null, wide = columns(), high = 12): string[] {
  const turn = call.turns.at(-1);
  const lines: string[] = [];
  if (turn?.who === 'model' && call.state !== 'listening' && call.state !== 'ended') {
    const { said } = heardOf(turn);
    if (said) lines.push(...answerOf(said, wide).slice(-high));
  }
  const paint = { connecting: grey, listening: gpu, hearing: main, thinking: ram, speaking: main, ended: grey }[call.state];
  const state = call.muted ? text.mutedState : text.states[call.state];
  const bars = '▁▂▃▄▅▆▇';
  const meter = call.state === 'hearing' || (call.state === 'listening' && !call.muted) ? ` ${paint(bars[Math.min(6, Math.floor(level * 60))]!.repeat(3))}` : '';
  const facts = `${clock(call.seconds)}${call.pace === 1 ? '' : `  ${text.paceOf(call.pace)}`}`;
  lines.push('', `${paint('■')} ${bold(state)}${meter}  ${grey(facts)}`);
  lines.push(typing === null ? grey(strings.cli.callKeys) : `${main('>')} ${typing}█`);
  // Too long only in a very narrow window. Then it goes without its colours.
  return lines.map((line) => (widthOf(line) > wide ? line.replace(/\x1b\[[\d;]*m/g, '').slice(0, wide) : line));
}
const answerOf = (said: string, wide: number) => { const prose = new Prose(wide - 2); return (prose.add(said) + prose.add('', true)).split('\n').map((line) => `  ${line}`); };

interface Talk { model: Model; context: number; settings: Settings; voices: string[]; openLine: Backend['openLine']; streamChat: Backend['streamChat']; speakLive: Backend['speakLive'] }
/** Runs until the person hangs up. */
export async function talk({ model, context, settings, voices, openLine, streamChat, speakLive }: Talk, open: OpenSound = terminalSound()) {
  const { stdin, stdout } = process;
  const reader = new Reader();
  const backend = {
    openLine, streamChat, speakLive, windowsVoices: (): Promise<WindowsVoice[]> => reader.voices(),
    readAloud: async (words: string, voice: string) => { const wav = await reader.say(words, voice); return wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.length) as ArrayBuffer; },
  };
  let level = 0;
  // Loudness of the microphone, for the small meter.
  const metered: OpenSound = (events) => open({ ...events, heard(block) { level = Math.max(level * 0.8, Math.sqrt(block.reduce((sum, v) => sum + v * v, 0) / block.length)); events.heard(block); } });
  const call = new Call(backend, model, context, metered, {
    hearing: settings.hearing, tune: 'off', music: settings.callMusic, pace: settings.callPace,
    voice: model.audioOut ? (voices.includes(settings.voice) ? settings.voice : '') : settings.windowsVoice, voices,
  });
  let shown = 0;
  let told = 0;
  let typing: string | null = null;
  const clear = () => { if (shown) stdout.write(`\r${shown > 1 ? `\x1b[${shown - 1}A` : ''}\x1b[J`); shown = 0; };
  /** Finished turns stay on the screen for good. */
  const settle = (all: boolean) => {
    const until = all ? call.turns.length : call.turns.length - (call.state === 'listening' ? 0 : 1);
    for (; told < until; told++) {
      const turn = call.turns[told]!;
      if (turn.who === 'you') stdout.write(`\n${main('>')} ${turn.text || grey(strings.cli.spoke(Math.max(1, Math.round(turn.seconds))))}\n`);
      else {
        const said = turn.end === 'interrupted' ? heardOf(turn).said : turn.text;
        if (said.trim()) stdout.write(`${answerOf(said.trim(), columns()).join('\n')}${turn.end === 'interrupted' ? ` ${grey(strings.cli.cut)}` : ''}\n`);
      }
    }
  };
  const draw = () => { clear(); settle(false); const lines = drawn(call, level, typing, columns(), Math.max(3, (stdout.rows || 24) - 6)); stdout.write(lines.join('\n')); shown = lines.length; };
  let before = '';
  const timer = setInterval(() => { const now = drawn(call, level, typing).join('\n') + call.turns.length; if (now !== before) draw(); before = now; }, 100);
  const ended = new Promise<void>((done) => { call.onended = done; });
  const key = (letter: string | undefined, { name = '', ctrl = false }: { name?: string; ctrl?: boolean }) => {
    if (ctrl && name === 'c') return call.hangUp();
    if (typing !== null) {
      if (name === 'escape') typing = null;
      else if (name === 'return' || name === 'enter') { call.say(typing); typing = null; } else if (name === 'backspace') typing = [...typing].slice(0, -1).join('');
      else if (letter && letter >= ' ') typing += letter;
      return;
    }
    if (name === 'q') call.hangUp();
    else if (name === 'm') call.mute();
    else if (name === 'escape') call.interrupt();
    else if (name === 't') typing = '';
    else if (letter === '+' || letter === '-') call.pace = paces[Math.max(0, Math.min(paces.length - 1, paces.indexOf(call.pace) + (letter === '+' ? 1 : -1)))] ?? 1;
  };
  emitKeypressEvents(stdin);
  if (stdin.isTTY) stdin.setRawMode(true);
  stdin.on('keypress', key).resume();
  stdout.write('\x1b[?25l');
  try {
    await call.start();
    if (!call.ended) await ended;
  } finally {
    clearInterval(timer);
    clear();
    settle(true);
    stdout.write('\x1b[?25h');
    stdin.off('keypress', key).pause();
    if (stdin.isTTY) stdin.setRawMode(false);
    reader.close();
  }
  console.log(`\n${grey(`${text.states.ended}, ${clock(call.seconds)}`)}`);
  if (call.note) console.error(red(text.notes[call.note]));
  // The signal at the end.
  await new Promise((done) => setTimeout(done, 500));
}
