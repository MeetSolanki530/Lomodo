// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ownTools, useOwn } from '../../bridge/agents/own.ts';
import { resultsOf, videoAddress } from '../../bridge/agents/search.ts';
import { worked } from '../../bridge/agents/sums.ts';
import { readable } from '../../bridge/agents/web.ts';
import { pinched } from '../../src/lib/agents/graph.ts';
import { FOR_CHATS, callNames, checkedNotes, labelOf, mended, namedIn, partsOf, passagesOf, speaksOfSkill, toolCalled, useOf, wantsAll } from '../../src/lib/tools.ts';

const skills = ['personal-humanizer', 'short-mail', 'table', 'csv-check', 'code-review', 'mail-check'].map((name) => ({ name }));
describe('a skill that is named', () => {
  it.each([
    ['use /personal humanizer skill on this\n\n"sorry"', ['personal-humanizer']], ['use humanizer skill on this', ['personal-humanizer']], ['Personal Humanizer pls: we moved', ['personal-humanizer']], ['can u use personal-humaniser skill', ['personal-humanizer']],
    ['apply the short mail skill to my note', ['short-mail']], ['/table of these prices', ['table']], ['use the table skill', ['table']], ['run code review on this function', ['code-review']], ['use csv check skill and then short mail skill', ['short-mail', 'csv-check']],
  ])('%j', (text, names) => { expect(namedIn(text, skills)).toEqual(names); });
  it.each(['put this in a table', "don't use the personal humanizer, just fix the typos", 'do not use the humanizer skill', 'review my code please', 'what skills do you have?', 'use the mail skill', 'Bitte ohne personal humanizer', 'delete the short-mail skill', 'compare /usr/table and /tmp', ''])('none in %j', (text) => { expect(namedIn(text, skills)).toEqual([]); });
  it('is only opened by the model when the question speaks of it', () => {
    expect([speaksOfSkill('Which skills are on?', skills), speaksOfSkill('make it more human, humanize it', skills), speaksOfSkill('A haiku about a lift', skills)]).toEqual([true, true, false]);
  });
});

describe('names of tools', () => {
  const all = [...FOR_CHATS.map((n) => `own/${n}`), 'http/stock'];
  it('gives each a name that a model can write, also when two are alike', () => {
    expect([...callNames(['own/web_search', 'mcp:a/get events', 'mcp:b/get events', 'http/create_file'])]).toEqual([['web_search', 'own/web_search'], ['get_events', 'mcp:a/get events'], ['get_events_2', 'mcp:b/get events'], ['create_file_2', 'http/create_file']]);
    expect(useOf('mcp:id/a/b')).toEqual({ from: 'mcp:id', name: 'a/b', ask: false });
  });
  it('finds what somebody means with @', () => {
    const tools = all.map((key) => ({ key }));
    expect(['websearch', 'web_search', 'Web', 'youtube', 'stock', 'we', 'nothing'].map((w) => toolCalled(w, tools)?.key)).toEqual(['own/web_search', 'own/web_search', 'own/web_search', 'own/youtube_video', 'http/stock', undefined, undefined]);
    expect([labelOf('own/web_search'), labelOf('mcp:x/list_events')]).toEqual(['Web search', 'list_events']);
  });
});

describe('long texts', () => {
  const story = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} is about gardens and their ${i === 41 ? 'keeper, who was called Ottoline Vance' : 'usual flowers'}. ${'It rained a little. '.repeat(8)}`).join('\n\n');
  it('are cut at the ends of paragraphs and sentences, and nothing is lost', () => {
    const parts = partsOf(story, 700);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(story.trim().replace(/\s+/g, ' '));
    expect(partsOf('x'.repeat(20_000), 500).join('')).toHaveLength(20_000);
    expect(partsOf('', 500)).toEqual([]);
  });
  it('give the passages that fit a question, word for word', () => {
    const found = passagesOf(story, 'Who was the keeper of the garden called?', 600);
    expect(found).toContain('Ottoline Vance');
    expect(found.startsWith('Paragraph 0')).toBe(true);
    expect(found.length).toBeLessThan(story.length / 3);
  });
  it('know a summary from a question', () => {
    expect(['Summarise this video', 'tl;dr', 'sum it up for me', 'What is this page about?', 'Fasse zusammen: eine Zusammenfassung'].map(wantsAll)).toEqual([true, true, true, true, true]);
    expect(['Who started it?', 'When does it open?'].map(wantsAll)).toEqual([false, false]);
  });
  it('lose notes about people and numbers that are not in them', () => {
    const source = 'The bridge was opened in 1932 by Ada Quill. It is 134 metres high.';
    expect(checkedNotes('- The bridge opened in 1932.\n- It was built by Paul Fessler.\n- It is 134 metres high, not 200.\n- It was opened by Ada Quill.\nnothing here', source)).toBe('- The bridge opened in 1932.\n- It was opened by Ada Quill.');
  });
});

describe('sums and dates', () => {
  it('bring a lost percent sign back', () => {
    const sent = (sum: string, question: string) => mended('own/calculate', { sum }, question).sum;
    expect(sent('18.5 * 2349.90 + 77', 'What is 18.5% of 2,349.90 plus 77?')).toBe('18.5% * 2349.90 + 77');
    expect([sent('18.5% * 200', '18.5% of 200'), sent('18.5 / 100 * 200', '18.5% of 200'), sent('118.5 * 2', '18.5% more')]).toEqual(['18.5% * 200', '18.5 / 100 * 200', '118.5 * 2']);
  });
  it('say what is left over', () => {
    expect([worked('(14 * 37 - 9) / 23'), worked('12 * 7'), worked('10 / 4'), worked('1 / 3 / 7'), worked('9 / 3')]).toEqual(['22.1304347826087 (22 whole, and 3 left over)', '84', '2.5 (2 whole, and 2 left over)', '0.0476190476190476', '3']);
  });
  it('count the days until another one', async () => {
    const say = async (until?: string) => (await useOwn('current_time', until ? { until } : {}, '', AbortSignal.timeout(1000))).text;
    const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    expect([await say(day(45)), await say(day(1)), await say(day(-3)), await say(day(0))].map((t) => /(in \d+ days?|\d+ days? ago|today)/.exec(t)?.[0])).toEqual(['in 45 days', 'in 1 day', '3 days ago', 'today']);
    expect(await say()).not.toContain('is in');
    await expect(say('2027-02-30')).rejects.toThrow('no date');
  });
});

describe('pages', () => {
  it('gives the results of a search without its advertisements', () => {
    const one = (link: string, title: string, more = '') => `<div class="result results_links ${more}web-result "><a rel="nofollow" class="result__a" href="${link}">${title}</a><a class="result__snippet" href="x">About &amp; <b>more</b></a></div>`;
    const html = `<div>${one('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fa%3Fb%3D1&amp;rut=1', 'One <b>two</b>')}${one('//duckduckgo.com/l/?uddg=https%3A%2F%2Fad.example', 'Buy', 'result--ad ')}${one('//duckduckgo.com/y.js?ad=1', 'Buy too')}${one('javascript:alert(1)', 'Bad')}</div>`;
    expect(resultsOf(html)).toEqual([{ title: 'One two', url: 'https://example.org/a?b=1', about: 'About & more' }]);
    expect(resultsOf('<html>Please solve the puzzle</html>')).toEqual([]);
  });
  it('knows the address of a video in all its forms', () => {
    const id = 'https://www.youtube.com/watch?v=aircAruvnKk';
    expect(['https://youtu.be/aircAruvnKk?t=20', 'youtube.com/watch?list=x&v=aircAruvnKk', 'https://m.youtube.com/shorts/aircAruvnKk', 'aircAruvnKk'].map(videoAddress)).toEqual([id, id, id, id]);
    expect([videoAddress('https://vimeo.com/1'), videoAddress('')]).toEqual([null, null]);
  });
  it('are read without the data in their marks and the marks of sources', () => {
    expect(readable(`<head><title>T</title></head><table data-x='{"a":"<b>no</b> > x"}'><tr><td>Yes<sup id="c" class="reference"><a href="#n">[1]</a></sup></td></tr></table><p title="a > b">Text</p>`, 'https://a.b/')).toBe('T\n\nYes |\n\nText');
  });
  it('has no tool for chats that is not there', () => { expect(FOR_CHATS.every((name) => ownTools.some((t) => t.name === name))).toBe(true); });
});

it('zooms with two fingers in steps that can be seen, and never jumps', () => {
  expect(pinched(1, -4)).toBeCloseTo(1.042, 2);
  let zoom = 1;
  for (let i = 0; i < 10; i++) zoom = pinched(zoom, -3);
  expect(zoom).toBeGreaterThan(1.3);
  expect([pinched(1, 100), pinched(1, -100), pinched(0.25, 500), pinched(1.6, -500)].map((z) => Number(z.toFixed(2)))).toEqual([0.84, 1.19, 0.25, 1.6]);
});
