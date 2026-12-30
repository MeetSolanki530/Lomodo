import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Log, engineLines } from '../../bridge/log.ts';
import { type Item, trayMenu } from '../../bridge/tray.ts';
import type { LogLine, Status } from '../../src/lib/backend/types.ts';

let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'log-')); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the log', () => {
  it('gives what was there, then each new line, and keeps the key out of the page and the file', () => {
    const file = join(folder, 'app.log');
    const log = new Log(file, () => 'sk-secret');
    log.add('app', 'Started');
    const seen: LogLine[][] = [];
    const stop = log.watch((lines) => seen.push(lines));
    log.add('api', 'POST /v1/models with sk-secret', 'warn');
    log.add('engine', 'slot release');
    log.flush();
    stop();
    log.add('app', 'Nobody looks');
    log.flush();
    expect(seen.map((lines) => lines.map((l) => l.text))).toEqual([['Started'], ['POST /v1/models with (key)', 'slot release']]);
    const written = readFileSync(file, 'utf8');
    expect(written).toMatch(/Z app Started\r\n.*Z api warn POST \/v1\/models with \(key\)\r\n.*Z app Nobody looks\r\n$/);
    // The engine has a file of its own.
    expect(written).not.toContain('slot release');
  });

  it('begins a new file when the old one is large, and keeps that one', () => {
    const file = join(folder, 'app.log');
    writeFileSync(file, 'x'.repeat(2_000_001));
    const log = new Log(file);
    log.add('app', 'Next');
    log.flush();
    expect(readFileSync(file, 'utf8')).toMatch(/ app Next\r\n$/);
    expect(readFileSync(file, 'utf8').length).toBeLessThan(100);
    expect(readFileSync(join(folder, 'app-before.log'), 'utf8')).toHaveLength(2_000_001);
  });

  it('does not grow without end', () => {
    const log = new Log(join(folder, 'app.log'));
    for (let i = 0; i < 3500; i++) log.add('engine', `line ${i}`);
    log.watch((lines) => { expect(lines).toHaveLength(3000); expect(lines.at(-1)!.text).toBe('line 3499'); });
  });

  it('puts the pieces of the engine together to lines, with their weight', () => {
    const seen: string[] = [];
    const take = engineLines((text, level) => seen.push(`${level}: ${text}`));
    take('0.06.599.061 I slot rel');
    take('ease: id 0\r\n0.07.001.002 E failed to load\n\n0.08.0');
    take('00.000 W small context\nplain words\n');
    expect(seen).toEqual(['info: slot release: id 0', 'error: failed to load', 'warn: small context', 'info: plain words']);
  });
});

describe('the menu next to the clock', () => {
  const status = { state: 'stopped', modelId: null, address: 'http://127.0.0.1:8080' } as Status;
  const models = [{ id: 'b/x.gguf', name: 'Beta' }, { id: 'a/x.gguf', name: 'Alpha & Co' }];
  const all = (items: Item[]): NonNullable<Item>[] => items.flatMap((item) => (item ? [item, ...all(item.items ?? [])] : []));
  const menu = (change: Partial<Status> = {}, network = false) => all(trayMenu({ status: { ...status, ...change }, models, settings: { network } }).items);

  it('loads each model, and unloads the one in use', () => {
    expect(menu().filter((i) => i.id?.startsWith('load ')).map((i) => [i.id, i.on])).toEqual([['load a/x.gguf', false], ['load b/x.gguf', false]]);
    expect(menu().some((i) => i.id === 'unload')).toBe(false);
    const used = menu({ state: 'running', modelId: 'b/x.gguf' });
    expect(used.find((i) => i.id === 'load b/x.gguf')!.on).toBe(true);
    expect(used.some((i) => i.id === 'unload')).toBe(true);
    expect(used.some((i) => i.text === 'Beta is loaded')).toBe(true);
    // One at a time.
    expect(menu({ state: 'loading', modelId: 'b/x.gguf' }).filter((i) => i.id?.startsWith('load ')).every((i) => i.off)).toBe(true);
  });

  it('shows the server, pauses it and lets it go on, and always opens and quits', () => {
    expect(menu().map((i) => i.id)).toEqual(expect.arrayContaining(['open', 'pause', 'copy address', 'copy key', 'network', 'show settings/logs', 'quit']));
    expect(menu().some((i) => i.text === 'Runs at http://127.0.0.1:8080/v1')).toBe(true);
    const paused = menu({ paused: true }, true);
    expect(paused.some((i) => i.id === 'pause')).toBe(false);
    expect(paused.some((i) => i.id === 'resume')).toBe(true);
    expect(paused.find((i) => i.id === 'network')!.on).toBe(true);
  });
});
