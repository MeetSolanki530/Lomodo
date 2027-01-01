// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Service, createService } from '../../bridge/service.ts';
import { Store } from '../../bridge/store.ts';
import { TaskBook } from '../../bridge/tasks/book.ts';
import type { Made } from '../../src/lib/backend/types.ts';

let home: string; let service: Service; let address: string; let jobs: { id: number; page: string; file: string }[]; let close: () => void;
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'keeping-'));
  vi.stubEnv('APP_HOME', home); vi.stubEnv('APP_ENGINES', ''); vi.stubEnv('ENGINE_COMMAND', JSON.stringify([process.execPath, 'none']));
  mkdirSync(join(home, 'data'), { recursive: true });
  const store = new Store(join(home, 'data', 'app.db'), { folder: join(home, 'models') }); store.saveSettings({ ...store.settings(), port: 5480 }); store.close();
  jobs = [];
  service = createService({ onPrint: (job) => { jobs.push(job); writeFileSync(job.file, '%PDF-1.7'); setTimeout(() => service.printed(`${job.id} ${job.page.length > 10 ? 'ok' : 'bad'}`), 5); } });
  const server = createServer((request, response) => { request.url = request.url!.replace(/^\/app/, ''); void service.handle(request, response); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => { server.closeAllConnections(); server.close(); };
});
afterEach(() => { close(); service.close(); vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const call = async (name: string, ...args: unknown[]) => { const answer = await fetch(`${address}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const { result, error } = await answer.json() as { result: unknown; error?: { message: string } }; if (error) throw new Error(error.message); return result; };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

it('starts again after it was closed in the middle of a task', async () => {
  const began = Date.now() - 60_000;
  const base = { name: 'News', model: 'A', runs: [], notes: [], tokensIn: 0, tokensOut: 0, output: '', tries: 1 };
  service.close();
  const book = new TaskBook(join(home, 'data', 'app.db'));
  book.saveRun({ ...base, id: 'r1', task: 't1', due: began, began, ended: null, state: 'running' });
  book.close();
  // Here the app could never be started again.
  service = createService({});
  const after = new TaskBook(join(home, 'data', 'app.db'));
  expect(after.runs()).toMatchObject([{ id: 'r1', state: 'asks', why: 'Lomodo was closed before this was done.' }]);
  after.close();
});

describe('the service of the library', () => {
  it('keeps an artifact with what came with the question, and gives it back', async () => {
    const one = { name: 'Trip.html', text: '<h1>One</h1>', chat: 'c1', model: 'Alpha', prompt: 'Plan a trip', given: [{ name: 'a.txt', text: 'Skye' }], images: [`data:image/png;base64,${PNG}`, 'https://example.com/x.png'] };
    await call('keepArtifact', one);
    await call('keepArtifact', { ...one, text: '<h1>Two</h1>', mine: true });
    const [made, ...others] = await call('library', {}) as Made[];
    expect(others).toEqual([]);
    expect(made).toMatchObject({ kind: 'artifact', model: 'Alpha', prompt: 'Plan a trip', chat: 'c1', files: [{ type: 'text/html', by: 'Alpha' }, { type: 'text/html', mine: true, at: expect.any(Number) }], inputs: [{ name: 'a.txt', type: 'text/plain' }, { type: 'image/png' }] });
    expect(await Promise.all([...made!.files, made!.inputs[0]!].map((f) => call('madeText', made!.id, f.path)))).toEqual(['<h1>One</h1>', '<h1>Two</h1>', 'Skye']);
    // A picture is shown by its address, but a page of a model never is: there it would run with the rights of the app.
    const get = (path: string) => fetch(`${address}/app/made/${made!.id}/${path}`);
    expect(await call('madeById', made!.id)).toMatchObject({ id: made!.id });
    expect(await call('madeById', 'none')).toBeNull();
    const picture = await get(made!.inputs[1]!.path);
    expect([picture.status, picture.headers.get('content-type'), Buffer.from(await picture.arrayBuffer()).toString('base64')]).toEqual([200, 'image/png', PNG]);
    expect(await Promise.all([made!.files[0]!.path, made!.inputs[0]!.path, '../data/app.db', 'x/app.db'].map(async (p) => (await get(p)).ok))).toEqual([false, false, false, false]);
    await expect(call('madeText', made!.id, '../data/app.db')).rejects.toThrow('no longer in the library');
    await expect(call('madeText', made!.id, made!.inputs[1]!.path)).rejects.toThrow('n’t a text file');
    // Its small picture shows the newest version, and nothing in it runs.
    const small = await fetch(`${address}/app/thumb/${made!.id}?2`);
    expect([small.status, await small.text()]).toEqual([200, '<h1>Two</h1>']);
    expect(small.headers.get('content-security-policy')).toMatch(/^sandbox; default-src 'none'; script-src 'none';/);
    expect((await fetch(`${address}/app/thumb/nobody`)).status).toBe(404);
    expect([await call('library', { look: 'page' }), await call('library', { look: 'table' })].map((l) => (l as Made[]).length)).toEqual([1, 0]);
    await call('starMade', made!.id, true);
    expect(await call('library', { star: true })).toHaveLength(1);
    await call('removeMade', [made!.id]);
    expect([await call('library', {}), readdirSync(join(home, 'library'))]).toEqual([[], []]);
  });
  it('makes a PDF from a locked page, and saves other files as they are', async () => {
    expect(await call('printFile', '../../My trip.html', '<h1>Trip</h1>')).toBe(join(home, 'data', 'My trip.pdf'));
    expect(jobs).toMatchObject([{ id: 1, file: join(home, 'data', 'My trip.pdf') }]);
    const page = await fetch(address + jobs[0]!.page);
    expect([page.status, (await page.text()).includes('<h1>Trip</h1>'), page.headers.get('content-security-policy')!.startsWith('sandbox')]).toEqual([200, true, true]);
    // A second one gets another name, and never replaces the first.
    expect(await call('printFile', 'My trip.md', 'x')).toBe(join(home, 'data', 'My trip (2).pdf'));
    const word = await call('saveFile', 'con.docx', Buffer.from([0x50, 0x4b, 0, 255]).toString('base64'), 'base64') as string;
    expect([word, [...readFileSync(word)]]).toEqual([join(home, 'data', 'con-file.docx'), [0x50, 0x4b, 0, 255]]);
    expect(existsSync(await call('saveFile', 'run.exe', 'x') as string)).toBe(true);
    expect(readdirSync(join(home, 'data')).some((f) => f.endsWith('.exe'))).toBe(false);
  });
});
