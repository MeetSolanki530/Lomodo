import { expect, it } from 'vitest';
import { toHtml } from '../../src/lib/markdown.ts';

const page = (markdown: string) => new DOMParser().parseFromString(toHtml(markdown), 'text/html');

it('lines up numbers in tables on the right', () => {
  const cells = (rows: string, ruler = ':---') => toHtml(`| Item | Price |\n| :--- | ${ruler} |\n${rows}`).match(/<t[hd][^>]*>(Price|[^<]*\d)</g)!.map((c) => /align="right"/.test(c));
  expect(cells('| Tea | 3.20 |\n| Cake | $1,000 |')).toEqual([true, true, true]);
  expect(cells('| Tea | 3.20 |\n| Cake | about 4 |')).toEqual([false, false, false]);
  expect(cells('| Tea | 3.20 |', ':---:')).toEqual([false, false]);
});

it('draws code with its language, colours and a copy button', () => {
  const block = page('Text\n\n```python\n# note\nprint("<b>hi</b>")\n```\n\nEnd').querySelector('.code')!;
  expect(block.querySelector('.head span')!.textContent).toBe('Python');
  expect(block.querySelector('[data-copy]')!.textContent).toBe('Copy code');
  expect(block.querySelector('code')!.textContent).toBe('# note\nprint("<b>hi</b>")');
  expect(block.querySelector('.hljs-comment')!.textContent).toBe('# note');
  expect(block.querySelector('b')).toBeNull();
});

it('keeps code of an unknown language, or without one, as text', () => {
  for (const info of ['', 'nothing"><img src=x onerror=alert(1)>', 'mermaid']) {
    const found = page('```' + info + '\n<script>a</script> $1\n```');
    expect(found.querySelector('code')!.textContent).toBe('<script>a</script> $1');
    expect(found.querySelectorAll('script, img')).toHaveLength(0);
  }
});

it('keeps the number of a list that goes on, and the boxes of tasks', () => {
  expect(page('1. a\n\n```\nx\n```\n\n2. b').querySelectorAll('ol')[1]!.getAttribute('start')).toBe('2');
  expect(page('- [x] done\n- [ ] open').body.textContent).toMatch(/☑ done\s+☐ open/);
});
