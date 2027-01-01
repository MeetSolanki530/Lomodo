// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Card, NoRoom, type Pc, cardsIn, placeFor } from '../../bridge/media/place.ts';
import { type Entry, Shelf, typeOf } from '../../bridge/media/shelf.ts';

const GB = 1024 ** 3;
const card = (free: number, total = 4, more: Partial<Card> = {}): Card => ({ id: 'Vulkan0', name: 'RTX 3050 Ti', kind: 'gpu', free: free * GB, total: total * GB, ...more });
const pc = (cards: Card[], ram = 8, inUse?: [number, number]): Pc => ({ cards, ram: { free: ram * GB, total: 16 * GB }, ...(inUse ? { inUse: { card: inUse[0] * GB, ram: inUse[1] * GB } } : {}) });
/** FLUX.2 Klein 4B: image model, text model and decoder. */
const klein = { parts: [2.46 * GB, 2.38 * GB, 0.25 * GB], work: 1 * GB };
const small = { parts: [1.4 * GB, 0.6 * GB], work: 0.8 * GB };

describe('where images are made', () => {
  it('takes the graphics card, and tells the engine how much it may use', () => {
    const place = placeFor(small, pc([card(3.5)]));
    expect(place).toMatchObject({ on: 'gpu', card: { id: 'Vulkan0' }, rests: false, moves: false });
    expect(place.most.card).toBeLessThan(3.5 * GB);
    expect(place.most.ram).toBe(7 * GB);
    // Larger than the card: the parts take turns.
    expect(placeFor(klein, pc([card(3.5)]))).toMatchObject({ on: 'gpu', moves: true });
  });
  it('goes to the processor when the card has no room for it, and says what is missing when that cannot do it either', () => {
    expect(placeFor(small, pc([card(0.6)]))).toMatchObject({ on: 'cpu', card: null });
    // Somebody who chose the card gets the reason instead.
    expect(() => placeFor(small, pc([card(0.6)]), 'gpu')).toThrow(/RTX 3050 Ti has 0\.3 GB free/);
    expect(() => placeFor(klein, pc([card(3.5)], 2))).toThrow(/of free RAM beside the graphics card, and 2\.0 GB is free.*On the processor it needs/);
    expect(() => placeFor(small, pc([card(0.6)], 1))).toThrow(NoRoom);
  });
  it('lets the model in use rest only when it has to', () => {
    // 1 GB is free, and a chat model has 2.5 GB.
    expect(placeFor(small, pc([card(1)], 8, [2.5, 0.5]))).toMatchObject({ on: 'gpu', rests: true });
    // Enough for both.
    expect(placeFor(small, pc([card(9, 12)], 8, [2.5, 0.5]))).toMatchObject({ on: 'gpu', rests: false });
  });
  it('takes the processor without a card, when the RAM is enough', () => {
    expect(placeFor(small, pc([]))).toMatchObject({ on: 'cpu', card: null, most: { card: 0 } });
    // A card inside the processor has no memory of its own.
    expect(placeFor(small, pc([card(8, 8, { kind: 'igpu', name: 'Radeon' })]))).toMatchObject({ on: 'cpu' });
    expect(() => placeFor(klein, pc([], 5))).toThrow(/On the processor it needs about \d\.\d GB of free RAM, and 5\.0 GB is free/);
    expect(placeFor(klein, pc([], 5, [0, 4]))).toMatchObject({ on: 'cpu', rests: true });
  });
  it('follows the wish of the person', () => {
    expect(placeFor(small, pc([card(3.5)]), 'cpu')).toMatchObject({ on: 'cpu' });
    expect(() => placeFor(small, pc([]), 'gpu', 'Klein')).toThrow('Klein can’t run now. There is no graphics card that it can use.');
  });
  it('takes the largest card of several', () => {
    expect(placeFor(small, pc([card(3.5), card(11, 12, { id: 'Vulkan1', name: 'RX 7700' })])).card?.id).toBe('Vulkan1');
  });
  it('reads the cards as the engine tells them, of every maker', () => {
    const told = '{"schema_version":1,"devices":[{"backend":"vulkan","name":"Vulkan0","description":"NVIDIA GeForce RTX 3050 Ti Laptop GPU","type":"gpu","memory":{"free_bytes":3531289396,"total_bytes":4154458112}},{"name":"Vulkan1","description":"AMD Radeon(TM) Graphics","type":"igpu","memory":{"free_bytes":8086722656,"total_bytes":8512339968}},{"name":"CPU","type":"cpu","memory":null}]}';
    expect(cardsIn(told)).toEqual([{ id: 'Vulkan0', name: 'NVIDIA GeForce RTX 3050 Ti Laptop GPU', kind: 'gpu', free: 3531289396, total: 4154458112 }, { id: 'Vulkan1', name: 'AMD Radeon(TM) Graphics', kind: 'igpu', free: 8086722656, total: 8512339968 }]);
    expect(cardsIn('{"devices":[]}')).toEqual([]);
  });
});

describe('the library', () => {
  let home: string;
  let shelf: Shelf;
  let told = 0;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'media-')); told = 0; shelf = new Shelf(join(home, 'media'), join(home, 'app.db'), () => told++); });
  afterEach(() => { shelf.close(); rmSync(home, { recursive: true, force: true }); });
  const png = { type: 'image/png', data: Buffer.from('picture') };
  const entry = (prompt: string, more: Partial<Entry> = {}): Entry => ({ kind: 'image', prompt, model: 'Klein', settings: { seed: 42, steps: 4 }, by: 'app', ms: 900, ...more });
  const files = () => readdirSync(join(home, 'media'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name);

  it('keeps what was made together with what went in', () => {
    const made = shelf.add(entry('A harbour'), [png, png], [{ type: 'image/jpeg', data: Buffer.from('in'), name: '../../evil.exe' }]);
    expect(made.files.map((f) => f.path)).toEqual([expect.stringMatching(/^\d{4}-\d\d\/[\w-]+\.png$/), expect.stringMatching(/-2\.png$/)]);
    // The name of the person is only shown.
    expect(made.inputs).toMatchObject([{ name: '../../evil.exe', path: expect.stringMatching(/-in\.jpg$/) }]);
    expect(readFileSync(join(home, 'media', made.files[0]!.path), 'utf8')).toBe('picture');
    expect(shelf.find(made.id)).toEqual(made);
    expect([files().length, told, shelf.sizes()]).toEqual([3, 1, { count: 1, bytes: 16 }]);
  });
  it('finds by words, kind and star, newest first and page by page', async () => {
    const ids: string[] = [];
    for (const [prompt, kind] of [['A red boat', 'image'], ['100% blue_boat', 'image'], ['Slow piano', 'artifact']] as const) { ids.push(shelf.add(entry(prompt, { kind }), [kind === 'artifact' ? { type: 'text/html', data: Buffer.from('x') } : png]).id); await new Promise((r) => setTimeout(r, 3)); }
    const prompts = (...of: Parameters<Shelf['list']>) => shelf.list(...of).map((m) => m.prompt);
    expect(prompts()).toEqual(['Slow piano', '100% blue_boat', 'A red boat']);
    expect(prompts({ kind: 'artifact' })).toEqual(['Slow piano']);
    expect([prompts({ search: 'BOAT red' }), prompts({ search: '100%' }), prompts({ search: 'e_b' }), prompts({ search: "' OR 1=1" })]).toEqual([['A red boat'], ['100% blue_boat'], ['100% blue_boat'], []]);
    shelf.setStar(ids[0]!, true);
    expect(prompts({ star: true })).toEqual(['A red boat']);
    expect(prompts({ most: 1, before: shelf.list({ most: 1 })[0]!.at })).toEqual(['100% blue_boat']);
  });
  it('gives only its own files', () => {
    const made = shelf.add(entry('A harbour'), [png]);
    writeFileSync(join(home, 'secret.txt'), 'secret');
    expect(shelf.open(made.id, made.files[0]!.path)).toMatchObject({ type: 'image/png', bytes: 7 });
    for (const path of ['../secret.txt', '..\\secret.txt', join(home, 'secret.txt'), '']) expect(shelf.open(made.id, path), path).toBeNull();
    expect(shelf.open('nobody', made.files[0]!.path)).toBeNull();
  });
  it('leaves nothing behind when it is deleted, or when keeping it failed', () => {
    const [one, two] = [shelf.add(entry('One'), [png]), shelf.add(entry('Two'), [png], [png])];
    shelf.remove([two.id, 'nobody']);
    expect([files().length, shelf.list().map((m) => m.id)]).toEqual([1, [one.id]]);
    expect(() => shelf.add(entry('Bad'), [png, { type: 'application/x-msdownload', data: Buffer.from('x') }])).toThrow('aren’t kept');
    expect(() => shelf.add(entry('Empty'), [])).toThrow('no file');
    expect(() => shelf.add(entry('Odd', { kind: 'video' as never }), [png])).toThrow('no place');
    expect([files().length, shelf.list().length]).toEqual([1, 1]);
    shelf.remove([one.id]);
    expect(existsSync(join(home, 'media')) ? files() : []).toEqual([]);
  });
  it('keeps the versions of an artifact together, and nothing twice', () => {
    const page = (text: string, name = 'Trip.html') => ({ type: typeOf(name), name, data: Buffer.from(text) });
    const of = (prompt: string) => entry(prompt, { kind: 'artifact', chat: 'c1' });
    const first = shelf.keep(of('Plan a trip'), page('one'), [], 'c1/trip.html');
    shelf.setStar(first.id, true);
    expect(shelf.keep(of('Again'), page('one'), [], 'c1/trip.html').files).toHaveLength(1);
    const second = shelf.keep(of('Make it blue'), page('two', 'trip.HTML'), [], 'c1/trip.html');
    expect(second).toMatchObject({ id: first.id, prompt: 'Plan a trip', star: true, chat: 'c1', files: [{ name: 'Trip.html' }, { name: 'trip.HTML' }] });
    expect(second.files.map(({ path }) => readFileSync(join(home, 'media', path), 'utf8'))).toEqual(['one', 'two']);
    // The same name in another chat is something else.
    shelf.keep(of('Other'), page('one'), [], 'c2/trip.html');
    expect([shelf.list({ kind: 'artifact' }).length, shelf.list({ search: 'trip.html' }).length, files().length]).toEqual([2, 2, 3]);
    for (let i = 0; i < 60; i++) shelf.keep(of('x'), page(`v${i}`), [], 'c1/trip.html');
    const many = shelf.find(first.id)!;
    expect([many.files.length, new Set(many.files.map((f) => f.path)).size, files().length]).toEqual([50, 50, 51]);
    expect(readFileSync(join(home, 'media', many.files.at(-1)!.path), 'utf8')).toBe('v59');
    shelf.remove([first.id]);
    expect(files()).toHaveLength(1);
  });
  it('keeps code as plain text, so that a double click never starts it', () => {
    expect(['a.html', 'a.md', 'a.svg', 'a.csv', 'a.bat', 'a.ps1', 'a.js', 'a.exe', 'noname'].map(typeOf)).toEqual(['text/html', 'text/markdown', 'image/svg+xml', 'text/csv', ...Array(5).fill('text/plain')]);
    expect(shelf.add(entry('x', { kind: 'artifact' }), [{ type: typeOf('a.bat'), name: 'a.bat', data: Buffer.from('del') }]).files[0]!.path).toMatch(/\.txt$/);
  });
});
