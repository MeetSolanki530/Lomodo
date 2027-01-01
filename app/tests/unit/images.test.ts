// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '../../bridge/api/errors.ts';
import { PictureApi } from '../../bridge/api/pictures.ts';
import { Atelier, throughCuda } from '../../bridge/media/atelier.ts';
import { Gallery } from '../../bridge/media/gallery.ts';
import { CUDA_PICTURES, PictureProgram, cardsFrom, devicesIn } from '../../bridge/media/program.ts';
import { Shelf } from '../../bridge/media/shelf.ts';
import { testPictures } from '../fixtures/gguf.ts';
import { startHub } from '../fixtures/hub.ts';

const GB = 1024 ** 3;
const SDXL = ['conditioner.embedders.1.model.ln_final.bias', 'first_stage_model.decoder.conv_in.bias', 'model.diffusion_model.input_blocks.0.0.bias'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==', 'base64');

describe('images through the API', () => {
  const home = mkdtempSync(join(tmpdir(), 'images-'));
  let base = ''; let atelier: Atelier; let shelf: Shelf; let server: ReturnType<typeof createServer>; let card: { name: string; total: number; used: number } | null = { name: 'RTX', total: 4 * GB, used: 0 };
  const log = () => readFileSync(process.env.PICTURES_LOG!, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const post = (path: string, body: object) => fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  beforeAll(async () => {
    process.env.PICTURES_LOG = join(home, 'log.txt');
    const head = Buffer.from(JSON.stringify(Object.fromEntries(SDXL.map((n) => [n, { dtype: 'F16', shape: [1], data_offsets: [0, 2] }]))));
    const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(head.length));
    mkdirSync(join(home, 'models/Images/Vega'), { recursive: true });
    const file = join(home, 'models/Images/Vega/Tiny-SDXL.safetensors');
    writeFileSync(file, Buffer.concat([length, head]));
    // Large files cost no room on this disk, because nothing is written into them.
    execFileSync('fsutil', ['sparse', 'setflag', file]);
    const { truncateSync } = await import('node:fs'); truncateSync(file, 500 * 1000 ** 2);
    const gallery = new Gallery(() => join(home, 'models'), () => {}, 'http://127.0.0.1:9');
    await gallery.look();
    shelf = new Shelf(join(home, 'library'), join(home, 'app.db'), () => {});
    atelier = new Atelier({ gallery, shelf, library: null as never, data: home, program: new PictureProgram(home, '', undefined, JSON.stringify([process.execPath, resolve(import.meta.dirname, '../fixtures/pictures.mjs')])), card: async () => card, inUse: () => null, rest: async () => {}, wish: () => 'auto', said: () => {}, changed: () => {} });
    // The RAM of a PC and not of this one, which may be full of other things now.
    (atelier.maker.deps as { ram?: unknown }).ram = () => ({ free: 12 * GB, total: 16 * GB });
    const api = new PictureApi(atelier);
    server = createServer((request, response) => void api.handle(request, response, request.url!).catch((e: ApiError) => response.writeHead(e.status ?? 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: e.code, param: e.param, message: e.message } }))));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/images`;
  });
  afterAll(async () => { atelier.close(); server.close(); shelf.close(); delete process.env.PICTURES_LOG; await new Promise((r) => setTimeout(r, 200)); rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

  it('are made in the form of OpenAI, with its names, and kept in the library', async () => {
    const answer = await post('/generations', { model: 'gpt-image-2.6-flare', prompt: 'A harbour', size: '1536x1024', n: 2, quality: 'low', seed: 5, output_format: 'png' });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ model: 'tiny-sdxl', size: '1536x1024', output_format: 'png', background: 'opaque', steps: 12, data: [{ b64_json: PNG.toString('base64'), seed: 5 }, { seed: 6 }] });
    expect(log().filter((l) => l.body).map((l) => l.body)).toMatchObject([{ width: 1536, height: 1024, seed: 5, sample_params: { sample_steps: 12 } }, { seed: 6 }]);
    const [kept] = shelf.list({});
    expect(kept).toMatchObject({ kind: 'image', prompt: 'A harbour', model: 'Tiny-SDXL', by: 'api', settings: { size: '1536x1024', steps: 12, seed: 5 } });
    expect(kept!.files).toHaveLength(2);
  });
  it('stream early versions and the whole image, as events of OpenAI', async () => {
    const answer = await post('/generations', { prompt: 'slowly', steps: 4, stream: true, partial_images: 2 });
    expect(answer.headers.get('content-type')).toBe('text/event-stream');
    const events = (await answer.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
    expect(events.map((e) => [e.type, e.partial_image_index])).toEqual([['image_generation.partial_image', 0], ['image_generation.partial_image', 1], ['image_generation.completed', undefined]]);
    expect(events.at(-1).b64_json).toBe(PNG.toString('base64'));
  });
  it('can start from a picture, sent as a form or inside JSON', async () => {
    const form = new FormData();
    form.set('prompt', 'In snow'); form.set('image', new Blob([PNG], { type: 'image/png' }), 'a.png'); form.set('mask', new Blob([PNG], { type: 'image/png' }), 'm.png'); form.set('strength', '0.4');
    expect((await fetch(`${base}/edits`, { method: 'POST', body: form })).status).toBe(200);
    expect(log().at(-1).body).toMatchObject({ init_image: PNG.toString('base64'), mask_image: PNG.toString('base64'), strength: 0.4, width: 1024, height: 1024 });
    expect((await post('/edits', { prompt: 'In rain', images: [{ image_url: `data:image/png;base64,${PNG.toString('base64')}` }] })).status).toBe(200);
    expect(shelf.list({})[0]!.inputs).toHaveLength(1);
  });
  it('say with 503 and why when the PC has no memory left, and work again later', async () => {
    await atelier.maker.leave();
    const deps = atelier.maker.deps as { ram?: unknown };
    const before = deps.ram;
    deps.ram = () => ({ free: 0.5 * GB, total: 16 * GB });
    const answer = await post('/generations', { prompt: 'A harbour' });
    expect(answer.status).toBe(503);
    expect((await answer.json()).error).toMatchObject({ code: 'not_enough_memory', message: expect.stringContaining('Close other programs') });
    expect(atelier.maker.memory).toBe(null);
    deps.ram = before;
    expect((await post('/generations', { prompt: 'A harbour' })).status).toBe(200);
  });
  it('say what is wrong, and never fetch an address', async () => {
    const problem = async (path: string, body: object) => { const a = await post(path, body); return [a.status, ((await a.json()) as { error: { code: string } }).error.code]; };
    expect(await problem('/edits', { prompt: 'x' })).toEqual([400, 'image_missing']);
    expect(await problem('/edits', { prompt: 'x', images: [{ image_url: 'http://127.0.0.1:1/a.png' }] })).toEqual([400, 'invalid_image']);
    expect(await problem('/generations', { prompt: 'x', model: 'nobody' })).toEqual([404, 'model_not_found']);
    expect(await problem('/generations', { prompt: 'x', size: '5000x5000' })).toEqual([400, 'invalid_size']);
    expect(await problem('/generations', { prompt: 'x', stream: true, partial_images: 9 })).toEqual([400, 'invalid_value']);
    expect(await problem('/variations', { prompt: 'x' })).toEqual([404, 'not_found']);
    expect(await problem('/generations', { prompt: 'impossible', steps: 1 })).toEqual([500, 'image_failed']);
  });
  it('go to the processor when there is no card, and the answer still comes', async () => {
    await atelier.maker.leave();
    card = null;
    expect((await post('/generations', { prompt: 'Calm' })).status).toBe(200);
    expect(log().filter((l) => l.args).at(-1).args.join(' ')).toContain('--backend cpu');
    card = { name: 'RTX', total: 4 * GB, used: 0 };
  });
  it('go through CUDA first, then through Vulkan, and then to the processor', async () => {
    await atelier.maker.leave();
    const data = join(home, 'fast'); mkdirSync(data);
    const command = JSON.stringify([process.execPath, resolve(import.meta.dirname, '../fixtures/pictures.mjs')]);
    const said: string[] = [];
    const start = (runtime = 'C:/cuda13') => new Atelier({ ...atelier.deps, data, cuda: { program: new PictureProgram(home, '', CUDA_PICTURES, command), runtime: () => runtime }, card: async () => ({ name: 'NVIDIA RTX', total: 4 * GB, used: 0 }), said: (text) => said.push(text) });
    const plenty = (one: Atelier) => { (one.maker.deps as { ram?: unknown }).ram = () => ({ free: 12 * GB, total: 16 * GB }); return one; };
    const began = () => { const all = log().filter((l) => l.args).map((l) => ({ backend: l.args[l.args.indexOf('--backend') + 1], at: l.args[l.args.indexOf('--listen-ip') + 1], locked: l.args.includes('--api-key-file') })); return all.slice(from); };
    let from = log().filter((l) => l.args).length;
    const again = () => { from = log().filter((l) => l.args).length; said.length = 0; };
    let fast = plenty(start());
    try {
      await fast.ask({ model: '', prompt: 'A harbour' }, AbortSignal.timeout(30_000));
      await fast.ask({ model: '', prompt: 'The same engine' }, AbortSignal.timeout(30_000));
      // It knows no key, so it is where nobody finds it. It starts once for both.
      expect(began()).toMatchObject([{ backend: 'cuda0', locked: false }]);
      expect(began()[0]!.at).toMatch(/^127\.(?!0\.0\.1$)\d+\.\d+\.\d+$/);
      expect([fast.maker.fast, said.at(-1)]).toEqual([true, expect.stringContaining('with CUDA')]);
      again();
      await fast.ask({ model: '', prompt: 'only vulkan' }, AbortSignal.timeout(30_000));
      expect(began()).toEqual([{ backend: 'vulkan0', at: '127.0.0.1', locked: true }]);
      expect(said.join()).toContain('so Vulkan makes it');
      expect(fast.maker.fast).toBe(false);
      again();
      await fast.ask({ model: '', prompt: 'only processor' }, AbortSignal.timeout(30_000));
      expect(began().map((b) => b.backend)).toEqual(['cuda0', 'vulkan0', 'vulkan0', 'cpu']);
      // The card is full in the middle of it.
      await fast.maker.leave();
      again();
      await fast.ask({ model: '', prompt: 'card full' }, AbortSignal.timeout(30_000));
      expect(began().map((b) => b.backend)).toEqual(['cuda0', 'vulkan0', 'cpu']);
      // Neither way to the card starts.
      await fast.maker.leave();
      again();
      Object.assign(process.env, { PICTURES_NO_CUDA: '1', PICTURES_NO_VULKAN: '1' });
      const other = plenty(start());
      await other.ask({ model: '', prompt: 'Calm' }, AbortSignal.timeout(30_000)).finally(() => { delete process.env.PICTURES_NO_VULKAN; delete process.env.PICTURES_NO_CUDA; other.close(); });
      expect(began().map((b) => b.backend)).toEqual(['cuda0', 'vulkan0', 'cpu']);
      // One that does not even start is not tried again.
      await fast.maker.leave();
      again();
      process.env.PICTURES_NO_CUDA = '1';
      await fast.ask({ model: '', prompt: 'Calm' }, AbortSignal.timeout(30_000));
      await fast.maker.leave();
      await fast.ask({ model: '', prompt: 'Calm' }, AbortSignal.timeout(30_000));
      expect(began().map((b) => b.backend)).toEqual(['cuda0', 'vulkan0', 'vulkan0']);
      fast.close();
      // Without the files of CUDA 13, such as on an older card, it is not tried at all.
      delete process.env.PICTURES_NO_CUDA;
      again();
      fast = plenty(start(''));
      await fast.ask({ model: '', prompt: 'Calm' }, AbortSignal.timeout(30_000));
      expect(began().map((b) => b.backend)).toEqual(['vulkan0']);
    } finally { delete process.env.PICTURES_NO_CUDA; fast.close(); }
  }, 60_000);
  it('only change to CUDA when it is clear which card is meant', () => {
    const one = (name: string, id: string) => ({ id, name, kind: 'gpu' as const, free: 1, total: 1 });
    expect(throughCuda([one('AMD Radeon', 'Vulkan0'), one('NVIDIA RTX', 'Vulkan1')]).map((c) => c.id)).toEqual(['Vulkan0', 'CUDA0']);
    expect(throughCuda([one('NVIDIA A', 'Vulkan0'), one('NVIDIA B', 'Vulkan1')]).map((c) => c.id)).toEqual(['Vulkan0', 'Vulkan1']);
  });
});

describe('image models on Hugging Face', () => {
  it('are found by what is in their files, with everything that they need besides', async () => {
    const hub = await startHub('maker/Beta-2B-GGUF', [], 0, [{ id: 'maker/Paint-SDXL', tags: ['safetensors', 'license:openrail++'], task: 'text-to-image', files: [{ path: 'Paint-SDXL.safetensors', data: testPictures(3000), size: 450e6 }, { path: 'Paint-SDXL-large.safetensors', size: 900e9, data: testPictures() }, { path: 'vae.safetensors', size: 500e6 }] },
      { id: 'maker/NSFW-SDXL', tags: ['safetensors'], task: 'text-to-image', files: [{ path: 'a.safetensors', data: testPictures(), size: 450e6 }] }]);
    try {
      const gallery = new Gallery(() => tmpdir(), () => {}, hub.url);
      expect(await gallery.search('')).toMatchObject([{ id: 'maker/Paint-SDXL', family: 'SDXL', licence: 'openrail++', smallest: 450e6 }]);
      expect((await gallery.files('maker/Paint-SDXL')).map((f) => [f.path, f.extra])).toEqual([['Paint-SDXL.safetensors', 0], ['Paint-SDXL-large.safetensors', 0]]);
      await expect(gallery.files('../x')).rejects.toThrow('This isn’t a page');
    } finally { hub.close(); }
  });
});

describe('the program for images', () => {
  it('is only unpacked when it is exactly the released file', async () => {
    const home = mkdtempSync(join(tmpdir(), 'program-'));
    try {
      mkdirSync(join(home, 'in')); writeFileSync(join(home, 'in/sd-server.exe'), 'program');
      execFileSync(join(process.env.SystemRoot!, 'System32/tar.exe'), ['-a', '-cf', join(home, 'p.zip'), '-C', join(home, 'in'), 'sd-server.exe']);
      const data = readFileSync(join(home, 'p.zip'));
      const file = { release: 'r1', name: 'p.zip', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), url: 'http://127.0.0.1:9/p.zip' };
      const never = new AbortController().signal;
      await expect(new PictureProgram(join(home, 'bad'), home, { ...file, sha256: '0'.repeat(64) }).prepare(never, () => {})).rejects.toThrow('changed or damaged');
      const good = new PictureProgram(join(home, 'good'), home, file);
      expect(good.ready).toBe(false);
      await Promise.all([good.prepare(never, () => {}), good.prepare(never, () => {})]);
      expect([good.ready, readFileSync(good.server()[0]!, 'utf8'), existsSync(join(home, 'p.zip'))]).toEqual([true, 'program', true]);
    } finally { rmSync(home, { recursive: true, force: true }); }
  });
  it('knows cards of every maker, and leaves out those without memory of their own', () => {
    const lines = devicesIn('ggml_vulkan: Found 3\nVulkan0\tNVIDIA GeForce RTX 3050 Ti Laptop GPU\r\nVulkan1\tAMD Radeon RX 7600\nVulkan2\tAMD Radeon(TM) Graphics\nCPU\tRyzen');
    const all = cardsFrom(lines, { name: 'RTX', total: 4 * GB, used: GB }, [{ name: 'AMD Radeon RX 7600', bytes: 8 * GB }, { name: 'AMD Radeon(TM) Graphics', bytes: 0.5 * GB }]);
    expect(all.map((c) => [c.id, c.kind, +(c.free / GB).toFixed(1)])).toEqual([['Vulkan0', 'gpu', 3], ['Vulkan1', 'gpu', 6.4], ['Vulkan2', 'igpu', 0.4]]);
    expect(cardsFrom(lines, null, [])).toEqual([]);
  });
});
