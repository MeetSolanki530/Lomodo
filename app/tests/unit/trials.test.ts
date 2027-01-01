import { describe, expect, it } from 'vitest';
import { Answer } from '../../src/lib/answer.ts';
import type { Model } from '../../src/lib/backend/types.ts';
import { can } from '../../src/lib/endpoints.ts';
import { isOn, picked, picksFor, requestFor, switchesFor, trialsFor, turn } from '../../src/lib/trials.ts';

const model = { vision: true, thinking: true } as Model;

describe('requests of the API page', () => {
  it('fit the model', () => {
    expect(trialsFor('chat', model)).toEqual(['text', 'json', 'tool', 'picture']);
    expect(trialsFor('chat', { ...model, audioIn: true })).toContain('recording');
    expect(trialsFor('transcription', model)).toEqual(['words']);
    expect(trialsFor('transcription', { ...model, whisper: true })).toEqual(['words', 'subtitles', 'times']);
    expect(trialsFor('messages', { ...model, vision: false })).not.toContain('picture');
    expect(switchesFor('responses', { ...model, thinking: false })).toEqual(['stream']);
  });
  it('turn each switch on and off, in the words of each API', () => {
    for (const id of ['chat', 'responses', 'messages'] as const) for (const what of ['stream', 'think'] as const) for (const trial of trialsFor(id, model)) {
      const body = requestFor(id, trial, 'm');
      const on = turn(id, what, body, true);
      const off = turn(id, what, on, false);
      expect([isOn(id, what, on), isOn(id, what, off)], `${id} ${what}`).toEqual([true, false]);
      // Another trial keeps the switches.
      expect(isOn(id, what, requestFor(id, 'json', 'm', on))).toBe(true);
      expect(isOn(id, what, requestFor(id, 'json', 'm', off))).toBe(false);
    }
  });
});

describe('Answer', () => {
  const events = (...list: object[]) => list.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  const read = (text: string, streamed: boolean) => {
    const answer = new Answer(streamed, () => 5);
    for (let at = 0; at < text.length; at += 7) answer.add(text.slice(at, at + 7));
    answer.end();
    return answer;
  };
  const streams: [string, string][] = [
    ['chat', events({ choices: [{ delta: { reasoning_content: 'hm' } }] }, { choices: [{ delta: { content: 'Hi ' } }] }, { choices: [{ delta: { content: 'you' } }] }, { choices: [{ delta: { tool_calls: [{ function: { name: 'f', arguments: '{' } }] } }] }, { choices: [{ delta: { tool_calls: [{ function: { arguments: '}' } }] } }] })],
    ['responses', events({ type: 'response.reasoning_text.delta', delta: 'hm' }, { type: 'response.output_text.delta', delta: 'Hi you' }, { type: 'response.output_item.added', item: { type: 'function_call', name: 'f' } }, { type: 'response.function_call_arguments.delta', delta: '{}' })],
    ['messages', events({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hm' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi you' } }, { type: 'content_block_start', content_block: { type: 'tool_use', name: 'f', input: {} } }, { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{}' } })],
  ];
  it('reads a stream, cut anywhere', () => {
    for (const [name, text] of streams) {
      expect(read(text, true), name).toMatchObject({ thinking: 'hm', text: 'Hi you', tools: [{ name: 'f', input: '{}' }], first: 5 });
      expect(read(text, true).raw).toBe(text);
    }
  });
  it('gives a tool call that grows as a new object, so that the page draws it again', () => {
    const answer = new Answer(true, () => 5);
    answer.add(events({ type: 'response.output_item.added', item: { type: 'function_call', name: 'f' } }));
    const [before] = answer.tools;
    answer.add(events({ type: 'response.function_call_arguments.delta', delta: '{}' }));
    expect([before, answer.tools[0]]).toEqual([{ name: 'f', input: '' }, { name: 'f', input: '{}' }]);
  });
  it('reads a whole answer', () => {
    const whole = [
      { choices: [{ message: { reasoning_content: 'hm', content: 'Hi you', tool_calls: [{ function: { name: 'f', arguments: '{}' } }] } }] },
      { output: [{ type: 'reasoning', content: [{ text: 'hm' }] }, { type: 'message', content: [{ text: 'Hi you' }] }, { type: 'function_call', name: 'f', arguments: '{}' }] },
      { content: [{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: 'Hi you' }, { type: 'tool_use', name: 'f', input: {} }] },
    ];
    for (const body of whole) expect(read(JSON.stringify(body), false)).toMatchObject({ thinking: 'hm', text: 'Hi you', tools: [{ name: 'f', input: '{}' }] });
    const answers = { a: { type: 'noul', noul: 0.94 }, b: { type: 'choice', probabilities: { x: 0.7, y: 0.3 } }, c: { type: 'score', legend: { 0: 'low', 1: 'high' }, probabilities: { 0: 0.1, 1: 0.9 } } };
    expect(read(JSON.stringify({ answers }), false).text).toBe('a: yes 94%, no 6%\nb: x 70%, y 30%\nc: low 10%, high 90%');
    expect(read('plain words', false)).toMatchObject({ text: '', raw: 'plain words' });
  });
  it('joins the sound of live voice, and shortens it in the raw text', () => {
    const pcm = Buffer.alloc(600);
    pcm.writeInt16LE(16384, 0);
    const answer = read(events({ type: 'session.created', session: { audio: { output: { format: { rate: 24000 } } } } }, { type: 'response.output_audio.delta', delta: pcm.toString('base64') }), true);
    expect([answer.sound!.length, answer.sound![0], answer.rate]).toEqual([300, 0.5, 24000]);
    expect(answer.raw).toContain('… (800 characters)');
  });
});

it('offers a recording only to models that can write down what they hear', () => {
  const hears = { audioIn: true, chats: false, transcribes: false, decides: true } as Model;
  expect([hears, { ...hears, chats: true }, { ...hears, transcribes: true }, { ...hears, chats: true, audioIn: false }].map((m) => can('hears', m))).toEqual([false, true, true, false]);
});

describe('lists beside a request', () => {
  const tiny = (...languages: string[]) => ({ short: `tinyasr-${languages.join('-')}`, whisper: true, tiny: true, languages }) as never;
  it('offer the languages of all TinyASR files on this PC, and those of Whisper', () => {
    const all = [tiny('en', 'es'), tiny('gu', 'hi')];
    expect(picksFor('transcription', all[0], all)).toEqual([{ field: 'language', options: [['en', 'English'], ['gu', 'Gujarati'], ['hi', 'Hindi'], ['es', 'Spanish']] }]);
    expect(picksFor('transcription', { short: 'whisper-base', whisper: true } as never, all)[0]!.options.length).toBeGreaterThan(90);
    // A chat model that hears gets no such field, and other calls have none.
    expect(picksFor('transcription', { short: 'lfm3-omni', whisper: false } as never, all)).toEqual([]);
    expect(picksFor('chat', all[0], all)).toEqual([]);
  });
  it('fill in the field, take it out again, and keep it when the trial changes', () => {
    const body = picked('language', 'gu', { model: 'm', response_format: 'json' });
    expect(body).toEqual({ model: 'm', response_format: 'json', language: 'gu' });
    expect(picked('language', '', body)).toEqual({ model: 'm', response_format: 'json' });
    expect(requestFor('transcription', 'subtitles', 'm', { ...body, stream: true })).toEqual({ model: 'm', response_format: 'srt', language: 'gu', stream: true });
  });
});
