// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Updater, isNewer } from '../../bridge/update.ts';
import type { Update } from '../../src/lib/backend/types.ts';
import { startHub } from '../fixtures/hub.ts';

let folder: string;
let hub: Awaited<ReturnType<typeof startHub>> | null;
let seen: Update['state'][];
let installed: string[];
const data = Buffer.alloc(300_000, 'new');
beforeEach(() => { folder = join(mkdtempSync(join(tmpdir(), 'app-update-')), 'updates'); hub = null; seen = []; installed = []; });
afterEach(() => { hub?.close(); rmSync(join(folder, '..'), { recursive: true, force: true }); });

async function make(version: string, digest?: string, delay = 0) {
  hub = await startHub('a/b', [], delay, [], { version, data, digest });
  const updater: Updater = new Updater(folder, () => seen.push(updater.news.state), (file) => installed.push(file), `${hub.url}/latest`, '1.6.0');
  return updater;
}

it('compares versions as numbers', () => {
  expect([isNewer('1.10.0', '1.9.3'), isNewer('2.0.0', '1.9.9'), isNewer('1.6.0', '1.6.0'), isNewer('1.5.9', '1.6.0')]).toEqual([true, true, false, false]);
});

it('finds, downloads, checks and hands over a new version, one step at a time', async () => {
  const updater = await make('1.7.0');
  await updater.download();
  await updater.start();
  expect([updater.news.state, installed]).toEqual(['unknown', []]);
  await updater.check();
  expect(updater.news).toMatchObject({ state: 'found', version: '1.7.0', total: data.length });
  expect(existsSync(folder)).toBe(false);
  await updater.download();
  expect(seen.slice(-3)).toEqual(['downloading', 'verifying', 'ready'].slice(-3));
  // Asked again while it waits: it stays ready.
  await updater.check();
  expect(updater.news.state).toBe('ready');
  await updater.start();
  expect(installed).toEqual([join(folder, 'Lomodo_1.7.0_x64-setup.exe')]);
  expect(readFileSync(installed[0]!).equals(data)).toBe(true);
});

it('never starts a file that was changed after the download', async () => {
  const updater = await make('1.7.0');
  await updater.check();
  await updater.download();
  writeFileSync(join(folder, 'Lomodo_1.7.0_x64-setup.exe'), Buffer.alloc(data.length, 'bad'));
  await updater.start();
  expect([updater.news.state, installed, readdirSync(folder)]).toEqual(['failed', [], []]);
});

it('refuses a download with another checksum, and a release without one', async () => {
  const wrong = await make('1.7.0', `sha256:${'0'.repeat(64)}`);
  await wrong.check();
  await wrong.download();
  expect([wrong.news.state, readdirSync(folder)]).toEqual(['failed', []]);
  hub!.close();
  const none = await make('1.7.0', 'md5:1');
  await none.check();
  expect(none.news.error).toContain('cannot be checked');
});

it('stops in the middle and goes on later', async () => {
  const updater = await make('1.7.0', undefined, 40);
  await updater.check();
  const running = updater.download();
  updater.stop();
  await running;
  expect(updater.news.state).toBe('found');
  await updater.download();
  expect(updater.news.state).toBe('ready');
});

it('says when there is nothing newer, is quiet without the internet, and tidies up', async () => {
  mkdirSync(folder, { recursive: true });
  for (const name of ['Lomodo_1.6.0_x64-setup.exe', 'Lomodo_1.7.0_x64-setup.exe.part0']) writeFileSync(join(folder, name), 'x');
  const updater = await make('1.6.0');
  expect(readdirSync(folder)).toEqual(['Lomodo_1.7.0_x64-setup.exe.part0']);
  await updater.check();
  expect(updater.news.state).toBe('current');
  hub!.close();
  await updater.check(true);
  expect(updater.news.state).toBe('current');
  await updater.check();
  expect(updater.news.error).toContain('Cannot reach GitHub');
});

it('cannot install without a window', async () => {
  hub = await startHub('a/b', [], 0, [], { version: '1.7.0', data });
  const updater = new Updater(folder, () => {}, undefined, `${hub.url}/latest`, '1.6.0');
  await updater.check();
  await updater.download();
  await expect(updater.start()).rejects.toThrow('terminal');
});
