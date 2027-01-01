// @vitest-environment node
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HEADER, newPageKey, takeKey, withKey } from '../../bridge/door.ts';
import { chosenAtInstall, progressLine, servePage } from '../../bridge/main.ts';
import { type Build, buildFor, builds } from '../../bridge/engine/builds.ts';
import { Setup, removeOld } from '../../bridge/engine/setup.ts';
import type { EngineSetup } from '../../src/lib/backend/types.ts';
import { startHub } from '../fixtures/hub.ts';

let home: string;
const closers: (() => unknown)[] = [];
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'app-setup-')); });
afterEach(() => { closers.splice(0).forEach((close) => close()); rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

/** A real zip file with one text file in it. */
function zip(name: string) {
  writeFileSync(join(home, name), `I am ${name}`);
  execFileSync(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-a', '-cf', `${name}.zip`, name], { cwd: home });
  return readFileSync(join(home, `${name}.zip`));
}
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');

describe('engine setup', () => {
  it.each([['621.47, 8.6', 'new'], ['580.10, 7.5\n600, 9.0', 'new'], ['621.47, 6.1', 'old'], ['560.94, 8.9', 'old'], ['472.12, 7.5', 'cpu'], ['', 'cpu'], ['[N/A], x', 'cpu']] as const)(
    'for card %j takes the %s build', (card, name) => { expect(buildFor(card)).toBe(builds[name]); });

  it('downloads, checks, unpacks, adds the runtime files, and does it only once', async () => {
    const [a, b] = [zip('llama-server.exe'), zip('cuda.dll')];
    const hub = await startHub('x/y', [{ path: 'a.zip', data: a }, { path: 'b.zip', data: b }]);
    closers.push(hub.close);
    const build: Build = { name: 'b1-test', files: [{ folder: 'llama', name: 'a.zip', bytes: a.length, sha256: sha256(a) }, { folder: 'cudart', name: 'b.zip', bytes: b.length, sha256: sha256(b) }] };
    mkdirSync(join(home, 'runtime'));
    writeFileSync(join(home, 'runtime', 'vcruntime140.dll'), 'runtime');
    const seen: (EngineSetup | undefined)[] = [];
    const engine = join(home, 'engine');
    mkdirSync(engine);
    const setup = new Setup(engine, (p) => seen.push(p), `${hub.url}/release/`, async () => build, join(home, 'runtime'));
    await Promise.all([setup.start(), setup.start()]);
    expect(seen.at(0)).toMatchObject({ state: 'downloading', done: 0, total: a.length + b.length });
    expect(seen.at(-2)).toMatchObject({ state: 'unpacking' });
    expect(seen.at(-1)).toBeUndefined();
    expect(readdirSync(engine)).toEqual(['b1-test']);
    expect(readdirSync(join(setup.root, 'llama')).sort()).toEqual(['llama-server.exe', 'vcruntime140.dll']);
    expect(readFileSync(join(setup.root, 'cudart', 'cuda.dll'), 'utf8')).toBe('I am cuda.dll');
    const before = hub.requests.length;
    await setup.start();
    expect(hub.requests.length).toBe(before);
  });

  it('uses the engine that came with the installer, without the internet', async () => {
    const data = zip('llama-server.exe');
    mkdirSync(join(home, 'packed'));
    writeFileSync(join(home, 'packed', 'a.zip'), data);
    const seen: (EngineSetup | undefined)[] = [];
    const engine = join(home, 'engine');
    const build = { name: 'b1', files: [{ folder: 'llama', name: 'a.zip', bytes: data.length, sha256: sha256(data) }] };
    const setup = new Setup(engine, (p) => seen.push(p), 'http://127.0.0.1:9/', async () => build, '', join(home, 'packed'));
    expect(await setup.missing()).toBe('b1');
    await setup.start();
    expect(await setup.missing()).toBe('');
    expect(seen.map((p) => p?.state)).toEqual(['unpacking', 'unpacking', 'unpacking', undefined]);
    expect(readdirSync(engine)).toEqual(['b1']);
    expect(readFileSync(join(engine, 'b1', 'llama', 'llama-server.exe'), 'utf8')).toBe('I am llama-server.exe');
    expect(existsSync(join(home, 'packed', 'a.zip'))).toBe(true);
  });

  it('adds a part that is new in this version, and leaves the rest alone', async () => {
    const data = zip('tool.exe');
    const engine = join(home, 'engine');
    mkdirSync(join(engine, 'b1', 'llama'), { recursive: true });
    writeFileSync(join(engine, 'b1', 'llama', 'llama-server.exe'), 'mine');
    mkdirSync(join(home, 'packed', 'Release'), { recursive: true });
    for (const name of ['wanted.exe', 'other.exe']) writeFileSync(join(home, 'packed', 'Release', name), name);
    execFileSync(join(process.env.SystemRoot!, 'System32', 'tar.exe'), ['-a', '-cf', 'w.zip', 'Release'], { cwd: join(home, 'packed') });
    const packed = readFileSync(join(home, 'packed', 'w.zip'));
    // The large part is not in the packed folder. It is not needed either.
    const build: Build = { name: 'b1', files: [{ folder: 'llama', name: 'a.zip', bytes: data.length, sha256: sha256(data) },
      { folder: 'whisper', name: 'w.zip', bytes: packed.length, sha256: sha256(packed), only: ['Release/wanted.exe'] }] };
    const setup = new Setup(engine, () => {}, 'http://127.0.0.1:9/', async () => build, '', join(home, 'packed'));
    expect(await setup.missing()).toBe('b1');
    await setup.start();
    expect(await setup.missing()).toBe('');
    expect(readdirSync(join(engine, 'b1', 'whisper'))).toEqual(['wanted.exe']);
    expect(readFileSync(join(engine, 'b1', 'llama', 'llama-server.exe'), 'utf8')).toBe('mine');
    expect(readdirSync(engine)).toEqual(['b1']);
  });

  it('gives every part its official place and checksum', () => {
    for (const { files } of Object.values(builds)) {
      expect(files.map((f) => f.folder)).toEqual(files.length === 3 ? ['llama', 'cudart', 'whisper'] : ['llama', 'whisper']);
      for (const f of files) expect([f.site?.startsWith('https://github.com/ggml-org/'), f.sha256.length]).toEqual([true, 64]);
    }
  });

  it('refuses a packed or downloaded engine that someone changed', async () => {
    const good = zip('llama-server.exe');
    const bad = Buffer.from(good);
    bad[40]! ^= 1;
    for (const place of ['packed', 'engine/downloads']) {
      mkdirSync(join(home, place), { recursive: true });
      writeFileSync(join(home, place, 'a.zip'), bad);
      const seen: (EngineSetup | undefined)[] = [];
      const setup = new Setup(join(home, 'engine'), (p) => seen.push(p), 'http://127.0.0.1:9/',
        async () => ({ name: 'b1', files: [{ folder: 'llama', name: 'a.zip', bytes: good.length, sha256: sha256(good) }] }), '', place === 'packed' ? join(home, 'packed') : '');
      await setup.start();
      expect(seen.at(-1), place).toMatchObject({ state: 'failed', error: expect.stringContaining('changed or damaged') });
      expect(existsSync(setup.root), place).toBe(false);
    }
  });

  it('refuses a changed file, says so, and works on the next try', async () => {
    const good = zip('llama-server.exe');
    const files = [{ path: 'a.zip', data: Buffer.from(good) }];
    files[0]!.data[5]! ^= 1;
    const hub = await startHub('x/y', files);
    closers.push(hub.close);
    const seen: (EngineSetup | undefined)[] = [];
    const setup = new Setup(home, (p) => seen.push(p), `${hub.url}/release/`, async () => ({ name: 'b1', files: [{ folder: 'llama', name: 'a.zip', bytes: good.length, sha256: sha256(good) }] }), '');
    await setup.start();
    expect(seen.at(-1)).toMatchObject({ state: 'failed', error: expect.stringContaining('damaged') });
    expect(existsSync(setup.root)).toBe(false);
    files[0]!.data = good;
    await setup.start();
    expect(seen.at(-1)).toBeUndefined();
    expect(existsSync(join(setup.root, 'llama', 'llama-server.exe'))).toBe(true);
  });

  it('removes the engines of earlier versions, and nothing else', () => {
    const engine = join(home, 'engine');
    const mine = join(home, 'mine');
    const make = (...names: string[]) => { for (const name of names) { mkdirSync(join(engine, name, 'llama'), { recursive: true }); writeFileSync(join(engine, name, 'llama', 'a.dll'), name); } };
    const stays = ['b13865-cuda13.5', 'b13865-cpu', 'b14000-cpu', 'pictures-master-1352-400a530', 'base-python', 'b13368', 'my b13368-cpu', 'pictures'];
    make(...stays, 'b13368-cuda13.5', 'b12000-cpu', 'b13368-cuda12.4.new', 'b11000-cpu.old', 'pictures-master-900-abc1234');
    writeFileSync(join(engine, 'b100-cpu'), 'a file');
    mkdirSync(mine);
    writeFileSync(join(mine, 'photo.jpg'), 'mine');
    symlinkSync(mine, join(engine, 'b200-cpu'), 'junction');
    expect(removeOld(engine, 'b13865-cuda13.5', ['master-1352-400a530']).sort()).toEqual(['b11000-cpu.old', 'b12000-cpu', 'b13368-cuda12.4.new', 'b13368-cuda13.5', 'pictures-master-900-abc1234']);
    expect(readdirSync(engine).sort()).toEqual([...stays, 'b100-cpu', 'b200-cpu'].sort());
    expect(readFileSync(join(mine, 'photo.jpg'), 'utf8')).toBe('mine');
    expect(removeOld(engine, 'b13865-cuda13.5', ['master-1352-400a530'])).toEqual([]);
    expect(removeOld(join(home, 'nothing'), 'b13865-cpu', [])).toEqual([]);
  });

  it('leaves an old engine whole while a program runs from it, and removes it later', async () => {
    const engine = join(home, 'engine');
    const old = join(engine, 'b13368-cpu');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'a.dll'), 'a');
    copyFileSync(join(process.env.SystemRoot!, 'System32', 'PING.EXE'), join(old, 'server.exe'));
    const program = spawn(join(old, 'server.exe'), ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
    await new Promise((done) => program.once('spawn', done));
    expect(removeOld(engine, 'b13865-cpu', [])).toEqual([]);
    expect(readdirSync(old).sort()).toEqual(['a.dll', 'server.exe']);
    const ended = new Promise((done) => program.once('exit', done));
    program.kill();
    await ended;
    await expect.poll(() => { removeOld(engine, 'b13865-cpu', []); return existsSync(old); }).toBe(false);
  });

  it('tells the installer how far it is', () => {
    expect(progressLine({ state: 'downloading', done: 164e6, total: 656e6 })).toBe('125 Downloading the engine: 164 of 656 MB');
    expect(progressLine({ state: 'unpacking', done: 1, total: 2 })).toBe('150 Installing the engine for this PC');
    expect(progressLine({ state: 'failed', done: 0, total: 1, error: 'No internet.' })).toBe('fail No internet.');
    expect(progressLine(undefined)).toBe('done');
  });
});

it('lets only the window and the terminal in, not a browser', async () => {
  const page = join(home, 'page');
  mkdirSync(page, { recursive: true });
  writeFileSync(join(page, 'index.html'), 'the page');
  const calls: string[] = [];
  const key = newPageKey();
  expect(key).toMatch(/^[\w-]{43}$/);
  expect(newPageKey()).not.toBe(key);
  const server = servePage(page, { async handle(request, response) { calls.push(request.url!); response.end('service'); }, upgrade(request, socket) { calls.push(`join ${request.url}`); socket.end('HTTP/1.1 200 OK\r\n\r\n'); } }, key);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address() as AddressInfo;
  const told = withKey(`http://127.0.0.1:${port}`, key);
  const { address } = takeKey(told);
  const get = (path: string, headers: Record<string, string> = {}, method = 'GET') => fetch(address + path, { headers, method, redirect: 'manual' });
  // A browser that knows the address sees only where the app is.
  for (const path of ['/', '/settings', '/app/events', '/app/call/settings', '/?key=', '/?key=wrong', `/?key=${encodeURIComponent('ü'.repeat(43))}`]) {
    const answer = await get(path);
    expect([path, answer.status, (await answer.text()).includes('opens in its own window')]).toEqual([path, 403, true]);
  }
  expect((await get('/app/call/settings', {}, 'POST')).status).toBe(403);
  expect((await get('/', { cookie: `lomodo=${'a'.repeat(43)}` })).status).toBe(403);
  expect((await get('/app/call/settings', { [HEADER]: `${key}x` }, 'POST')).status).toBe(403);
  // The window brings the key, gets a cookie that no script reads, and the key leaves the address.
  const first = await fetch(told, { redirect: 'manual' });
  expect([first.status, first.headers.get('location')]).toEqual([303, '/']);
  const cookie = first.headers.get('set-cookie')!;
  expect(cookie).toContain('HttpOnly; SameSite=Strict');
  const mine = { cookie: `other=1; ${cookie.split(';')[0]!}` };
  expect(await (await get('/', mine)).text()).toBe('the page');
  expect(await (await get('/app/events', mine)).text()).toBe('service');
  expect(await (await get('/app/call/overview', { [HEADER]: key }, 'POST')).text()).toBe('service');
  expect(calls).toEqual(['/events', '/call/overview']);
  const raw = (lines: string) => new Promise<string>((done) => { let text = ''; const line = connect(port, '127.0.0.1', () => line.write(lines)); line.on('data', (d) => (text += d)).on('close', () => done(text)).on('error', () => done(text)); });
  const join_ = (more = '') => raw(`GET /app/live HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${more}\r\n`);
  expect(await join_()).toContain('403');
  expect(await join_(`Cookie: ${mine.cookie}\r\n`)).toContain('200');
  // No address at all does not end the service.
  expect(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).toContain('400');
  expect((await get('/', mine)).status).toBe(200);
});

it('serves the page and nothing outside it', async () => {
  const page = join(home, 'page');
  mkdirSync(join(page, 'assets'), { recursive: true });
  writeFileSync(join(page, 'index.html'), 'the page');
  writeFileSync(join(page, 'assets', 'a.js'), 'code');
  writeFileSync(join(home, 'secret.txt'), 'secret');
  const calls: string[] = [];
  const server = servePage(page, { async handle(request, response) { calls.push(request.url!); response.end('service'); }, upgrade(request, socket) { calls.push(`join ${request.url}`); socket.end(); } });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => { server.closeAllConnections(); server.close(); });
  const get = async (path: string) => { const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`); return [r.status, await r.text(), r.headers.get('content-type')]; };
  expect(await get('/')).toEqual([200, 'the page', 'text/html; charset=utf-8']);
  expect((await get('/settings'))[1]).toBe('the page');
  expect(await get('/assets/a.js')).toEqual([200, 'code', 'text/javascript']);
  expect((await get('/assets/none.js'))[0]).toBe(404);
  expect((await get('/..%2fsecret.txt'))[1]).not.toBe('secret');
  expect((await get('/app/events'))[1]).toBe('service');
  expect(calls).toEqual(['/events']);
});

it('what was ticked in the installer counts once', () => {
  const folder = mkdtempSync(join(tmpdir(), 'choice-'));
  try {
    expect(chosenAtInstall(folder)).toBeNull();
    for (const [word, means] of [['on', true], ['off', false]] as const) { writeFileSync(join(folder, 'startup'), word); expect([chosenAtInstall(folder), chosenAtInstall(folder)]).toEqual([means, null]); }
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
