import { expect, it } from 'vitest';
import { settle, toHtml } from '../../src/lib/markdown.ts';

const answer = 'Here is how:\n\n### Steps\n1. **Boil water** in a `kettle`.\n2. **Wait** 3 minutes\n- see [the guide](https://x.test/a)\n\n| Tea | Heat |\n| --- | --- |\n| **Green** | 80 |\n\n```python\nx = 2 ** 3 | 1\n```\nDone.';

it('never shows half-written marks, at any moment of an answer', () => {
  for (let i = 1; i <= answer.length; i++) {
    const page = new DOMParser().parseFromString(toHtml(settle(answer.slice(0, i))), 'text/html');
    page.querySelectorAll('pre').forEach((e) => e.remove());
    expect(page.body.textContent, answer.slice(0, i)).not.toMatch(/\*\*|`|\||\]\(|---|^#/m);
    expect(page.querySelectorAll('h2'), answer.slice(0, i)).toHaveLength(0);
  }
});
it('changes nothing in a finished answer or inside code', () => {
  expect(settle(answer)).toBe(answer);
  expect(settle('```js\nconst a = 2 ** 3')).toBe('```js\nconst a = 2 ** 3');
  expect(settle('It is 2 * 3')).toBe('It is 2 * 3');
});
it('stays fast with a wide table and text after it', () => {
  const table = `${'| a | b | c | d | e | f | g | h | i | j '.repeat(3)}|\n| --- |\n`.repeat(20);
  const began = performance.now();
  for (let i = 0; i < 200; i++) settle(`${table}Then **some text`);
  expect(performance.now() - began).toBeLessThan(200);
});
it('shows bold words from their first letter', () => { expect(toHtml(settle('1. **Bo'))).toContain('<strong>Bo</strong>'); });
