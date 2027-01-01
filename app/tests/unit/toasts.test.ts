import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Download, Model, Status } from '../../src/lib/backend/types.ts';
import { Toasts } from '../../src/lib/toasts.svelte.ts';

const GB = 1024 ** 3;
const status = (change: Partial<Status>) => ({ state: 'stopped', modelId: null, resting: null, memoryUsed: 0, memoryTotal: 4 * GB, ramUsed: 4 * GB, ramTotal: 16 * GB, ...change }) as Status;
const models = [{ id: 'a', name: 'Ant', bytes: GB }, { id: 'b', name: 'Bee', bytes: 6 * GB }] as Model[];

let toasts: Toasts;
const said = () => toasts.list.map((t) => `${t.tone}: ${t.text}`);
beforeEach(() => { vi.useFakeTimers(); toasts = new Toasts(); });
afterEach(() => { toasts.close(); vi.useRealTimers(); });

describe('messages about what happened', () => {
  it('go away by themselves, errors later, and stay while somebody points at them', () => {
    toasts.tell('One');
    toasts.tell('Bad', 'error');
    vi.advanceTimersByTime(3600);
    expect(said()).toEqual(['error: Bad']);
    toasts.hold(true);
    vi.advanceTimersByTime(60_000);
    expect(said()).toEqual(['error: Bad']);
    toasts.hold(false);
    vi.advanceTimersByTime(8100);
    expect(said()).toEqual([]);
  });
  it('are at most three, and the same thing is said once', () => {
    for (const text of ['1', '2', '3', '4']) toasts.tell(text);
    toasts.tell('4');
    expect(said()).toEqual(['plain: 2', 'plain: 3', 'plain: 4']);
    toasts.drop(toasts.list[0]!.id);
    expect(said()).toEqual(['plain: 3', 'plain: 4']);
  });
});

describe('a model that comes or goes', () => {
  /** What the service says, one state after the other. */
  const say = (...changes: Partial<Status>[]) => { let before: Status | null = null; return changes.map((change) => { const now = status(change); toasts.model(before, now, models, 4096); before = now; return said(); }); };

  it('is not told when the app opens and one is there already', () => {
    say({ state: 'running', modelId: 'a' }, { state: 'running', modelId: 'a', gpuLoad: 40 });
    expect(said()).toEqual([]);
  });
  it('says where it runs', () => {
    say({}, { state: 'loading', modelId: 'a' }, { state: 'running', modelId: 'a' });
    expect(said()).toEqual(['gpu: Ant is loaded on the GPU.']);
  });
  it('warns when a model runs on the processor, as a whole or in part, and stays longer', () => {
    say({}, { state: 'loading', modelId: 'b' }, { state: 'running', modelId: 'b', runs: { on: 'both', layers: [12, 28] } });
    expect(said()).toEqual(['cpu: Bee doesn’t fit on the GPU as a whole (12 of 28 layers are there). The rest runs on the CPU, so answers are slower.']);
    vi.advanceTimersByTime(6000);
    expect(said()).toHaveLength(1);
    toasts = new Toasts();
    say({}, { state: 'running', modelId: 'b', runs: { on: 'cpu' } });
    expect(said()[0]).toMatch(/^cpu: Bee has no room on the GPU and runs on the CPU/);
    toasts = new Toasts();
    say({ memoryTotal: 0 }, { state: 'running', modelId: 'b', memoryTotal: 0, runs: { on: 'cpu' } });
    expect(said()[0]).toContain('no NVIDIA graphics card');
  });
  it('also warns when a model that wakes up is slow now, but only once, and not when the person chose the processor', () => {
    const wake = [{ resting: 'a' }, { state: 'loading', modelId: 'a' }, { state: 'running', modelId: 'a', runs: { on: 'cpu' } }] as Partial<Status>[];
    say(...wake);
    expect(said()).toHaveLength(1);
    toasts.drop(toasts.list[0]!.id);
    say(...wake);
    expect(said().filter((s) => s.startsWith('cpu'))).toEqual([]);
    toasts = new Toasts();
    toasts.model(null, status({}), models, 4096, true);
    toasts.model(status({}), status({ state: 'running', modelId: 'a', runs: { on: 'cpu' } }), models, 4096, true);
    expect(said()).toEqual(['cpu: Ant is loaded on the CPU.']);
  });
  it('says in one message that another one took its place', () => {
    say({ state: 'running', modelId: 'a' }, {}, { state: 'loading', modelId: 'b' }, { state: 'running', modelId: 'b' });
    vi.advanceTimersByTime(1000);
    expect(said()).toEqual(['cpu: Bee is loaded on GPU and CPU. Ant is unloaded.']);
  });
  it('knows the name of the first model also when the list came later', () => {
    toasts.model(null, status({ state: 'running', modelId: 'a' }), [], 4096);
    toasts.model(status({ state: 'running', modelId: 'a' }), status({ state: 'loading', modelId: 'b' }), models, 4096);
    toasts.model(status({ state: 'loading', modelId: 'b' }), status({ state: 'running', modelId: 'b' }), models, 4096);
    expect(said()[0]).toContain('Ant is unloaded.');
  });
  it('says that it was unloaded, by hand or by the clock, but not that it wakes up again', () => {
    say({ state: 'running', modelId: 'a' }, {});
    expect(said()).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(said()).toEqual(['plain: Ant is unloaded.']);
    toasts = new Toasts();
    const all = say({ state: 'running', modelId: 'a' }, { resting: 'a' });
    expect(all.at(-1)![0]).toContain('wasn’t in use');
    toasts.drop(toasts.list[0]!.id);
    toasts.model(status({ resting: 'a' }), status({ state: 'loading', modelId: 'a' }), models, 4096);
    toasts.model(status({ state: 'loading', modelId: 'a' }), status({ state: 'running', modelId: 'a' }), models, 4096);
    expect(said()).toEqual([]);
  });
  it('says nothing beside the error when loading failed', () => {
    say({ state: 'running', modelId: 'a' }, { state: 'loading', modelId: 'b' }, { state: 'failed', modelId: null });
    vi.advanceTimersByTime(1000);
    expect(said()).toEqual([]);
  });
});

it('tells when a download is over, and an error only where it is not seen', () => {
  const one = (state: Download['state'], error?: string) => [{ id: 'd', name: 'Ant', state, ...(error ? { error } : {}) } as Download];
  toasts.downloads([], one('downloading'), false);
  toasts.downloads(one('downloading'), one('checking'), false);
  expect(said()).toEqual([]);
  toasts.downloads(one('checking'), one('done'), true);
  expect(said()).toEqual(['plain: Ant is downloaded.']);
  toasts.downloads(one('downloading'), one('failed', 'The disk is full.'), true);
  expect(toasts.list).toHaveLength(1);
  toasts.downloads(one('downloading'), one('failed', 'The disk is full.'), false);
  expect(said()).toEqual(['error: Ant wasn’t downloaded. The disk is full.']);
});
