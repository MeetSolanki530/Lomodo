import { expect, it } from 'vitest';
import { groups } from '../../src/lib/endpoints.ts';
import { type Kit, agentCode, kits } from '../../src/lib/agents/code.ts';
import { installOf } from '../../src/lib/packages.ts';
import { example, languages, liveExample, type Language } from '../../src/lib/examples.ts';
import { strings } from '../../src/lib/strings.ts';
import type { Model } from '../../src/lib/backend/types.ts';
import { requestFor, trialsFor, turn } from '../../src/lib/trials.ts';

const calls = groups.flatMap((g) => g.endpoints);
const able = { vision: true, audioIn: true, whisper: true, thinking: true } as Model;

it('gives a full example for every language, call and test', () => {
  for (const language of languages) for (const { id, path, body } of calls) {
    if (id === 'realtime') continue;
    const bodies = trialsFor(id, able).map((trial) => requestFor(id, trial, 'my-model'));
    for (const request of bodies.length ? bodies : [body?.('my-model') as Record<string, unknown> | undefined]) {
      const code = example(language, id, 'http://127.0.0.1:8080', 'sk-1', 'my-model', request);
      // The packages of Anthropic and TypeSafe add /v1 themselves.
      expect(code).toContain(language !== 'curl' && /^\/(messages|systemone)/.test(path) ? '"http://127.0.0.1:8080"' : 'http://127.0.0.1:8080/v1');
      expect(code).toContain('sk-1');
      expect(code).not.toMatch(/undefined|:id/);
      if (language === 'curl') expect(code).toContain(path.replace(':id', 'my-model'));
      if (!['voices', 'models', 'upload', 'files', 'agents', 'makeAgent', 'runs', 'skills', 'makeSkill', 'characters', 'makeCharacter'].includes(id)) expect(code).toContain('my-model');
    }
  }
});

it('is the request itself, with every change of the reader', () => {
  const body = { model: 'm', messages: [{ role: 'user', content: 'He said "hi"\nä' }], stream: true, temperature: 0.2, chat_template_kwargs: { enable_thinking: false }, 'odd-name': null };
  const of = (language: Language) => example(language, 'chat', 'http://a', 'k', '', body);
  expect(of('Python')).toContain(`reply = client.chat.completions.create(
    model="m",
    messages=[{"role": "user", "content": "He said \\"hi\\"\\nä"}],
    stream=True,
    temperature=0.2,
    extra_body={"chat_template_kwargs": {"enable_thinking": False}, "odd-name": None},
)
for part in reply:`);
  expect(of('JavaScript')).toContain(`create({
  model: "m",
  messages: [{ role: "user", content: "He said \\"hi\\"\\nä" }],
  stream: true,
  temperature: 0.2,
  chat_template_kwargs: { enable_thinking: false },
  "odd-name": null,
});
for await (const part of reply)`);
  // The JSON inside is the same request.
  const sent = /@'\n([\s\S]*)\n'@/.exec(of('curl'))![1]!;
  expect(JSON.parse(sent)).toEqual(body);
  expect(sent).toContain('\\u00e4');
});

it('reads the answer in the way the request asks for it', () => {
  const python = (id: 'chat' | 'responses' | 'messages' | 'transcription', trial: 'tool' | 'text' | 'times' | 'subtitles', stream = false) => example('Python', id, 'http://a', 'k', '', turn(id, 'stream', requestFor(id, trial, 'm'), stream));
  expect(python('chat', 'tool')).toContain('message.tool_calls');
  expect(python('responses', 'text', true)).toContain('response.output_text.delta');
  expect(python('messages', 'tool', true)).toContain('input_json_delta');
  expect(python('transcription', 'times')).toMatch(/timestamp_granularities=\["word"\][\s\S]*word\.start/);
  expect(python('transcription', 'subtitles')).toContain('print(text)');
  expect(example('Python', 'chat', 'http://a', 'k', '', requestFor('chat', 'recording', 'm'))).toMatch(/base64[\s\S]*"data": sound/);
  expect(example('JavaScript', 'responses', 'http://a', 'k', '', requestFor('responses', 'recording', 'm'))).toContain('`data:audio/wav;base64,${sound}`');
});

it('explains every call and field', () => {
  for (const { id, fields } of calls) expect(Object.keys(strings.api.calls[id].fields), id).toEqual(expect.arrayContaining(Object.keys(fields).map((f) => f.replace('*', ''))));
});

it('names the packages that the code imports, with a version for each', () => {
  for (const language of ['Python', 'JavaScript'] as const) for (const { id, body } of calls) {
    if (id === 'realtime') continue;
    const code = example(language, id, 'http://a', 'k', 'n', body?.('m') as Record<string, unknown> | undefined);
    const own = language === 'Python' ? [...code.matchAll(/^(?:from|import) (\w+)/gm)].map((m) => m[1]!).filter((name) => name !== 'base64') : [...code.matchAll(/from "([^"]+)"/g)].map((m) => m[1]!).filter((name) => !name.startsWith('node:'));
    const line = installOf(code, language);
    if (!own.length) { expect(line, id).toBe(''); continue; }
    const parts = line.split(' ').slice(2);
    expect(parts, `${id} ${code}`).toHaveLength(new Set(own).size);
    for (const part of parts) expect(part).toMatch(language === 'Python' ? /^[\w-]+==\d+(\.\d+)+$/ : /^(@[\w-]+\/)?[\w-]+@\d+\.\d+\.\d+$/);
  }
  for (const kit of Object.keys(kits) as Kit[]) expect(installOf(agentCode(kit, { name: 'a', address: 'http://a', key: 'k', question: 'q' }), 'Python'), kit).toMatch(/^pip install [\w-]+==/);
  expect(installOf(agentCode('agents', { name: 'a', address: 'http://a', key: 'k', question: 'q' }), 'Python')).toBe('pip install openai-agents==0.30.0');
});

it('shows live voice as a program, and says nothing for curl, which cannot do it', () => {
  for (const trial of ['typed', 'spoken'] as const) for (const language of ['Python', 'JavaScript'] as const) {
    const code = liveExample(language, 'http://127.0.0.1:8080', 'sk-1', 'omni', requestFor('realtime', trial, 'omni'));
    expect(code).toContain('ws://127.0.0.1:8080/v1/realtime?model=omni');
    expect(code).toContain('session.update');
    expect(code).not.toMatch(/undefined|SAMPLE/);
    expect(code.includes('speech.pcm')).toBe(trial === 'spoken');
    expect(installOf(code, language)).toMatch(language === 'Python' ? /^pip install websockets==/ : /^npm install ws@/);
  }
  expect(liveExample('curl', 'http://a', 'k', 'm', {})).toBe('');
});
