import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { accents, brandOf, contrast, isOwn, shadesOf } from '../../src/lib/accent.ts';

it('makes any picked colour readable, and leaves a good one as it is', () => {
  for (const picked of ['#ffffff', '#000000', '#ffe600', '#00ff00', '#101040', '#ff0000', '#8080ff', '#c2571a']) {
    const { light, lightHover, dark, darkHover } = shadesOf(picked);
    for (const shade of [light, lightHover, dark, darkHover]) expect(isOwn(shade), shade).toBe(true);
    expect(Math.min(contrast(light, '#ffffff'), contrast(lightHover, '#ffffff')), `${picked} light`).toBeGreaterThanOrEqual(5.9);
    expect(Math.min(contrast(dark, '#292b29'), contrast(darkHover, '#292b29')), `${picked} dark`).toBeGreaterThanOrEqual(5.9);
  }
  expect(shadesOf('#6b3fa0').light).toBe('#6b3fa0');
  expect(['green', '#12', '#12345g', '#a1B2c3'].map(isOwn)).toEqual([false, false, false, true]);
});

it('knows the same shades as the page, for the icons of the window', () => {
  const css = readFileSync('src/styles/base.css', 'utf8');
  for (const name of accents) {
    const tone = new RegExp(`data-accent='${name}'\\]\\[data-theme='dark'\\] \\{ --tone: (#\\w+)`).exec(css)?.[1];
    expect(brandOf(name), name).toBe(brandOf(tone!));
  }
  expect([brandOf('green'), brandOf('unknown')]).toEqual(['#164e35', '#164e35']);
});
