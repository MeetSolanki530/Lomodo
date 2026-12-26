import { expect, it } from 'vitest';
import { bestOf, questionFrom, sharesOf } from '../../src/lib/decisions.ts';

const words = { yes: 'Yes', no: 'No' };

it('makes a question only when nothing is missing', () => {
  expect(questionFrom('noul', ' Is it? ', '')).toEqual({ type: 'noul', instructions: 'Is it?' });
  expect(questionFrom('choice', 'Who?', 'a\n\n b \na')).toEqual({ type: 'choice', instructions: 'Who?', criteria: { a: null, b: null } });
  expect(questionFrom('score', 'How?', 'low\nhigh')).toEqual({ type: 'score', instructions: 'How?', criteria: ['low', 'high'] });
  const many = Array.from({ length: 11 }, (_, i) => i).join('\n');
  expect(questionFrom('choice', 'Who?', many)).not.toBeNull();
  for (const [kind, asked, answers] of [['noul', ' ', ''], ['choice', 'Who?', 'a'], ['score', 'How?', many]] as const) expect(questionFrom(kind, asked, answers)).toBeNull();
});

it('lists the answers: the likely ones first, but a scale in its own order', () => {
  expect(sharesOf({ type: 'noul', noul: 0.25 }, words)).toEqual([{ name: 'Yes', share: 0.25 }, { name: 'No', share: 0.75 }]);
  expect(sharesOf({ type: 'choice', probabilities: { a: 0.2, b: 0.8 } }, words).map((s) => s.name)).toEqual(['b', 'a']);
  const scale = sharesOf({ type: 'score', legend: { 0: 'low', 1: 'high' }, probabilities: { 0: 0.4, 1: 0.6 } }, words);
  expect([scale.map((s) => s.name), bestOf(scale).name]).toEqual([['low', 'high'], 'high']);
});
