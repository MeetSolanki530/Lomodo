import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Log, engineLines, layersIn } from '../../bridge/log.ts';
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

  it('shows the model for images while it is loaded, and unloads it by itself', () => {
    const items = all(trayMenu({ status, models, settings: { network: false }, image: 'Vega' }).items);
    expect(items.some((i) => i.text === 'Vega is loaded' && i.off)).toBe(true);
    expect([items.some((i) => i.id === 'unload-image'), items.some((i) => i.id === 'unload'), menu().some((i) => i.id === 'unload-image')]).toEqual([true, false, false]);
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

it('reads the layers from the engine, and keeps what it says only for that out of the logs', () => {
  const [said, heard]: [string[], string[]] = [[], []];
  const lines = engineLines((text) => said.push(text), (line) => heard.push(line));
  lines([
    '0.00.413.697 I srv    load_model: loading model \'a.gguf\'', '0.00.882.927 I common_params_fit_impl: projected to use 2740 MiB of device memory',
    '0.04.157.689 I load_tensors: offloaded 25/33 layers to GPU', '0.04.2 I llama_model_loader: - kv   0:  general.architecture str = x', '0.05.0 W load: control-looking token was not control-type',
    '0.11.889.947 I srv   find_better:  - looking for better prompt', '0.11.890.644 I slot launch_slot_: id  0 | task -1 | sampler params: ', '\trepeat_last_n = 64', '0.11.890.648 I slot launch_slot_: id  0 | task 0 | processing task, is_child = 0',
    '0.12.253.967 I slot print_timing: id  0 | task 0 | eval time = 337.66 ms', '0.13.0 E srv  update_slots: failed to decode', 'a line without a time', '',
  ].join('\n'));
  expect(said).toEqual(['srv    load_model: loading model \'a.gguf\'', 'load: control-looking token was not control-type', 'slot launch_slot_: id  0 | task 0 | processing task, is_child = 0', 'slot print_timing: id  0 | task 0 | eval time = 337.66 ms', 'srv  update_slots: failed to decode', 'a line without a time']);
  expect(heard.map(layersIn).filter(Boolean)).toEqual([[25, 33]]);
});
