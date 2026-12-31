// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkillApi } from '../../bridge/api/skills.ts';
import { briefed } from '../../bridge/briefing.ts';
import { Skills, filesIn, readHead, startOf, withPlaces } from '../../bridge/skills.ts';
import { Store } from '../../bridge/store.ts';
import type { SkillUpload } from '../../src/lib/backend/types.ts';
import { readZip, writeZip } from '../../src/lib/zip.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const upload = (path: string, data: string | Uint8Array): SkillUpload => ({ path, data: Buffer.from(typeof data === 'string' ? bytes(data) : data).toString('base64') });
const main = (name: string, more = '') => `---\nname: ${name}\ndescription: Does ${name}. Use it for ${name}.\n${more}---\n\nFollow ${name}.`;
let home: string;
let store: Store;
let skills: Skills;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'skills-'));
  mkdirSync(join(home, 'own'));
  store = new Store(join(home, 'app.db'), { folder: home });
  skills = new Skills(join(home, 'own'), join(home, 'shared'), store);
});
afterEach(() => { store.close(); rmSync(home, { recursive: true, force: true }); });
const shared = (name: string, text: string) => { mkdirSync(join(home, 'shared', name), { recursive: true }); writeFileSync(join(home, 'shared', name, 'SKILL.md'), text); };

describe('ZIP files', () => {
  it('come back as they were, also when Windows packed them', async () => {
    const files = [{ path: 'a/SKILL.md', data: bytes('Grüße') }, { path: 'a/b.bin', data: new Uint8Array([0, 255, 3]) }];
    expect(await readZip(writeZip(files), { files: 5, bytes: 100 })).toEqual(files);
  });
  it('refuses too many, too large, broken ones, and a wrong size', async () => {
    const zip = writeZip([{ path: 'a', data: bytes('0123456789') }, { path: 'b', data: bytes('0123456789') }]);
    await expect(readZip(zip, { files: 1, bytes: 100 })).rejects.toThrow('2 files');
    await expect(readZip(zip, { files: 5, bytes: 15 })).rejects.toThrow('more than');
    await expect(readZip(bytes('no zip at all, only words'), { files: 5, bytes: 15 })).rejects.toThrow('no ZIP');
    await expect(readZip(zip.slice(20), { files: 5, bytes: 100 })).rejects.toThrow();
  });
});

describe('a chosen folder', () => {
  it('is read with its name, without what belongs to other tools', async () => {
    const folder = join(home, 'Größe & more');
    mkdirSync(join(folder, 'refs'), { recursive: true });
    mkdirSync(join(folder, '.git'));
    writeFileSync(join(folder, 'SKILL.md'), main('sizes'));
    writeFileSync(join(folder, 'refs', 'a.txt'), 'ä');
    writeFileSync(join(folder, '.git', 'config'), 'secret');
    expect(filesIn(folder).map((f) => f.path).sort()).toEqual(['Größe & more/SKILL.md', 'Größe & more/refs/a.txt']);
    expect(await skills.look(filesIn(folder))).toMatchObject({ name: 'sizes', files: [{ path: 'refs/a.txt', bytes: 2 }] });
  });
  it('is not read to its end when it is the wrong one', () => {
    const folder = join(home, 'many');
    mkdirSync(folder);
    for (let i = 0; i < 501; i++) writeFileSync(join(folder, String(i)), '');
    expect(() => filesIn(folder)).toThrow('500 files');
  });
});

describe('the top of a SKILL.md', () => {
  it('reads what people write', () => {
    expect(readHead('---\nname: a-b\ndescription: "Say \\"hi\\": now"\nlicense: MIT\n---\nText')).toMatchObject({ head: { name: 'a-b', description: 'Say "hi": now', license: 'MIT' }, body: 'Text' });
    expect(readHead('---\r\nname: a\r\ndescription: >\r\n  One line\r\n  and two\r\nmetadata:\r\n  author: me\r\n---\r\nText')?.head.description).toBe('One line and two');
    expect(readHead('---\nname: a\ndescription: Use when: a colon is there\n---')?.head.description).toBe('Use when: a colon is there');
    expect(readHead('# No top')).toBeNull();
  });
});

describe('skills', () => {
  it('are made, changed, renamed and deleted, and keep what others wrote on top', async () => {
    skills.save(null, { name: 'short-mail', description: 'Writes a mail: "short".', text: 'Be brief.' });
    expect(skills.all()).toMatchObject([{ name: 'short-mail', description: 'Writes a mail: "short".', text: 'Be brief.', on: true, auto: true, from: 'own', version: 1 }]);
    const draft = await skills.look([upload('SKILL.md', main('table', 'license: MIT\nmetadata:\n  author: me\n'))]);
    skills.add(draft.id, true);
    skills.save('table', { name: 'big-table', description: 'New', text: 'Other' });
    expect(skills.all().map((s) => [s.name, s.licence, s.version])).toEqual([['big-table', 'MIT', 2], ['short-mail', '', 1]]);
    expect(readFileSync(join(home, 'own', 'big-table', 'SKILL.md'), 'utf8')).toContain('  author: me');
    expect(() => skills.save('big-table', { name: 'short-mail', description: 'x', text: 'x' })).toThrow('already');
    expect(() => skills.save(null, { name: 'Bad Name', description: 'x', text: 'x' })).toThrow('small letters');
    skills.remove('big-table');
    expect(skills.all()).toHaveLength(1);
  });
  it('of other programs are off at first, and are never changed', () => {
    shared('meeting', main('meeting'));
    shared('broken', 'no top');
    expect(skills.all().find((s) => s.name === 'meeting')).toMatchObject({ from: 'shared', on: false });
    expect(() => skills.use('meeting')).toThrow('switched off');
    skills.set('meeting', { on: true });
    expect(skills.use('meeting').text).toBe('Follow meeting.');
    expect(() => skills.remove('meeting')).toThrow('other programs');
    expect(() => skills.save('meeting', { name: 'meeting', description: 'x', text: 'x' })).toThrow('your own');
    expect(() => skills.set('broken', { on: true })).toThrow('no description');
  });
  it('from outside are only looked at, until somebody adds them', async () => {
    const zip = writeZip([{ path: 'csv-check/SKILL.md', data: bytes(main('csv-check')) }, { path: 'csv-check/scripts/check.py', data: bytes('print(1)') }, { path: 'csv-check/references/rules.md', data: bytes('Rules') }, { path: '__MACOSX/x', data: bytes('') }]);
    const draft = await skills.look([upload('csv-check.zip', zip)]);
    expect(draft).toMatchObject({ name: 'csv-check', replaces: false, files: [{ path: 'scripts/check.py', program: true }, { path: 'references/rules.md', program: false }] });
    expect(skills.all()).toEqual([]);
    skills.add(draft.id, false);
    expect(skills.all()).toMatchObject([{ name: 'csv-check', on: false }]);
    expect((await skills.look([upload('other/SKILL.md', main('csv-check'))])).replaces).toBe(true);
    const back = await readZip(skills.pack('csv-check'), { files: 9, bytes: 9999 });
    expect(back.map((f) => f.path)).toEqual(['csv-check/SKILL.md', 'csv-check/references/rules.md', 'csv-check/scripts/check.py']);
  });
  it('tell programs from data, and cut a long description cleanly', async () => {
    const draft = await skills.look([upload('SKILL.md', `---\nname: a\ndescription: ${'x'.repeat(1023)} and more\n---\nText`), ...['scripts/run', 'scripts/a.PY', 'scripts/schema.xsd', 'tools/b.ps1', 'notes.md'].map((p) => upload(p, 'x'))]);
    expect(draft.files.filter((f) => f.program).map((f) => f.path)).toEqual(['scripts/run', 'scripts/a.PY', 'tools/b.ps1']);
    expect(draft.description).toHaveLength(1023);
  });
  it('cannot put or read a file outside of their folder', async () => {
    for (const path of ['../evil.md', 'a/../../evil.md', 'C:/evil.md', '/evil.md', 'a/con', 'x:y', '\\\\pc\\share']) {
      await expect(skills.look([upload('SKILL.md', main('a')), upload(path, 'x')]), path).rejects.toThrow('not possible');
    }
    skills.save(null, { name: 'a', description: 'x', text: 'x' });
    writeFileSync(join(home, 'secret.txt'), 'secret');
    expect(() => skills.read('a', '../../secret.txt')).toThrow();
    let linked = true;
    try { symlinkSync(home, join(home, 'own', 'a', 'out'), 'junction'); } catch { linked = false; }
    if (linked) { expect(() => skills.read('a', 'out/secret.txt')).toThrow('outside'); expect(skills.use('a').files).toEqual([]); expect(() => skills.addFile('a', 'out/new.txt', Buffer.from('x'))).toThrow('outside'); }
  });
  it('refuses what is no skill, with the reason', async () => {
    await expect(skills.look([upload('x.zip', writeZip([{ path: 'readme.md', data: bytes('x') }]))])).rejects.toThrow('no SKILL.md');
    await expect(skills.look([upload('a/SKILL.md', main('a')), upload('b/SKILL.md', main('b'))])).rejects.toThrow('several');
    await expect(skills.look([upload('SKILL.md', '---\nname: a\n---\nx')])).rejects.toThrow('no description');
  });
});

describe('programs of a skill', () => {
  const at = 'C:\\Users\\A B\\skills\\x';
  it('names a start that fits the program, and that finds it', () => {
    expect(['scripts/a.py', 'scripts/go.ps1', 'scripts/x.mjs', 'run'].map(startOf)).toEqual(['python scripts/a.py', 'powershell -File scripts/go.ps1', 'node scripts/x.mjs', './run']);
    for (const path of ['scripts/a.py', 'scripts/go.ps1', 'run']) expect(withPlaces(startOf(path), 'C:\\s', [{ path }])).toContain(`C:\\s\\${path.replace('/', '\\')}`);
  });
  const run = (command: string) => withPlaces(command, at, [{ path: 'scripts/a.py' }, { path: 'scripts/go.ps1' }, { path: 'run' }]);
  it('get their whole address, however a model writes the path', () => {
    const a = `${at}\\scripts\\a.py`;
    expect(run('python scripts/a.py --in x.csv')).toBe(`python "${a}" --in x.csv`);
    expect(run('python .\\scripts\\a.py')).toBe(`python "${a}"`);
    expect(run('python "scripts/a.py" "my file.csv"')).toBe(`python "${a}" "my file.csv"`);
    expect(run('cd x; python scripts/a.py|more')).toBe(`cd x; python "${a}"|more`);
  });
  it('are started in a way that Windows allows', () => {
    const go = `"${at}\\scripts\\go.ps1"`;
    for (const typed of ['scripts/go.ps1 -W a', '& ./scripts/go.ps1 -W a']) expect(run(typed)).toBe(`powershell -NoProfile -ExecutionPolicy Bypass -File ${go} -W a`);
    expect(run('powershell.exe -File scripts/go.ps1')).toBe(`powershell.exe -ExecutionPolicy Bypass -File ${go}`);
  });
  it('and nothing else is changed', () => {
    for (const other of ['python other/scripts/a.py', 'python C:\\scripts\\a.py', 'echo scripts/a.pyc', 'Get-ChildItem', 'powershell -Command Get-Date', 'npm run build']) expect(run(other), other).toBe(other);
  });
});

describe('what the model reads', () => {
  beforeEach(() => {
    skills.save(null, { name: 'table', description: 'Makes tables', text: 'Use references/columns.md.' });
    skills.addFile('table', 'references/columns.md', Buffer.from('item, price'));
  });
  const ask = (more: object) => JSON.parse(briefed({ store, skills }, JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], ...more }), 8000));
  it('has the skill and the files it names', () => {
    const { messages, skills: gone } = ask({ skills: ['table'] });
    expect(gone).toBeUndefined();
    expect(messages[0]).toMatchObject({ role: 'system', content: expect.stringMatching(/Use references\/columns\.md\.[\s\S]*item, price/) });
    expect(ask({})).toEqual({ messages: [{ role: 'user', content: 'Hi' }] });
  });
  it('has the programs of its skills as a tool, only where they can run', () => {
    skills.addFile('table', 'scripts/check.py', Buffer.from('print(1)'));
    skills.addFile('table', 'scripts/old.sh', Buffer.from('ls'));
    const names = (asked: { tools?: { function: { name: string } }[] }) => (asked.tools ?? []).map((t) => t.function.name);
    const chat = ask({ skills: ['table'], programs: true });
    expect(names(chat)).toEqual(['run_skill_program', 'install_package']);
    expect(chat.tools[0].function.parameters.properties.program.enum).toEqual(['table/scripts/check.py']);
    expect(chat.messages[0].content).toContain('with the tool run_skill_program: table/scripts/check.py.');
    expect(chat.programs).toBeUndefined();
    const done = ask({ skills: ['table'], programs: 'done' });
    expect([names(done), done.messages[0].content.includes('has run already')]).toEqual([[], true]);
    expect(done.messages.at(-1).content).toContain('Tell the user in plain words what the program said');
    // Other apps get only the text.
    const other = ask({ skills: ['table'] });
    expect([names(other), other.messages[0].content.includes('You cannot run the programs')]).toEqual([[], true]);
    expect(names(ask({ programs: true }))).toEqual([]);
  });
  it('leaves out a long file, and says so', () => {
    skills.addFile('table', 'references/columns.md', Buffer.from('x'.repeat(50_000)));
    expect(ask({ skills: ['table'] }).messages[0].content).toMatch(/columns\.md is too long/);
  });
  it('has the instructions and chosen files of the project', () => {
    store.saveProject({ id: 'p', name: 'Boat', colour: '#8fb4e6', instructions: 'Use litres.', skills: ['table', 'gone'], files: [] });
    store.addProjectFile('p', { name: 'oil.txt', bytes: 9, text: '15W-40' });
    store.addProjectFile('p', { name: 'other.txt', bytes: 9, text: 'Paint' });
    const project = store.projects()[0]!;
    store.saveProject({ ...project, files: project.files.map((f) => ({ ...f, used: f.name === 'oil.txt' })) });
    const { messages } = ask({ project: 'p' });
    expect(messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(messages[0].content).toMatch(/^Use litres\.[\s\S]*<skill name="table">/);
    expect(messages[1].content).toBe('<file name="oil.txt">\n15W-40\n</file>');
    expect(messages[3].content).toBe('Hi\n\nUse litres.\nFollow the skill table: Use references/columns.md.\nGive the finished result, without any comment about the skill or its rules.');
  });
  it('offers only skills that it may choose, and the others when the question speaks of them', () => {
    skills.set('table', { auto: false });
    expect(ask({ choose: 'auto', direct: true }).tools).toBeUndefined();
    // It always knows that they are there.
    expect(ask({ choose: 'names' }).messages[0].content).toContain('table');
    expect(ask({ choose: 'names' }).tools).toBeUndefined();
    expect(ask({ choose: 'all' }).tools[0].function.parameters.properties.name.enum).toContain('table');
    skills.set('table', { auto: true });
    expect(ask({ choose: 'auto' }).tools[0].function).toMatchObject({ name: 'use_skill', parameters: { properties: { name: { enum: ['table'] } } } });
    // One that does not think first gets a way to say that it needs none.
    expect(ask({ choose: 'auto', direct: true }).tools.map((t: { function: { name: string } }) => t.function.name)).toEqual(['answer_directly', 'use_skill']);
    expect(ask({ choose: 'auto', skills: ['table'] }).tools).toBeUndefined();
  });
});

describe('projects', () => {
  const chat = (id: string, project?: string) => ({ id, title: id, updated: 1, messages: [], ...(project ? { project } : {}) });
  it('hold chats, which stay or go with them', () => {
    store.saveProject({ id: 'p', name: 'Boat', colour: '#8fb4e6', instructions: '', skills: [], files: [] });
    store.saveChat({ ...chat('a', 'p'), skills: ['x'] });
    store.saveChat(chat('b'));
    store.moveChat('b', 'p');
    expect(store.chats().map((c) => c.project)).toEqual(['p', 'p']);
    expect(store.chat('a')).toMatchObject({ project: 'p', skills: ['x'] });
    expect(() => store.moveChat('b', 'none')).toThrow('does not exist');
    store.removeProject('p', 'keep');
    expect(store.chats()).toMatchObject([{ id: 'a' }, { id: 'b' }]);
    expect(store.chats()[0]!.project).toBeUndefined();
    // A page that still thinks of the old project does no harm.
    store.saveChat(chat('a', 'p'));
    store.saveProject({ id: 'q', name: 'Q', colour: '#8fb4e6', instructions: '', skills: [], files: [] });
    store.moveChat('a', 'q');
    store.addProjectFile('q', { name: 'x', bytes: 1, text: 'x' });
    store.removeProject('q', 'delete');
    expect(store.chats().map((c) => c.id)).toEqual(['b']);
    expect(store.projectTexts('q')).toEqual([]);
  });
  it('take the newer version of a file, and refuse one without text', () => {
    store.saveProject({ id: 'p', name: 'Boat', colour: '#8fb4e6', instructions: '', skills: [], files: [] });
    store.addProjectFile('p', { name: 'a.txt', bytes: 1, text: 'old' });
    store.addProjectFile('p', { name: 'a.txt', bytes: 1, text: 'new' });
    expect(store.projectTexts('p')).toEqual([{ name: 'a.txt', text: 'new' }]);
    expect(() => store.addProjectFile('p', { name: 'b.txt', bytes: 1, text: ' \n' })).toThrow('no text');
  });
});

describe('skills in requests', () => {
  let api: SkillApi;
  beforeEach(() => { api = new SkillApi(skills, () => 8000); skills.save(null, { name: 'table', description: 'Makes tables', text: 'Make a table.' }); });
  const claude = (list: object[]) => api.apply('/v1/messages', { model: 'm', container: { skills: list }, tools: [{ type: 'code_execution_20250825', name: 'code_execution' }], system: 'Be kind.', messages: [] });
  it('reads those of Anthropic', async () => {
    const body = await claude([{ type: 'custom', skill_id: 'table', version: 'latest' }]);
    expect(body).toMatchObject({ system: [{ text: 'Be kind.' }, { text: expect.stringContaining('Make a table.') }] });
    expect(body).not.toHaveProperty('container');
    expect(body).not.toHaveProperty('tools');
    await expect(claude([{ type: 'anthropic', skill_id: 'pptx' }])).rejects.toThrow('runs at Anthropic');
    await expect(claude([{ type: 'custom', skill_id: 'none' }])).rejects.toThrow('no skill');
    await expect(claude([{ type: 'custom', skill_id: 'table', version: '7' }])).rejects.toThrow('newest version');
    skills.set('table', { on: false });
    await expect(claude([{ type: 'custom', skill_id: 'table' }])).rejects.toThrow('switched off');
  });
  it('reads those of OpenAI, also one that is only sent along', async () => {
    const shell = (list: object[], type = 'container_auto') => api.apply('/v1/responses', { input: 'x', instructions: 'Hi.', tools: [{ type: 'shell', environment: { type, skills: list } }, { type: 'function', name: 'f' }] });
    expect(await shell([{ type: 'skill_reference', skill_id: 'table' }])).toMatchObject({ instructions: expect.stringMatching(/^Hi\.[\s\S]*Make a table\./), tools: [{ name: 'f' }] });
    const data = Buffer.from(writeZip([{ path: 'x/SKILL.md', data: bytes(main('x')) }])).toString('base64');
    expect((await shell([{ type: 'inline', name: 'x', description: 'd', source: { type: 'base64', media_type: 'application/zip', data } }])).instructions).toContain('Follow x.');
    await expect(shell([], 'local')).rejects.toThrow('no shell');
    await expect(shell([{ type: 'inline', name: 'x', source: { type: 'base64', media_type: 'application/zip', data: 'AAAA' } }])).rejects.toThrow('no ZIP');
  });
  it('lets other devices read skills, but never add or delete one', async () => {
    const ask = (method: string, address: string) => { const request = Object.assign(Readable.from([]), { method, url: '/v1/skills/table', headers: {}, socket: { remoteAddress: address } }); let status = 0; const response = { setHeader() {}, writeHead(code: number) { status = code; return response; }, end() {} }; return api.handle(request as never, response as never, new URL('http://x/v1/skills/table'), false).then(() => status); };
    expect(await ask('GET', '192.168.1.20')).toBe(200);
    await expect(ask('DELETE', '192.168.1.20')).rejects.toMatchObject({ status: 403, code: 'only_on_this_pc' });
    await expect(ask('POST', '::ffff:10.0.0.4')).rejects.toMatchObject({ status: 403 });
    expect(skills.all()).toHaveLength(1);
    expect(await ask('DELETE', '::ffff:127.0.0.1')).toBe(200);
  });
  it('reads names in chat completions, and leaves other requests alone', async () => {
    const body = { messages: [{ role: 'system', content: 'Hi.' }] };
    expect(await api.apply('/v1/chat/completions', body)).toBe(body);
    expect(await api.apply('/v1/chat/completions', { ...body, skills: ['table'] })).toMatchObject({ messages: [{ content: expect.stringMatching(/^Hi\.[\s\S]*Make a table/) }] });
  });
});
