import { expect, it } from 'vitest';
import { groups } from '../../src/lib/endpoints.ts';
import { example, languages } from '../../src/lib/examples.ts';
import { strings } from '../../src/lib/strings.ts';

const calls = groups.flatMap((g) => g.endpoints);

it('gives a full example for every language and call', () => {
  for (const language of languages) for (const { id, path } of calls) {
    if (id === 'realtime') continue;
    const code = example(language, id, 'http://127.0.0.1:8080', 'sk-1', 'my-model');
    // The packages of Anthropic and TypeSafe add /v1 themselves.
    expect(code).toContain(language !== 'curl' && /^\/(messages|systemone)/.test(path) ? '"http://127.0.0.1:8080"' : 'http://127.0.0.1:8080/v1');
    expect(code).toContain('sk-1');
    expect(code).not.toMatch(/undefined|:id/);
    if (language === 'curl') expect(code).toContain(path.replace(':id', 'my-model'));
    if (!['models', 'upload', 'files'].includes(id)) expect(code).toContain('my-model');
  }
});

it('explains every call and field', () => {
  for (const { id, fields } of calls) expect(Object.keys(strings.api.calls[id].fields), id).toEqual(expect.arrayContaining(Object.keys(fields).map((f) => f.replace('*', ''))));
});
