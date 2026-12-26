import { describe, expect, it } from 'vitest';
import { spokenParts } from '../../src/lib/audio.ts';
import { say } from '../../src/lib/formula.ts';
import { settle, toHtml } from '../../src/lib/markdown.ts';

describe('formulas', () => {
  it.each([
    ['\\( \\frac{2}{3} \\times 12 = 8 \\)', 'mfrac'], ['So $x^2$ is', 'msup'], ['is $\\sqrt{2}$.', 'msqrt'], ['- a\n- \\(x_1\\)', 'msub'],
    ['| a |\n|---|\n| $x^2$ |', 'msup'], ['**\\(a_1\\)** and \\(b_2\\)', 'msub'], ['$2x + 3 = 7$', 'math'],
  ])('draws %s', (text, tag) => {
    const html = toHtml(text);
    expect(html).toContain(`<${tag}`);
    expect(html).not.toMatch(/\\frac|\\\(|\$/);
  });
  it.each(['$$\nx = 1\n$$', '\\[\na\n= b\n- c\n\\]', 'Text:\n\\[ x \\]\nmore', '\\begin{align}a &= b \\\\ c &= d\\end{align}', '1. One\n   \\[ x \\]'])(
    'puts %j on its own line', (text) => {
      const html = toHtml(text);
      expect(html).toMatch(/<math[^>]*display="block"/);
      expect(html).not.toMatch(/<h[12]|<ul|\\\[|\$\$/);
    });
  it.each(['It costs $5 and $10.', 'From $5-$10', 'Pay $5, or US$ 6', 'In `$x$` code', '```\n\\(x\\)\n```', 'a \\$x\\$ b', 'C:\\dir\\file', 'cost \\\\(n) x'])(
    'leaves %j alone', (text) => { expect(toHtml(text)).not.toContain('<math'); });
  it('shows a broken formula as it was written, and stays safe', () => {
    expect(toHtml('$\\frac{1$')).toContain('<code>\\frac{1</code>');
    for (const bad of ['$\\text{<img src=x onerror=alert(1)>}$', '$\\frac{<script>$', '$\\href{javascript:alert(1)}{x}$', '$\\includegraphics{https://evil.test/a.png}$',
      '<math style="position:fixed"><mtext><img src=x></mtext></math>', '[$x^2$](https://a.test/$x^2$)']) {
      const page = new DOMParser().parseFromString(toHtml(bad), 'text/html');
      expect(page.querySelector('img, script, [onerror], [href^="javascript"], [style*="position"]')).toBeNull();
    }
  });
  it('never shows a half-written formula', () => {
    const text = 'The sum is \\( \\frac{2}{3} \\) and then\n\n\\[\nx = \\sqrt{4}\n\\]\n\nor $$y^2$$ and $z_1$ for $5.';
    for (let end = 1; end <= text.length; end++) {
      const seen = toHtml(settle(text.slice(0, end))).replace(/<[^>]*>/g, '');
      expect(seen, text.slice(0, end)).not.toMatch(/\\|\$(?!5|$)|frac|sqrt/);
    }
    expect(toHtml(settle(text))).toContain('$5.');
    expect(settle(`\\( ${'word '.repeat(400)}`)).toContain('word');
    expect(settle('It costs $5 and')).toBe('It costs $5 and');
  });
  it('is quick on a long answer', () => {
    const text = 'Then \\(x_1\\) costs $5 and `$`.\n'.repeat(1500);
    const began = performance.now();
    settle(`${text}\\(`);
    settle(`${text}$x`);
    expect(performance.now() - began).toBeLessThan(200);
  });
  it('says formulas in words', () => {
    expect(say('\\frac{2}{3} \\times 12 = 8')).toBe('2 over 3 times 12 equals 8');
    expect(say('\\sqrt{x^2 + 1}')).toBe('the square root of x squared plus 1');
    expect(spokenParts('The answer is \\(x^2 = 4\\).').join(' ')).toMatch(/^The answer is x squared equals 4 ?\.$/);
  });
});
