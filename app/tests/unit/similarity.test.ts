import { expect, it } from 'vitest';
import { compare, linesOf, similarity } from '../../src/lib/similarity.ts';

it('takes one text per line, without empty lines and repeats', () => {
  expect(linesOf(' one \r\n\n two\none\n')).toEqual(['one', 'two']);
  expect(linesOf('')).toEqual([]);
});
it('gives 1 for the same direction, 0 for unrelated and for nothing', () => {
  expect(similarity([3, 4], [6, 8])).toBeCloseTo(1);
  expect(similarity([1, 0], [0, 1])).toBe(0);
  expect(similarity([1, 0], [-2, 0])).toBeCloseTo(-1);
  expect(similarity([0, 0], [1, 1])).toBe(0);
});
it('puts the closest text first', () => {
  const found = compare('q', ['far', 'near'], { vectors: [[1, 0], [0, 1], [0.8, 0.6]], tokens: 5, ms: 2 });
  expect(found.matches).toEqual([{ text: 'near', score: expect.closeTo(0.8) }, { text: 'far', score: 0 }]);
  expect(found).toMatchObject({ question: 'q', numbers: [1, 0], tokens: 5 });
});
