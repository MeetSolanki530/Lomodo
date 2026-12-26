// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ENDLESS, ResponseEvents, callsTool, chatRequest, customCalls, customNames, inTwoSteps, responsesRequest } from '../../bridge/api/openai.ts';

const f = (name: string) => ({ type: 'function', name });
const nested = (name: string) => ({ type: 'function', function: { name } });
const format = { type: 'json_schema', json_schema: { schema: {} } };

describe('requests in the form of OpenAI', () => {
  it('leaves no room for thoughts when thinking is off', () => {
    expect([{ chat_template_kwargs: { enable_thinking: false } }, { reasoning_effort: 'none' }, { reasoning_effort: 'low' }, {}].map((b) => chatRequest(b).thinking_budget_tokens)).toEqual([0, 0, undefined, undefined]);
    expect(responsesRequest({ input: 'x', reasoning: { effort: 'none' } })).toMatchObject({ input: 'x', chat_template_kwargs: { enable_thinking: false }, thinking_budget_tokens: 0 });
    expect(responsesRequest({ input: 'x', reasoning: { effort: 'high' } })).toEqual({ input: 'x', reasoning: { effort: 'high' }, chat_template_kwargs: { enable_thinking: true } });
    expect(responsesRequest({ input: 'x' })).toEqual({ input: 'x' });
  });
  it('chooses tools in the words of each API', () => {
    // The engine would call any of them.
    const one = { tool_choice: 'required', parallel_tool_calls: false, stop: ENDLESS };
    expect(chatRequest({ tool_choice: 'required', stop: 'END' }).stop).toEqual(['END', ...ENDLESS]);
    expect(responsesRequest({ input: 'x', tools: [f('a'), f('b')], tool_choice: f('a') })).toEqual({ input: 'x', tools: [f('a')], ...one });
    expect(chatRequest({ tools: [nested('a'), nested('b')], tool_choice: nested('b') })).toEqual({ tools: [nested('b')], ...one });
    expect(() => chatRequest({ tools: [nested('a')], tool_choice: nested('b') })).toThrow("'b' in tool_choice");
    expect(responsesRequest({ input: 'x', tools: [f('a')], tool_choice: 'required' }).tool_choice).toBe('required');
    expect(responsesRequest({ input: 'x', tools: [f('a'), f('b')], tool_choice: { type: 'allowed_tools', mode: 'required', tools: [f('b')] } })).toEqual({ input: 'x', tools: [f('b')], tool_choice: 'required', stop: ENDLESS });
    expect(chatRequest({ tools: [nested('a'), nested('b')], tool_choice: { type: 'allowed_tools', allowed_tools: { mode: 'auto', tools: [nested('b')] } } })).toEqual({ tools: [nested('b')], tool_choice: 'auto' });
    for (const tools of [[f('c')], []]) expect(() => responsesRequest({ input: 'x', tools: [f('a')], tool_choice: { type: 'allowed_tools', tools } })).toThrow();
  });
  it('sends no tools when none may be called', () => {
    expect(chatRequest({ x: 1, tools: [nested('a')], tool_choice: 'none', parallel_tool_calls: true })).toEqual({ x: 1 });
    expect(responsesRequest({ input: 'x', tools: [f('a')], tool_choice: 'none' })).toEqual({ input: 'x' });
  });
  it('reads earlier turns in every form', () => {
    const { input } = responsesRequest({ input: [{ role: 'assistant', content: 'Hi' }, { role: 'user', content: 'x' }, { type: 'reasoning', summary: [] }, { type: 'custom_tool_call', call_id: '1', name: 'run', input: 'a "b"' }, { type: 'custom_tool_call_output', call_id: '1', output: 'ok' }] });
    expect(input).toEqual([{ type: 'message', role: 'assistant', content: 'Hi' }, { role: 'user', content: 'x' }, { type: 'function_call', call_id: '1', name: 'run', arguments: '{"input":"a \\"b\\""}' }, { type: 'function_call_output', call_id: '1', output: 'ok' }]);
  });
  it('asks twice only for a schema together with tools', () => {
    const body = { tools: [nested('a')], response_format: format, x: 1 };
    expect(inTwoSteps('/v1/chat/completions', body)).toEqual({ withTools: { tools: body.tools, x: 1 }, withSchema: { ...body, tool_choice: 'none' } });
    expect(inTwoSteps('/v1/responses', { tools: [f('a')], text: { format: { type: 'json_object' } } })?.withTools).toEqual({ tools: [f('a')] });
    expect(inTwoSteps('/v1/messages', { tools: [{ name: 'a' }], extra_params: { response_format: format, y: 1 } })).toMatchObject({ withTools: { extra_params: { y: 1 } }, withSchema: { extra_params: { response_format: format, tool_choice: 'none' } } });
    for (const other of [{ ...body, tools: [] }, { ...body, tool_choice: 'none' }, { ...body, response_format: { type: 'text' } }, { tools: body.tools }]) expect(inTwoSteps('/v1/chat/completions', other)).toBeNull();
    expect(['"tool_calls":[{', '"type": "function_call"', '"type":"tool_use"', '"tool_calls":[]', String.raw`"content":"\"type\":\"tool_use\""`].map(callsTool)).toEqual([true, true, true, false, false]);
  });
});

describe('custom tools, which take plain text', () => {
  const body = { input: 'x', tools: [{ type: 'custom', name: 'run', description: 'Runs code.', format: { type: 'grammar', syntax: 'lark', definition: 'start: WORD' } }, f('a')], tool_choice: { type: 'custom', name: 'run' } };
  const names = customNames(body);
  const call = { type: 'function_call', id: 'fc_1', call_id: 'c1', name: 'run', arguments: '{"input":"print(1)"}' };
  const custom = { type: 'custom_tool_call', id: 'fc_1', call_id: 'c1', name: 'run', input: 'print(1)' };
  it('reach the model as functions', () => {
    const sent = responsesRequest(body) as { tools: { type: string; description: string }[]; tool_choice: object };
    expect(sent.tools.map((t) => t.type)).toEqual(['function']);
    expect(sent.tools[0]!.description).toContain('start: WORD');
    expect(sent.tool_choice).toBe('required');
  });
  it('come back as custom calls, whole and streamed', () => {
    const other = { ...call, name: 'a' };
    expect(customCalls({ output: [call, other] }, names).output).toEqual([custom, other]);
    const events = new ResponseEvents(names);
    const seen = [{ type: 'response.created', response: { output: [] } }, { type: 'response.output_item.added', output_index: 0, item: { ...call, arguments: '' } }, { type: 'response.function_call_arguments.delta', item_id: 'fc_1', delta: '{"in' },
      { type: 'response.function_call_arguments.done', item_id: 'fc_1', output_index: 0, arguments: call.arguments }, { type: 'response.output_item.done', item: call }, { type: 'response.completed', response: { output: [call] } }, { error: { code: 500, message: 'broke' } }].flatMap((e) => events.next(e));
    expect(seen.map((e) => e.sequence_number)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(seen[1]).toMatchObject({ item: { ...custom, input: '' } });
    expect(seen.slice(2, 4)).toMatchObject([{ type: 'response.custom_tool_call_input.delta', delta: 'print(1)', item_id: 'fc_1' }, { type: 'response.custom_tool_call_input.done', input: 'print(1)', output_index: 0 }]);
    expect(seen.slice(4)).toMatchObject([{ item: custom }, { response: { output: [custom] } }, { type: 'error', message: 'broke' }]);
  });
});
