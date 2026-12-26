import { expect, it } from 'vitest';
import { example, languages, paths } from '../../src/lib/examples.ts';

it('gives a full example for every language and call', () => {
  for (const language of languages) for (const endpoint of ['chat', 'responses', 'models', 'speech', 'transcription', 'embeddings'] as const) {
    const code = example(language, endpoint, 'http://127.0.0.1:8080/v1', 'sk-1', 'my-model');
    expect(code).toContain('http://127.0.0.1:8080/v1');
    expect(code).toContain('sk-1');
    expect(code).not.toContain('undefined');
    if (language === 'curl') expect(code).toContain(paths[endpoint]);
    if (endpoint !== 'models') expect(code).toContain('my-model');
  }
});
