import { expect, it } from 'vitest';
import { checkCharacter, shortFrom } from '../../bridge/characters.ts';
import { CHARACTERS, SKILLS } from '../../src/lib/samples.ts';
import { strings } from '../../src/lib/strings.ts';

it('has examples of skills that the app accepts', () => {
  for (const { name, description, text, ask } of SKILLS) {
    expect(name).toMatch(/^[a-z][a-z0-9-]{1,63}$/);
    expect([description.length > 40, description.length < 300, text.length > 100, text.length < 2000, ask.length > 10]).toEqual([true, true, true, true, true]);
  }
  expect(new Set(SKILLS.map((s) => s.name)).size).toBe(SKILLS.length);
});
it('has examples of characters that the app accepts', () => {
  for (const one of CHARACTERS) expect(() => checkCharacter({ ...one, id: 'x', short: shortFrom(one.name, []) }, [])).not.toThrow();
});

it('describes everything on cards in one line of about the same length', () => {
  const all = [...Object.values(strings.suggest.models), ...Object.values(strings.agents.starts)].map(([, about]) => about!).concat(SKILLS.map((s) => s.about), CHARACTERS.map((c) => c.about));
  expect(all.length).toBeGreaterThan(20);
  expect(all.filter((about) => about.length < 30 || about.length > 37)).toEqual([]);
});
