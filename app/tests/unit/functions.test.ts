import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkCode, runFunction } from '../../bridge/agents/code.ts';
import { checkCodeTool } from '../../bridge/agents/check.ts';
import { Box } from '../../bridge/box.ts';
import { functionsIn, packagesIn, packagesNow, signatureOf, valuesIn } from '../../src/lib/agents/functions.ts';
import type { CodeTool } from '../../src/lib/backend/agents.ts';

const tool = (language: CodeTool['language'], name: string, code: string, more: Partial<CodeTool> = {}): CodeTool => { const t = { id: 'x', name, description: 'd', language, code, packages: [], values: [], ...more }; return { ...t, values: valuesIn(t) }; };
const brief = (language: CodeTool['language'], code: string, name: string) => signatureOf(language, code, name)?.values.map((v) => `${v.name}:${v.type}${v.required ? '' : '?'}`).join(' ');

describe('what a function takes', () => {
  it('is read from Python', () => {
    const code = `import json\n\ndef _hidden(a): pass\n\n@cache\ndef add_tax(price: float, percent: int = 18, note="a, (b", *, whole: bool = False, **rest) -> str:\n    def inner(x): return x\n    return ""\n\nasync def wait(\n    place,  # the town, in English\n    days=3,\n):\n    pass\nclass A:\n    def method(self): pass\n`;
    expect(functionsIn('python', code)).toEqual(['add_tax', 'wait']);
    expect(brief('python', code, 'add_tax')).toBe('price:number percent:number? note:string? whole:boolean?');
    expect(brief('python', code, 'wait')).toBe('place:string days:number?');
    expect(signatureOf('python', code, 'gone')).toBeNull();
    expect(signatureOf('python', 'def open_end(a, b', 'open_end')).toBeNull();
  });
  it('is read from JavaScript, one by one or as an object', () => {
    const code = `import fs from 'node:fs';\nexport async function findParcel(number, fast = true) {}\r\nconst sum = (a = 1, b = 2) => a + b;\nfunction report({ town, days = 3, title = 'a, b' }) {\n  function inner(q) {}\n}\n`;
    expect(functionsIn('node', code)).toEqual(['findParcel', 'sum', 'report']);
    expect([brief('node', code, 'findParcel'), brief('node', code, 'sum'), brief('node', code, 'report')]).toEqual(['number:string fast:boolean?', 'a:number? b:number?', 'town:string days:number? title:string?']);
    expect([signatureOf('node', code, 'report')!.whole, signatureOf('node', code, 'sum')!.whole]).toEqual([true, false]);
  });
  it('keeps what a person wrote when the code changes', () => {
    const before = tool('python', 'f', 'def f(a, b: int): pass');
    const known = { ...before, values: [{ ...before.values[0]!, about: 'The town', type: 'number' as const }, before.values[1]!], code: 'def f(a, c=True): pass' };
    expect(valuesIn(known, before.values)).toEqual([{ name: 'a', type: 'number', about: 'The town', required: true }, { name: 'c', type: 'boolean', about: '', required: false }]);
  });
  it('is not upset by comments, nor lost while somebody types', () => {
    expect(brief('python', "def w(\n    city,  # the user's town (in English\n    days=1,\n):\n    pass", 'w')).toBe('city:string days:number?');
    expect(brief('node', "// it's a (test\nfunction w(city /* the user's ( */, days = 1) { // don't\n}", 'w')).toBe('city:string days:number?');
    expect(functionsIn('python', '# def old(): pass\ndef new(): pass')).toEqual(['new']);
    const known = tool('python', 'weather', 'def weather(city): pass');
    known.values[0]!.about = 'The town';
    let now = known;
    for (const code of ['def weather(city,', 'def weather(city, unit="', 'def weather(city, unit="C"): pass']) { const next = { ...now, code }; next.values = valuesIn(next, now.values); now = next; }
    expect(now.values).toMatchObject([{ name: 'city', about: 'The town' }, { name: 'unit', required: false }]);
  });
  it('is checked before it is saved, and says what to do', () => {
    const fails = (t: CodeTool, others: { id: string; name: string; description: string }[] = []) => { try { checkCodeTool(t, others); return ''; } catch (e) { return (e as Error).message; } };
    expect(fails(tool('python', 'f', 'def f(): pass'))).toBe('');
    expect(fails(tool('python', 'g', 'def f(): pass'))).toContain('It has: f.');
    expect(fails(tool('python', 'f', 'print(1)'))).toContain('def f(');
    expect(fails(tool('node', 'f', 'function f(a {'))).toContain('not closed');
    expect(fails(tool('python', 'f', 'def f(): pass', { description: ' ' }))).toContain('Describe what it does');
    expect(fails(tool('python', 'f', 'def f(): pass'), [{ id: 'y', name: 'F', description: '' }])).toContain('already called');
  });
});

it('reads the packages from the imports, and leaves what a person changed', () => {
  expect(packagesIn('python', 'import os, json as j, pandas as pd\nfrom PIL import Image\nfrom . import x\nfrom bs4.element import Tag\ndef f():\n    import requests  # late\n    return "import numpy"')).toEqual(['pandas', 'pillow', 'beautifulsoup4', 'requests']);
  expect(packagesIn('node', "import fs from 'fs';\nimport { marked } from 'marked';\nimport 'node:path';\nimport x from './x.js';\nconst d = require('dayjs/plugin/utc'), { a } = await import('@scope/pack/sub');\nconst s = 'from here';")).toEqual(['marked', 'dayjs', '@scope/pack']);
  expect(packagesNow(['pandas==3.0', 'lxml', 'requests'], ['pandas', 'requests'], ['pandas', 'pillow'])).toEqual(['pandas==3.0', 'lxml', 'pillow']);
});
it('gets its packages again when they are gone, once', async () => {
  const asked: string[] = [];
  let there = false;
  const box = { run: async () => { asked.push('run'); if (!there) throw new Error('The Python package requests is missing.\n'); return 'ok'; }, install: async (kind: string, names: string[]) => { asked.push(`${kind} ${names}`); there = true; return ''; } };
  const t = tool('python', 'f', 'import requests\ndef f(): pass', { packages: ['requests'] });
  expect(await runFunction(box, t, {}, () => '', AbortSignal.timeout(5000))).toBe('ok');
  expect(asked).toEqual(['run', 'python requests', 'run']);
  there = false;
  await expect(runFunction(box, { ...t, packages: [] , language: 'node', code: 'function f() {}' }, {}, () => '', AbortSignal.timeout(5000))).rejects.toThrow('is missing');
});

// The helper is there after a build of the Rust part (APP_DECODER).
describe.runIf(process.env.APP_DECODER)('running in the real box', () => {
  const home = mkdtempSync(join(tmpdir(), 'functions-'));
  const box = new Box(join(home, 'box'), process.env.APP_DECODER);
  const files: string[] = [];
  const use = (t: CodeTool, input: Record<string, unknown>) => runFunction(box, t, input, (name) => { files.push(name); return name; }, AbortSignal.timeout(60_000));
  afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  it('calls Python with the values by their names', async () => {
    const t = tool('python', 'add_tax', 'import sys\ndef add_tax(price: float, percent: float = 18, town="Goa"):\n    """Adds a tax"""\n    print("looked up", town)\n    return {"sum": price * (1 + percent / 100), "town": town}');
    expect(await use(t, { price: '100', town: 'पुणे "x"\n', extra: 1 })).toBe('looked up पुणे "x"\n\n{"sum": 118.0, "town": "पुणे \\"x\\"\\n"}');
    await expect(use(t, {})).rejects.toThrow('The value price is missing.');
    const till = tool('python', 'till', 'def till(coins: list, lined: bool = False):\n    return f"{sum(coins)} {lined}"');
    expect(await Promise.all([{ coins: '[1, 2, 5]', lined: 'no' }, { coins: '1, 2, 5', lined: 'Yes' }, { coins: [1, 2] }].map((given) => use(till, given)))).toEqual(['8 False', '8 True', '3 False']);
    expect(await use(tool('python', 'wait', 'async def wait(): return "done"'), {})).toBe('done');
    await expect(use(tool('python', 'bad', 'def bad(a):\n    return 1 / 0'), { a: 1 })).rejects.toThrow('The program ended with code 1.\nZeroDivisionError: division by zero (line 2 of the code)');
    expect(await use(tool('python', 'save', 'def save():\n    open("plan.txt", "w").write("Tea")'), {})).toContain('It made plan.txt');
    expect(files).toEqual(['plan.txt']);
  }, 90_000);
  it('calls JavaScript, also with one object, and with require', async () => {
    const add = tool('node', 'add', 'export function add(a, b = 2) { return a + b; }');
    expect(await use(add, { a: 40 })).toBe('42');
    // The person said that it is a number, and the model wrote it as a text.
    expect(await use({ ...add, values: [{ ...add.values[0]!, type: 'number' }, add.values[1]!] }, { a: '40' })).toBe('42');
    expect(await use(tool('node', 'trip', "const os = require('node:os');\nconst trip = async ({ town, days = 3 }) => ({ town, days, os: typeof os.cpus });\nmodule.exports = { trip };"), { town: 'Pune' })).toBe('{"town":"Pune","days":3,"os":"function"}');
    expect(await use(tool('node', 'own', "#!/usr/bin/env node\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nexport const own = () => require('node:path').sep;"), {})).toBe('\\');
    await expect(use(tool('node', 'bad', 'function bad() {\n  throw new Error("No such town");\n}'), {})).rejects.toThrow('The program ended with code 1.\nError: No such town (line 2 of the code)');
    await expect(use(tool('python', 'need', 'import not_there_at_all\ndef need(): pass'), {})).rejects.toThrow('The Python package not_there_at_all is missing.');
  }, 60_000);
  it('reads code without running it, and names the line of a mistake', async () => {
    const look = (language: CodeTool['language'], code: string) => checkCode(box, language, code, AbortSignal.timeout(30_000));
    expect(await Promise.all([look('python', 'def f(a):\n    return a\n'), look('python', 'raise SystemExit(1)'), look('python', ''), look('node', 'throw new Error("x");\nexport const f = (a) => a;')])).toEqual([null, null, null, null]);
    expect(await look('python', 'def f(a):\n    b = a\n      return b')).toEqual({ line: 3, message: 'unexpected indent' });
    expect(await look('python', 'def f(a):\nreturn a')).toMatchObject({ line: 2, message: expect.stringContaining('expected an indented block') });
    expect(await look('python', 'def f(a):\n\tif a:\n        return a')).toMatchObject({ line: 3, message: expect.stringContaining('tabs') });
    expect(await look('node', 'function f(a) {\n  return a +;\n}')).toEqual({ line: 2, message: "Unexpected token ';'" });
  }, 60_000);
  it('cannot change a file outside of the box', async () => {
    const at = join(home, 'outside.txt').replaceAll('\\', '/');
    await expect(use(tool('python', 'write', `def write():\n    open("${at}", "w").write("x")`), {})).rejects.toThrow('PermissionError');
    await expect(use(tool('node', 'write', `function write() { require('node:fs').writeFileSync('${at}', 'x'); }`), {})).rejects.toThrow(/EPERM|EACCES/);
  }, 60_000);
});
