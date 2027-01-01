import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { artifactsOf, bodyOf, formatsOf, lookOf, nameFor, pageOf, plainName, rowsOf, svgAddress, wantsNet, wholeIn } from '../../src/lib/artifacts.ts';
import type { Message } from '../../src/lib/backend/types.ts';
import { wordFile } from '../../src/lib/word.ts';
import { readZip } from '../../src/lib/zip.ts';
import { brokenPart, edited } from '../../src/lib/edit.ts';
import { newestOnly } from '../../src/lib/backend/sse.ts';
import { blocksOf } from '../../src/lib/markdown.ts';
import { partFrom, replaced, wishFor } from '../../src/lib/rewrite.ts';

const says = (id: string, made?: Message['made']): Message => ({ id, role: 'assistant', text: '', ...(made ? { made } : {}) });
const inside = async (html: string) => {
  const files = await readZip(wordFile(html), { files: 20, bytes: 1e7 });
  const xml = Object.fromEntries(files.map((f) => [f.path, new TextDecoder().decode(f.data)]));
  // Word refuses a file with one wrong mark.
  for (const [path, text] of Object.entries(xml)) expect(new DOMParser().parseFromString(text, 'application/xml').querySelector('parsererror')?.textContent, path).toBeUndefined();
  return xml;
};
const lines = (xml: string) => [...new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('w:p')].map((p) => [...p.getElementsByTagName('*')].filter((e) => e.localName === 't').map((t) => t.textContent).join(''));

describe('artifacts', () => {
  it('makes the same name the next version, in the order of the chat', () => {
    const all = artifactsOf([says('1', [{ name: 'Trip.html', text: 'a' }]), says('2'), says('3', [{ name: 'trip.HTML', text: 'b' }, { name: 'list.csv', text: 'c' }])]);
    expect(all).toEqual([{ name: 'Trip.html', versions: [{ text: 'a', message: '1' }, { text: 'b', message: '3' }] }, { name: 'list.csv', versions: [{ text: 'c', message: '3' }] }]);
  });
  it('knows how each file is shown', () => {
    expect(['a.html', 'B.HTM', 'a.md', 'a.svg', 'a.csv', 'a.txt', 'a.py', 'name'].map(lookOf)).toEqual(['page', 'page', 'words', 'picture', 'table', 'plain', 'code', 'code']);
    expect([plainName('my.trip.html'), plainName('.html')]).toEqual(['my.trip', 'file']);
  });
  it('offers the forms that make sense, and PDF only where it can be made', () => {
    expect(formatsOf('a.md', '# x', true)).toEqual(['own', 'docx', 'pdf', 'html']);
    expect(formatsOf('a.md', '# x', false)).toEqual(['own', 'docx', 'html']);
    expect(formatsOf('a.html', '<h1>Report</h1>', true)).toEqual(['own', 'pdf', 'docx']);
    // A game would be dead in Word.
    expect(formatsOf('a.html', '<canvas></canvas><script>1</script>', true)).toEqual(['own', 'pdf']);
    expect(formatsOf('a.svg', '<svg/>', false)).toEqual(['own', 'png']);
    expect(formatsOf('a.py', 'x', true)).toEqual(['own']);
  });
  it('sees what a page wants from the internet, and not its links', () => {
    for (const html of ['<script src="https://cdn.x/a.js"></script>', "<img alt='' src='//x/y.png'>", '<link rel=stylesheet href="https://fonts.x/css">', '<style>@import url(https://x/a.css)</style>', '<div style="background:url(\'https://x/a.png\')">', '<script type=module>import a from "https://esm.sh/a"</script>']) expect(wantsNet(html), html).toBe(true);
    for (const html of ['<a href="https://example.com">x</a>', '<img src="data:image/png;base64,AA">', '<p>Visit https://example.com</p>', '<svg xmlns="http://www.w3.org/2000/svg"/>']) expect(wantsNet(html), html).toBe(false);
  });
  it('reads tables with quotes, other marks, and lines inside a field', () => {
    expect(rowsOf('a,b\n"x, y","say ""hi"""\r\n"two\nlines",2\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', '2']]);
    expect(rowsOf('\ufeffname;price\nTee;1,50')).toEqual([['name', 'price'], ['Tee', '1,50']]);
    expect(rowsOf('a\tb\n1\t2\n\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(rowsOf('one\ntwo')).toEqual([['one'], ['two']]);
    expect(rowsOf('')).toEqual([]);
  });
  it('makes a page without anything that runs', () => {
    const md = pageOf('a.md', '# Hi\n\n<script>alert(1)</script><img src=x onerror=alert(1)>\n\n```js\nlet a = 1;\n```\n\n| a | b |\n|---|---|\n| x | 2 |');
    const page = new DOMParser().parseFromString(md, 'text/html');
    expect(page.querySelectorAll('script, button, [onerror], body img')).toHaveLength(0);
    expect([page.title, page.querySelector('h1')!.textContent, page.querySelector('pre')!.textContent!.trim(), page.querySelectorAll('td').length]).toEqual(['a', 'Hi', 'let a = 1;', 2]);
    expect(pageOf('a".csv', 'x,y\n<b>1</b>,2')).toContain('<td>&lt;b&gt;1&lt;/b&gt;</td><td align="right">2</td>');
    expect(bodyOf('a.svg', '<svg><script>1</script></svg>')).toMatch(/^<img alt="a" src="data:image\/svg\+xml/);
    expect(decodeURIComponent(svgAddress('<svg width="1"/>'))).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="1"/>');
  });
  it('gives pages the letters of all languages, and leaves the rest as it was', () => {
    expect(pageOf('a.html', '<!doctype html><html lang="gu"><head><title>x</title></head>')).toBe('<!doctype html><html lang="gu"><head><meta charset="utf-8"><title>x</title></head>');
    expect(pageOf('a.html', '<!DOCTYPE html>\n<h1>હેલો</h1>')).toBe('<!DOCTYPE html>\n<meta charset="utf-8"><h1>હેલો</h1>');
    expect(pageOf('a.html', '<head><meta charset=utf-8></head>')).toBe('<head><meta charset=utf-8></head>');
    expect(pageOf('a.html', '<h1>x</h1>')).toBe('<meta charset="utf-8"><h1>x</h1>');
  });
  it('names a page after its title', () => {
    expect(nameFor('<title>Snake: the/game</title>', 'html')).toBe('Snake the game.html');
    expect([nameFor('<p>x</p>', 'html'), nameFor('<svg/>', 'svg')]).toEqual(['page.html', 'drawing.svg']);
  });
});

describe('Word files', () => {
  it('keep headings, looks, links and quotes', async () => {
    const xml = await inside(bodyOf('a.md', '# Trip & <more>\n\nSome **bold**, *soft*, ~~gone~~ and `code` with a [link](https://example.com/?a=1&b=2).\n\n> A quote\n\n---\n\nEnd'));
    const text = xml['word/document.xml']!;
    expect(lines(text).filter(Boolean)).toEqual(['Trip & ', 'Some bold, soft, gone and code with a link.', 'A quote', 'End']);
    expect(text).toContain('<w:pStyle w:val="Heading1"/>');
    for (const look of ['<w:b/>', '<w:i/>', '<w:strike/>', 'Consolas', '<w:pStyle w:val="Quote"/>', '<w:hyperlink r:id="link1">']) expect(text).toContain(look);
    expect(xml['word/_rels/document.xml.rels']).toContain('Target="https://example.com/?a=1&amp;b=2" TargetMode="External"');
  });
  it('keep lists in lists, and begin each numbered list where it should', async () => {
    const xml = await inside(bodyOf('a.md', '1. One\n   - Dot\n     more\n2. Two\n\nText\n\n5. Five\n6. Six'));
    const marks = [...xml['word/document.xml']!.matchAll(/<w:ilvl w:val="(\d)"\/><w:numId w:val="(\d+)"/g)].map(([, level, id]) => `${level}/${id}`);
    expect(marks).toEqual(['0/2', '1/1', '0/2', '0/3', '0/3']);
    expect(xml['word/numbering.xml']).toMatch(/w:numId="3"><w:abstractNumId w:val="1"\/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="5"/);
  });
  it('keep tables, also those with joined cells and missing ones', async () => {
    const one = (await inside(bodyOf('a.csv', 'name,price\nTea,1.50\nBread')))['word/document.xml']!;
    expect([one.match(/<w:tr>/g)!.length, one.match(/<w:tc>/g)!.length, one.includes('<w:jc w:val="right"/>')]).toEqual([3, 6, true]);
    const two = (await inside('<table><tr><th colspan="2">Both</th></tr><tr><td>a</td><td><ul><li>b</li></ul></td></tr><tr><td></td></tr></table>'))['word/document.xml']!;
    expect(two).toContain('<w:gridSpan w:val="2"/>');
    // Each cell ends with a paragraph, or Word calls the file broken.
    expect(two).not.toMatch(/<\/w:tcPr><\/w:tc>/);
  });
  it('keep code with its lines, formulas, and every script', async () => {
    const md = '```py\nif a:\n    b = "<x>"\n```\n\n$$\\frac{a}{b} + x^2$$\n\nનમસ્તે દુનિયા\n\nمرحبا بالعالم';
    const text = (await inside(bodyOf('a.md', md)))['word/document.xml']!;
    expect(text).toContain('if a:</w:t></w:r><w:r><w:br/></w:r>');
    expect(text).toContain('    b = &quot;&lt;x&gt;&quot;');
    expect(text).toMatch(/<m:f><m:num>.*a.*<\/m:num><m:den>.*b/);
    expect(text).toContain('<m:sSup>');
    expect(text).toContain('નમસ્તે દુનિયા');
    expect(text).toMatch(/<w:bidi\/><\/w:pPr><w:r><w:rPr><w:rtl\/>/);
  });
  it('take nothing along that runs, and never break', async () => {
    const text = (await inside('<head><title>t</title><style>p{}</style></head><script>bad()</script><p>Fine\u0001<a href="javascript:bad()">here</a></p><iframe src=x></iframe>'))['word/document.xml']!;
    expect(lines(text).filter(Boolean)).toEqual(['Finehere']);
    expect(text).not.toMatch(/bad|hyperlink/);
    expect((await inside(''))['word/document.xml']).toContain('<w:body><w:p/>');
    expect(lines((await inside(`${'<div>'.repeat(3000)}deep${'</div>'.repeat(3000)}`))['word/document.xml']!).join('')).toBe('deep');
  });
});

describe('the tool that edits a file', () => {
  const page = '<style>\n  h1 { color: black; }\n</style>\n<h1>Crust</h1>\n<p>Open</p>\n<p>Open</p>';
  it('swaps exactly one passage', () => {
    expect(edited(page, 'color: black', 'color: blue')).toEqual({ text: page.replace('black', 'blue') });
    expect(edited(page, '<h1>Crust</h1>\n', '')).toEqual({ text: page.replace('<h1>Crust</h1>\n', '') });
    // Signs with a meaning elsewhere are only letters here.
    expect(edited('a $1 (b) a.c', '$1 (b)', '$& $2')).toEqual({ text: 'a $& $2 a.c' });
  });
  it('forgives other spaces and line ends, but nothing else', () => {
    expect(edited(page, 'h1 {color: black; }'.replace('{', '{ '), 'h1 { color: red; }')).toEqual({ text: page.replace('black', 'red') });
    expect(edited(page, '</style> <h1>Crust</h1>', '</style>')).toEqual({ text: page.replace('\n<h1>Crust</h1>', '') });
    expect(edited(page, 'h1 { colour: black; }', 'x')).toMatchObject({ problem: expect.stringContaining('not in the file') });
  });
  it('changes nothing when it is not clear what is meant', () => {
    expect(edited(page, '<p>Open</p>', 'x')).toMatchObject({ problem: expect.stringContaining('2 times') });
    expect(edited(page, '<p>Open</p>', '<p>Shut</p>', true)).toEqual({ text: page.replaceAll('Open', 'Shut') });
    expect([edited(page, ' \n', ' '), edited(page, 'Crust', 'Crust')].every((e) => 'problem' in e)).toBe(true);
    // Without an old passage it comes at the end: as a paragraph of its own, a line of its own, or inside the page.
    expect(edited('# Plan\n\nEnjoy.\n', '', 'good', false, 'plan.md')).toEqual({ text: '# Plan\n\nEnjoy.\n\ngood\n' });
    expect(edited('# Plan\n\nEnjoy.\n', '', 'Enjoy.\n\ngood', false, 'plan.md')).toEqual({ text: '# Plan\n\nEnjoy.\n\ngood\n' });
    expect(edited('a,1\n', '', 'b,2', false, 'x.csv')).toEqual({ text: 'a,1\nb,2\n' });
    expect(edited('<html><body><p>A</p>\n</body>\n</html>\n', '', '<p>B</p>', false, 'a.html')).toEqual({ text: '<html><body><p>A</p>\n<p>B</p>\n</body>\n</html>\n' });
    expect(edited('# Plan\n', '', '# Plan\n\ngood', false, 'plan.md')).toEqual({ text: '# Plan\n\ngood\n' });
  });
});

describe('changing an artifact', () => {
  const doc = '# Plan\n\nFirst part,\nin two lines.\n\n- a\n- b\n\n```py\nx = 1\n\ny = 2\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nEnd';
  it('finds the parts of a document at their place', () => {
    const blocks = blocksOf(doc);
    expect(blocks.map((b) => b.text.trim().split('\n')[0])).toEqual(['# Plan', 'First part,', '- a', '```py', '| a | b |', 'End']);
    for (const { text, start, end } of blocks) expect(doc.slice(start, end)).toBe(text);
    expect(replaced(doc, blocks[1]!, 'Short.')).toBe(doc.replace('First part,\nin two lines.', 'Short.'));
    // What cannot be told apart is one part, and nothing gets lost.
    for (const odd of ['a [x][1]\n\n[1]: https://example.com', 'a\r\n\r\nb']) expect(blocksOf(odd)).toEqual([{ text: odd, start: 0, end: odd.length }]);
  });
  it('asks the model only for the marked part, in few words', () => {
    const text = `${'a'.repeat(5000)}\n\nMIDDLE\n\n${'b'.repeat(5000)}`;
    const start = text.indexOf('MIDDLE');
    expect(wishFor('a.md', text, { start, end: start + 6 }, ' Make it shorter. ')).toBe('<file name="text">\nMIDDLE\n</file>\n\nRewrite this text: Make it shorter. Answer with only the rewritten text.');
    expect(wishFor('a.html', '<h1>x</h1>', { start: 0, end: 10 }, 'blue')).toBe('<file name="text">\n<h1>x</h1>\n</file>\n\nRewrite this web page: blue. Keep it one whole file. Answer with only the rewritten web page.');
    expect(wishFor('a.py', 'x = 1\ny = 2', { start: 0, end: 5 }, 'use 3')).toContain('Rewrite this part of a code: use 3.');
  });
  it('finds a whole page or drawing that was only written into an answer', () => {
    const answer = 'Here it is:\n\n```svg\n<svg width="9"><g/></svg>\n```\n\nAnd a page:\n\n```html\n<!doctype html><h1>x</h1>\n```\n\nDone.';
    expect(wholeIn(answer)).toEqual({ text: '<!doctype html><h1>x</h1>', ending: 'html' });
    expect(wholeIn('```svg\n<svg><g/></svg>\n```')).toEqual({ text: '<svg><g/></svg>', ending: 'svg' });
    for (const none of ['```html\n<p>only a line</p>\n```', '```svg\n<svg><g/>', '```html\n<!doctype html><h1>cut of', 'Use <svg></svg> for it', '```js\nlet a;\n```']) expect(wholeIn(none), none).toBeNull();
  });
  it('takes the marks of small models off the answer, and keeps the lines around the part', () => {
    expect(partFrom('New words.', 'Old words.\n\n')).toBe('New words.\n\n');
    expect(partFrom('```html\n<h1>x</h1>\n```', '<h1>y</h1>\n')).toBe('<h1>x</h1>\n');
    expect(partFrom('Here is the new file:\n\n```\na,b\n```\n', 'a,c')).toBe('a,b');
    expect(partFrom('<file name="a.md">\nNew\n</file>', 'Old')).toBe('New');
    // A block of code stays one.
    expect(partFrom('```py\nx = 2\n```', '```py\nx = 1\n```\n')).toBe('```py\nx = 2\n```\n');
    expect([partFrom('  \n', 'x'), partFrom('```\n\n```', 'x')]).toEqual([null, null]);
  });
  it('gives the model only the newest version', () => {
    const all: Message[] = [says('1', [{ name: 'a.md', text: 'one' }, { name: 'b.md', text: 'B' }]), says('2', [{ name: 'A.md', text: 'two' }, { name: 'a.md', text: 'three', mine: true }]), says('3')];
    const sent = newestOnly(all);
    expect(sent.map((m) => m.made?.map((f) => f.text))).toEqual([['B'], ['three'], undefined]);
    expect(sent.map((m) => m.text)).toEqual(['(Here I made a.md. It was changed later.)', '', '']);
    // The chat itself keeps all of them.
    expect(artifactsOf(all)[0]!.versions.map((v) => [v.text, v.mine ?? false])).toEqual([['one', false], ['two', false], ['three', true]]);
    expect(newestOnly([says('1')])).toEqual([says('1')]);
  });
});

// For a look with the real Word: WORD_OUT=<folder> npx vitest run tests/unit/artifacts.test.ts, then tests/real/word.ps1 <folder>
it.runIf(process.env.WORD_OUT)('writes Word files for the real Word', () => {
  const DOC = '# Trip to Skye\n\nFor **two** people, *in May*, with a [link](https://example.com/?a=1&b=2) and `code`.\n\n## What to take\n\n1. Boots\n   - dry ones\n   - old ones\n2. Map\n\n5. Later\n6. Last\n\n> Take less.\n\n| Thing | Price |\n|---|--:|\n| Boots | 90 |\n| Map | 12 |\n\n```py\nif wet:\n    stay("home")\n```\n\n$$\\sqrt{x^2 + \\frac{a_1}{b}}$$\n\nબૂટ અને નકશો, नमस्ते दुनिया, مرحبا بالعالم\n\n---\n\nEnd';
  const out = process.env.WORD_OUT!;
  writeFileSync(join(out, 'document.docx'), wordFile(bodyOf('a.md', DOC)));
  writeFileSync(join(out, 'table.docx'), wordFile(bodyOf('a.csv', 'name,price\n"Tea, green",1.50\nBread')));
  writeFileSync(join(out, 'page.docx'), wordFile('<!doctype html><title>x</title><style>p{}</style><header><h1>Offer</h1></header><section><p>Dear <b>Asha</b>,<br>thank you.</p><table><tr><th colspan="2">Both</th></tr><tr><td>a</td><td><ul><li>b</li></ul></td></tr></table></section>'));
  writeFileSync(join(out, 'empty.docx'), wordFile(''));
});

describe('a change that would ruin a document', () => {
  const leaflet = `# Diwali sale\n\nWelcome to [Shop].\n\n${Array.from({ length: 12 }, (_, i) => `| Spice ${i} | ${10 + i} percent |`).join('\n')}\n\nSee you at [Shop].\n`;
  it('is refused when it holds pieces of the call', () => {
    for (const now of ['name="diwali_sale_leaflet.md"', '<parameter=old": Welcome\\n\\n', 'Hello</parameter></tool_call>']) {
      expect(edited(leaflet, leaflet, now)).toEqual({ problem: expect.stringContaining('pieces of a tool call') });
      expect(edited(leaflet, '', now)).toHaveProperty('problem');
      expect(brokenPart(now)).not.toBe('');
    }
    // A page about such things may have them.
    expect(brokenPart('<function name="a">', 'It explains <function name="b">')).toBe('');
    expect(brokenPart('The name = "Kestrel" stands on the boat.')).toBe('');
  });
  it('is refused when nearly all of it would go, and not when a part goes', () => {
    expect(edited(leaflet, leaflet, 'Meera Masala')).toEqual({ problem: expect.stringContaining('nearly the whole file') });
    expect(edited(leaflet, 'See you at [Shop].\n', '')).toEqual({ text: leaflet.replace('See you at [Shop].\n', '') });
    expect(edited(leaflet, leaflet, leaflet.replaceAll('[Shop]', 'Meera Masala'))).toEqual({ text: leaflet.replaceAll('[Shop]', 'Meera Masala') });
  });
  it('tells how to change every place, and reads line ends that are written as letters', () => {
    expect(edited(leaflet, '[Shop]', 'Meera')).toEqual({ problem: expect.stringContaining('set all to true') });
    expect(edited(leaflet, '[Shop]', 'Meera', true)).toEqual({ text: leaflet.replaceAll('[Shop]', 'Meera') });
    expect(edited('# A\n\nOne.\n', 'One.', 'One.\\n\\nTwo.')).toEqual({ text: '# A\n\nOne.\n\nTwo.\n' });
  });
});
