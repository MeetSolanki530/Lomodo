// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fromEngine, toEngine } from '../../bridge/api/anthropic.ts';
import { ENDLESS } from '../../bridge/api/openai.ts';

const user = (content: unknown) => [{ role: 'user', content }];

describe('a request in the form of Anthropic', () => {
  it('thinks only when asked', () => {
    const thinks = (thinking?: object) => (toEngine({ messages: user('x'), thinking }).chat_template_kwargs as { enable_thinking: boolean }).enable_thinking;
    expect([thinks(), thinks({ type: 'disabled' }), thinks({ type: 'enabled', budget_tokens: 1024 }), thinks({ type: 'adaptive' })]).toEqual([false, false, true, true]);
  });
  it('passes on what the engine would drop', () => {
    const schema = { type: 'object' };
    const [thinking_budget_tokens, on] = [0, { type: 'enabled' }];
    expect(toEngine({ messages: user('x') }).extra_params).toEqual({ thinking_budget_tokens });
    expect(toEngine({ messages: user('x'), thinking: on }).extra_params).toBeUndefined();
    expect(JSON.parse(JSON.stringify(toEngine({ messages: user('x'), tools: [{ name: 'a' }], tool_choice: { type: 'none' } })))).not.toHaveProperty('tools');
    expect(toEngine({ messages: user('x'), tool_choice: { type: 'any', disable_parallel_tool_use: true }, stop_sequences: ['.'] }).extra_params).toEqual({ thinking_budget_tokens, parallel_tool_calls: false, stop: ['.', ...ENDLESS] });
    expect(toEngine({ messages: user('x'), output_config: { format: { type: 'json_schema', schema } } }).extra_params).toEqual({ thinking_budget_tokens, response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } });
    expect(toEngine({ messages: user([{ type: 'document', title: 'Note', source: { type: 'text', data: 'Room 4' } }]) }).messages).toEqual(user([{ type: 'text', text: 'Note\nRoom 4' }]));
    expect(toEngine({ messages: user([{ type: 'tool_result', tool_use_id: 'a', is_error: true, content: 'down' }]) }).messages)
      .toMatchObject(user([{ type: 'tool_result', content: [{ text: 'Error: ' }, { text: 'down' }] }]));
  });
  it('leaves only the tool that must be called', () => {
    const tools = [{ name: 'a' }, { name: 'b' }];
    expect(toEngine({ messages: user('x'), tools, tool_choice: { type: 'tool', name: 'b' } })).toMatchObject({ tools: [{ name: 'b' }], tool_choice: { type: 'any' }, extra_params: { parallel_tool_calls: false } });
    expect(() => toEngine({ messages: user('x'), tools, tool_choice: { type: 'tool', name: 'c' } })).toThrow("'c'");
  });
  it('refuses what it cannot read', () => {
    for (const block of [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: '' } }, { type: 'image', source: { type: 'file', file_id: 'x' } }]) expect(() => toEngine({ messages: user([block]) })).toThrow();
    for (const messages of [undefined, [], 'x']) expect(() => toEngine({ messages })).toThrow("'messages'");
  });
});

it('goes on after the given beginning, and names the stop sequence', () => {
  const body = { messages: [...user('x'), { role: 'assistant', content: 'It is ' }] };
  const answer = { id: 'chatcmpl-a', content: [{ type: 'text', text: 'It is blue' }], stop_reason: 'end_turn', stop_sequence: '.' };
  expect(fromEngine(answer, body)).toEqual({ id: 'msg_a', content: [{ type: 'text', text: 'blue' }], stop_reason: 'stop_sequence', stop_sequence: '.' });
  expect(fromEngine({ ...answer, stop_sequence: ENDLESS[0] }, body)).toMatchObject({ stop_reason: 'end_turn', stop_sequence: null });
});
