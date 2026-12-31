// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Box, canRun, failure, notInstalled } from '../../bridge/box.ts';
import { packagesIn } from '../../bridge/engine/facts.ts';
import { Programs } from '../../bridge/programs.ts';

/** With the real helper of core/cli and the real Windows. Only the packages, which need the internet, are tested in tests/real. */
const home = mkdtempSync(join(tmpdir(), 'box-'));
const skill = join(home, 'skill');
const saved = new Map<string, Buffer>();
const box = new Box(join(home, 'box'));
const signal = () => AbortSignal.timeout(60_000);
const run = (path: string, more: object = {}, stop = signal()) => box.run({ skill, path, args: [], input: '', given: [], save: (name, data) => { saved.set(name, data); return `D:\\${name}`; }, ...more }, stop);
const put = (name: string, text: string) => writeFileSync(join(skill, 'scripts', name), text);
beforeAll(() => {
  mkdirSync(join(skill, 'scripts'), { recursive: true });
  put('count.mjs', "import { readFileSync } from 'node:fs'; const t = readFileSync(process.argv[2] ?? 0, 'utf8'); console.log(t.trim().split(/\\s+/).length + ' words');");
  put('find.js', "console.log('Line 1: too long'); process.exit(1);");
  put('fail.js', "console.log('started'); console.error('No column price'); process.exit(2);");
  put('needs.js', "require('left-pad');");
  put('make.js', "const f = require('fs'); f.writeFileSync('table.csv', 'a,b'); f.writeFileSync('evil.bat', 'x'); f.writeFileSync('pic.png', Buffer.from([0, 1, 2]));");
  put('wait.js', 'setInterval(() => {}, 1000);');
  put('env.js', "console.log(Object.keys(process.env).filter((n) => /KEY|TOKEN|^APP_/i.test(n)).join() || 'nothing');");
  put('out.js', "const f = require('fs'); for (const p of process.argv.slice(2)) try { f.writeFileSync(p, 'x'); console.log('wrote'); } catch (e) { console.log(e.code); }");
  put('go.ps1', "param($Name) \"Hello $Name\"; [Console]::In.ReadToEnd()");
  put('rules.txt', 'one two');
});
afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 3 }));

describe('the box for programs of skills', () => {
  it('gives a program its text as input and as a file, and gives back what it says', async () => {
    expect(await run('scripts/count.mjs', { input: 'one two three' })).toBe('3 words');
    expect(await run('scripts/count.mjs', { input: 'one two three', args: ['input.txt'] })).toBe('3 words');
    expect(await run('scripts/count.mjs', { args: ['notes.md'], given: [{ name: 'notes.md', text: 'a b c d' }] })).toBe('4 words');
    // As small models do it: the text as an argument, for a program that reads its input
    put('read.js', "console.log(require('fs').readFileSync(0, 'utf8').trim().split(' ').length)");
    expect(await run('scripts/read.js', { args: ['one two three'] })).toBe('3');
    // A file of the skill, and one of the folder of an agent
    expect(await run('scripts/count.mjs', { args: ['scripts/rules.txt'] })).toBe('2 words');
    mkdirSync(join(home, 'main'), { recursive: true });
    writeFileSync(join(home, 'main', 'long.txt'), 'a b c d e');
    expect(await run('scripts/count.mjs', { args: ['long.txt'], folder: join(home, 'main') })).toBe('5 words');
  }, 60_000);
  it('cannot change anything outside, not even its own skill', async () => {
    const outside = join(home, 'outside.txt');
    writeFileSync(outside, 'mine');
    expect(await run('scripts/out.js', { args: [outside, join(home, 'new.txt'), join(skill, 'SKILL.md')] })).toBe('EPERM\nEPERM\nEPERM');
    expect([readFileSync(outside, 'utf8'), existsSync(join(home, 'new.txt')), existsSync(join(skill, 'SKILL.md'))]).toEqual(['mine', false, false]);
  }, 60_000);
  it('keeps the keys of the app from it', async () => {
    process.env.APP_PAGE_KEY = 'secret'; process.env.MY_API_KEY = 'secret';
    try { expect(await run('scripts/env.js')).toBe('nothing'); } finally { delete process.env.APP_PAGE_KEY; delete process.env.MY_API_KEY; }
  }, 60_000);
  it('takes findings for a result, and an error for an error', async () => {
    expect(await run('scripts/find.js')).toBe('Line 1: too long\n\n(It ended with code 1.)');
    await expect(run('scripts/fail.js')).rejects.toThrow('The program ended with code 2.\nNo column price\nBefore that it said:\nstarted');
    await expect(run('scripts/needs.js')).rejects.toThrow('The Node package left-pad is missing.');
    await expect(run('scripts/go.sh')).rejects.toThrow('cannot run here');
  }, 60_000);
  it('saves what a program made, but nothing that could start by itself', async () => {
    const said = await run('scripts/make.js');
    expect(said).toContain('It made table.csv, saved as D:\\table.csv:\na,b');
    expect(said).toContain('It made pic.png, saved as D:\\pic.png');
    expect(said).toContain('evil.bat. A file that can start by itself is not kept.');
    expect([...saved.keys()].sort()).toEqual(['pic.png', 'table.csv']);
  }, 60_000);
  it('runs PowerShell too, and stops when the user does', async () => {
    expect(await run('scripts/go.ps1', { args: ['-Name', 'Asha'], input: 'More' })).toBe('Hello Asha\nMore');
    const control = new AbortController();
    const going = run('scripts/wait.js', {}, control.signal);
    setTimeout(() => control.abort(), 700);
    await expect(going).rejects.toThrow('Stopped.');
  }, 60_000);
  it('refuses names of packages that are something else', async () => {
    for (const name of ['--index-url=http://x', '../x', 'a b', 'git+https://x', 'C:\\x', '']) await expect(box.install('python', [name], signal()), name).rejects.toThrow('not the name of a package');
    await expect(box.install('node', ['@a/b;x'], signal())).rejects.toThrow('not the name');
    await expect(box.install('python', [], signal())).rejects.toThrow('between 1 and 20');
  });
  it('says in plain words why a package could not be installed', () => {
    const first = (kind: 'python' | 'node', said: string) => notInstalled(kind, ['abc'], said).split('\n')[0];
    expect(first('python', 'ERROR: Could not find a version that satisfies the requirement abc (from versions: none)\nERROR: No matching distribution found for abc')).toBe('abc could not be installed. There is no package abc for this version of Python on pypi.org. Its name may be wrong.');
    expect(first('python', "WARNING: Retrying after connection broken by 'NewConnectionError(getaddrinfo failed)'\nERROR: No matching distribution found for abc")).toBe('abc could not be installed. pypi.org could not be reached. Look at the internet connection.');
    expect(first('node', "npm error code E404\nnpm error 404  'abc@*' is not in this registry.")).toContain('There is no package abc');
    expect(first('node', 'npm error code ENOTFOUND')).toContain('npmjs.com could not be reached');
    expect(first('python', 'error: Microsoft Visual C++ 14.0 or greater is required.')).toContain('would have to be built with developer tools');
    expect(first('python', 'OSError: [Errno 28] No space left on device')).toContain('The disk is full.');
    expect(first('python', 'Something odd')).toBe('abc could not be installed.');
  });
  it('names the package that is missing', () => {
    expect(failure("Traceback\nModuleNotFoundError: No module named 'yaml.x'", 1)).toMatch(/^The Python package pyyaml is missing\.\nTraceback/);
    expect(failure("Error: Cannot find module './own.js'", 1)).toMatch(/^The program ended with code 1/);
    expect([canRun('scripts/a.py'), canRun('a/__init__.py'), canRun('a.sh'), canRun('x.exe')]).toEqual([true, false, false, false]);
  });
});

describe('a program that misses a package', () => {
  it('runs again by itself after the install, for the one who asked, and only then', async () => {
    let there = false;
    const fake = { install: async () => { there = true; return 'Installed.'; }, run: async () => { if (!there) throw new Error('The Python package pyyaml is missing.\nTraceback'); return '8412'; } };
    const skills = { use: (name: string) => ({ name, files: [{ path: 'scripts/a.py', bytes: 1, program: true, runs: true }] }), folderOf: () => 'x' };
    const programs = new Programs(fake as never, skills as never);
    const use = (tool: string, input: object, owner: string) => programs.use(tool, input as never, ['s'], { owner, save: () => '' }, signal());
    const run = { program: 's/scripts/a.py' };
    await expect(use('run_skill_program', run, 'one')).rejects.toThrow('pyyaml is missing');
    expect(await use('install_package', { kind: 'python', packages: ['pyyaml'] }, 'two')).toBe('Installed.');
    expect(await use('install_package', { kind: 'python', packages: ['pyyaml'] }, 'one')).toBe('Installed.\n\nThe program ran again, and said:\n8412');
    expect(await use('install_package', { kind: 'python', packages: ['pyyaml'] }, 'one')).toBe('Installed.');
    expect(await use('run_skill_program', { program: 'scripts/a.py' }, 'one')).toBe('8412');
    const bare = new Programs({ run: async () => { throw new Error('No text'); } } as never, skills as never);
    await expect(bare.use('run_skill_program', run, ['s'], { save: () => '' }, signal())).rejects.toThrow('No text\n(The program was given no input and no arguments.)');
    await expect(use('run_skill_program', { program: 's/../../x.py' }, 'one')).rejects.toThrow('These exist: s/scripts/a.py');
  });
});

describe('a PC without Python', () => {
  it('says so, and asks nothing of the internet by itself', async () => {
    writeFileSync(join(skill, 'scripts', 'hi.py'), "print('hi')");
    // The python.exe of Windows that only opens the shop is as good as none.
    const bare = new Box(join(home, 'bare'), undefined, async (name) => (name === 'python' ? [join(home, 'python.exe')] : []));
    await expect(bare.run({ skill, path: 'scripts/hi.py', args: [], input: '', given: [], save: () => '' }, signal())).rejects.toThrow('Python is missing on this PC');
  }, 60_000);
});

/** Loads two small packages: BOX_ONLINE=1 */
describe.skipIf(!process.env.BOX_ONLINE)('packages in the box', () => {
  it('are installed there, and the program that missed them works', async () => {
    writeFileSync(join(skill, 'scripts', 'yam.py'), "import sys, yaml\nprint(yaml.safe_load(sys.stdin.read())['price'])\nprint(yaml.__file__)");
    writeFileSync(join(skill, 'scripts', 'pad.mjs'), "import pad from 'left-pad'; console.log(pad('7', 3, '0'));");
    await expect(run('scripts/yam.py', { input: 'price: 12' })).rejects.toThrow('The Python package pyyaml is missing.');
    expect(await box.install('python', ['pyyaml'], AbortSignal.timeout(200_000))).toContain('pyyaml');
    const [price, place] = (await run('scripts/yam.py', { input: 'price: 12' })).split('\n');
    expect(price).toBe('12');
    expect(place!.toLowerCase()).toContain(join(home, 'box', 'python').toLowerCase());
    expect(await box.install('node', ['left-pad'], AbortSignal.timeout(200_000))).toContain('left-pad');
    expect(await run('scripts/pad.mjs')).toBe('007');
    expect(packagesIn(box.folder)).toMatchObject({ python: [expect.stringMatching(/^pyyaml \d/)], node: [expect.stringMatching(/^left-pad \d/)] });
    // No cache stays.
    expect(readdirSync(join(box.folder, 'temp'))).toEqual([]);
    await box.remove('python', 'pyyaml');
    await box.remove('node', 'left-pad');
    expect(packagesIn(box.folder)).toMatchObject({ python: [], node: [] });
    await expect(box.remove('python', '-r x')).rejects.toThrow('not the name');
    await box.install('python', ['pyyaml'], AbortSignal.timeout(200_000));
    await box.clear();
    expect(packagesIn(box.folder)).toEqual({ python: [], node: [], bytes: 0 });
    await expect(run('scripts/yam.py', { input: 'price: 12' })).rejects.toThrow('The Python package pyyaml is missing.');
    await expect(box.install('python', ['no-such-package-of-lomodo'], AbortSignal.timeout(200_000))).rejects.toThrow('There is no package no-such-package-of-lomodo');
    await expect(box.install('node', ['no-such-package-of-lomodo'], AbortSignal.timeout(200_000))).rejects.toThrow('There is no package no-such-package-of-lomodo');
    // As without internet
    process.env.HTTPS_PROXY = 'http://127.0.0.1:9';
    try {
      await expect(box.install('python', ['pyyaml'], AbortSignal.timeout(200_000))).rejects.toThrow('pypi.org could not be reached');
      await expect(box.install('node', ['left-pad'], AbortSignal.timeout(200_000))).rejects.toThrow('npmjs.com could not be reached');
    } finally { delete process.env.HTTPS_PROXY; }
  }, 400_000);
  it('and on a PC with neither Python nor npm, both are fetched first (19 MB)', async () => {
    const bare = new Box(join(home, 'bare'), undefined, async () => []);
    const go = (path: string, input = '') => bare.run({ skill, path, args: [], input, given: [], save: () => '' }, signal());
    expect(await bare.install('python', ['python'], AbortSignal.timeout(200_000))).toBe('Python is ready for the programs of skills.');
    expect(await go('scripts/hi.py')).toBe('hi');
    await bare.install('python', ['pyyaml'], AbortSignal.timeout(200_000));
    expect(await go('scripts/yam.py', 'price: 12')).toMatch(/^12\n/);
    await bare.install('node', ['left-pad'], AbortSignal.timeout(200_000));
    expect(await go('scripts/pad.mjs')).toBe('007');
  }, 400_000);
});
