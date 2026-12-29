import { describe, expect, it } from 'vitest';
import { example } from '../../src/lib/examples.ts';
import { bodyFor, broken, said, sampleSchema, sampleTools, setup, withFiles } from '../../src/lib/playground.ts';

const base = { ...setup(), model: 'alpha', stream: false };
const picture = 'data:image/png;base64,AAAA';
const talk = [said('Where is 7?', { images: [picture] }), said('', { role: 'assistant', calls: [{ name: 'track_parcel', input: '{"number":"7"}', result: 'In Leeds' }] }), said('Thanks')];

describe('requests of the playground', () => {
  it('leaves out everything that was not chosen', () => {
    expect(bodyFor({ ...base, form: 'chat' }, [said('Hi')])).toEqual({ id: 'chat', body: { model: 'alpha', messages: [{ role: 'user', content: 'Hi' }] } });
    expect(bodyFor(base, [said('Hi')])).toEqual({ id: 'responses', body: { model: 'alpha', input: 'Hi' } });
    expect(bodyFor({ ...base, form: 'messages' }, [said('Hi')])).toEqual({ id: 'messages', body: { model: 'alpha', max_tokens: 2000, messages: [{ role: 'user', content: 'Hi' }] } });
  });

  it('says the same in the words of each maker', () => {
    const all = { ...base, instructions: 'Be brief.', effort: 'off', schema: sampleSchema, temperature: 0, longest: 50, stream: true, tools: sampleTools, mustUse: true };
    expect(bodyFor({ ...all, form: 'chat' }, [said('Hi')]).body).toMatchObject({ messages: [{ role: 'system', content: 'Be brief.' }, {}], chat_template_kwargs: { enable_thinking: false }, max_tokens: 50, temperature: 0, stream: true, response_format: { type: 'json_schema', json_schema: { name: 'answer' } }, tools: [{ type: 'function', function: { name: 'track_parcel' } }], tool_choice: 'required' });
    expect(bodyFor(all, [said('Hi')]).body).toMatchObject({ instructions: 'Be brief.', reasoning: { effort: 'none' }, max_output_tokens: 50, text: { format: { name: 'answer' } }, tools: [{ type: 'function', name: 'track_parcel' }], tool_choice: 'required' });
    const { body } = bodyFor({ ...all, form: 'messages', effort: 'on' }, [said('Hi')]);
    expect(body).toMatchObject({ system: 'Be brief.', thinking: { type: 'enabled' }, max_tokens: 50, output_config: { format: { type: 'json_schema' } }, tools: [{ name: 'track_parcel', input_schema: { required: ['number'] } }], tool_choice: { type: 'any' } });
    expect((body.tools as object[])[0]).not.toHaveProperty('parameters');
  });

  it('carries pictures and the results of functions along', () => {
    expect((bodyFor({ ...base, form: 'chat' }, talk).body.messages as unknown[])).toEqual([
      { role: 'user', content: [{ type: 'image_url', image_url: { url: picture } }, { type: 'text', text: 'Where is 7?' }] },
      { role: 'assistant', content: '', tool_calls: [{ id: 'call_2_1', type: 'function', function: { name: 'track_parcel', arguments: '{"number":"7"}' } }] },
      { role: 'tool', tool_call_id: 'call_2_1', content: 'In Leeds' }, { role: 'user', content: 'Thanks' },
    ]);
    expect((bodyFor(base, talk).body.input as unknown[]).slice(1, 3)).toEqual([{ type: 'function_call', call_id: 'call_2_1', name: 'track_parcel', arguments: '{"number":"7"}' }, { type: 'function_call_output', call_id: 'call_2_1', output: 'In Leeds' }]);
    expect((bodyFor({ ...base, form: 'messages' }, talk).body.messages as { content: unknown }[]).slice(0, 3).map((m) => m.content)).toEqual([
      [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }, { type: 'text', text: 'Where is 7?' }],
      [{ type: 'tool_use', id: 'call_2_1', name: 'track_parcel', input: { number: '7' } }], [{ type: 'tool_result', tool_use_id: 'call_2_1', content: 'In Leeds' }],
    ]);
  });

  it('shows code that opens the files, and finds broken JSON', () => {
    const { id, body } = bodyFor({ ...base, form: 'chat' }, withFiles(talk.slice(0, 1), 'chat'));
    const python = example('Python', id as 'chat', 'http://x', 'k', '', body);
    expect(python).toContain('open("picture.jpg", "rb")');
    expect(python).toContain('f"data:image/jpeg;base64,{picture}"');
    expect(example('JavaScript', id as 'chat', 'http://x', 'k', '', body)).toContain('`data:image/jpeg;base64,${picture}`');
    expect(example('curl', id as 'chat', 'http://x', 'k', '', body)).toContain('.Replace("PICTURE", $picture)');
    expect([broken(base), broken({ schema: '{', tools: null }), broken({ schema: null, tools: '{}' })]).toEqual([null, 'schema', 'tools']);
  });
});
