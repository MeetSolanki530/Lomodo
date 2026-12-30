// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { alike, forTraining, learned, wishes } from '../../bridge/learning.ts';
import { Store } from '../../bridge/store.ts';
import type { Rating } from '../../src/lib/backend/types.ts';

const rated = (more: Partial<Rating>): Rating => ({ id: crypto.randomUUID(), chat: 'c', question: 'Write a mail to the landlord about the broken boiler', answer: 'Dear Ms Hill, the boiler is broken.', good: false, reasons: [], note: '', all: false, created: 1, ...more });
const ask = (content: unknown) => [{ role: 'user', content }];

describe('ratings', () => {
  it('for all answers become wishes, and the newest of two opposites counts', () => {
    expect(wishes([])).toEqual([]);
    expect(wishes([rated({ all: true, reasons: ['short'] }), rated({ all: true, reasons: ['long', 'hard'], note: 'Use kilograms.' }), rated({ reasons: ['hard'], note: 'Only here' }), rated({ good: true, all: true, note: 'x' })]))
      .toEqual(['Answer with more detail than you usually would.', 'Use simple words and short sentences.', 'Use kilograms.']);
    expect(learned([rated({ all: true, note: 'Use kilograms.' })], ask('Hello there'), 800)[0]!.content).toBe('Hello there\n\nMy wishes for this answer:\n- Use kilograms.');
  });
  it('find questions like the new one', () => {
    expect(alike('Write a mail to the landlord about the broken boiler', 'Please write mails to my landlord: the boiler is broken again')).toBeGreaterThan(0.6);
    expect(alike('Write a mail to the landlord about the broken boiler', 'Write a poem about the sea')).toBe(0);
    expect(alike('What is the capital of France?', 'What is the capital of Peru?')).toBeLessThanOrEqual(0.5);
    expect(alike('इंजन में कितना तेल आता है', 'इंजन में कितना तेल लगता है')).toBeGreaterThan(0.5);
    expect(alike('', '')).toBe(0);
  });
  it('come back beside a question like it, and nowhere else', () => {
    const ratings = [rated({ good: true }), rated({ reasons: ['missed'], note: 'Name the flat number.' })];
    const [message] = learned(ratings, ask('Write a mail to my landlord, the boiler is broken'), 800);
    expect(message!.content).toMatch(/^I liked[\s\S]*Dear Ms Hill[\s\S]*new question: Write a mail to my landlord[\s\S]*My wishes for this answer:\n- Name the flat number\.$/);
    expect(learned([rated({ reasons: ['wrong'] })], ask('Write a mail to my landlord, the boiler is broken'), 800)[0]!.content).toMatch(/Check the facts/);
    const other = ask('What is a hash map?');
    expect(learned(ratings, other, 800)).toBe(other);
    // A long good answer has no room.
    expect(learned([rated({ good: true, answer: 'x'.repeat(9000) })], ask('Write a mail to my landlord, the boiler is broken'), 800)[0]!.content).not.toContain('I liked');
    const picture = learned(ratings, ask([{ type: 'image_url' }, { type: 'text', text: 'Write a mail to my landlord, the boiler is broken' }]), 800)[0]!.content as object[];
    expect(picture).toHaveLength(4);
  });
  it('are kept with their chat, can change, and go away with it', () => {
    const store = new Store(':memory:', { folder: '' });
    store.saveChat({ id: 'c', title: 'c', updated: 1, messages: [] });
    const one = rated({});
    store.rate(one);
    store.rate({ ...one, good: true });
    store.rate(rated({ chat: 'gone' }));
    expect(store.ratings()).toMatchObject([{ id: one.id, good: true }]);
    store.saveChat({ id: 'c', title: 'c', updated: 2, messages: [] });
    expect(store.ratings()).toHaveLength(1);
    store.removeChat('c');
    expect(store.ratings()).toEqual([]);
    store.close();
  });
  it('are written for training in the form of KTO', () => {
    expect(forTraining(rated({ good: true }))).toMatchObject({ prompt: [{ role: 'user' }], completion: [{ role: 'assistant' }], label: true });
  });
});
