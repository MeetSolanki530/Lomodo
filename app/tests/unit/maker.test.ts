// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pictureAnswer, pictureWish, sizeFor, sizeIn } from '../../bridge/api/images.ts';
import { Busy, Maker } from '../../bridge/media/maker.ts';
import { type PictureModel, pictureEngine } from '../../bridge/media/pictures.ts';
import type { Card } from '../../bridge/media/place.ts';
import type { Making } from '../../src/lib/backend/types.ts';

const GB = 1024 ** 3;
const klein: PictureModel = { id: 'klein', short: 'flux.2-klein', name: 'FLUX.2 Klein', kind: 'image', parts: [1.2 * GB, 0.5 * GB], slots: { diffusion_model: 'a.gguf', llm: 'b.gguf', vae: 'c.safetensors' }, recipe: { steps: 4, guidance: 1, width: 1024, height: 1024, multiple: 16, edits: true, sampler: 'euler' } };
const other: PictureModel = { ...klein, id: 'other', name: 'Other', recipe: { ...klein.recipe, edits: false } };
const wish = (prompt: string, more: object = {}) => pictureWish(klein, { prompt, seed: 7, size: '512x512', ...more });
const never = () => new AbortController().signal;

describe('making images', () => {
  let home: string; let maker: Maker; let cards: Card[]; let ram: number; let inUse: { card: number; ram: number } | null; let rested: number; let seen: (Making | null)[];
  const engine = () => pictureEngine(() => [process.execPath, resolve(import.meta.dirname, '../fixtures/pictures.mjs')], home);
  const log = () => (existsSync(process.env.PICTURES_LOG!) ? readFileSync(process.env.PICTURES_LOG!, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const starts = () => log().filter((l) => l.args);
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'maker-')); process.env.PICTURES_LOG = join(home, 'log.txt'); cards = [{ id: 'Vulkan0', name: 'RTX 3050 Ti', kind: 'gpu', free: 3.5 * GB, total: 4 * GB }]; ram = 8; inUse = null; rested = 0; seen = [];
    maker = new Maker({ cards: async () => cards, inUse: () => inUse, rest: async () => { rested++; inUse = null; cards = [{ ...cards[0]!, free: 3.5 * GB }]; }, wish: () => 'auto', said: () => {}, changed: () => seen.push(maker?.now ?? null), ram: () => ({ free: ram * GB, total: 16 * GB }) }, join(home, 'media.pid'));
  });
  afterEach(async () => { maker.close(); await new Promise((r) => setTimeout(r, 100)); delete process.env.PICTURES_LOG; delete process.env.PICTURES_BROKEN; rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

  it('starts the engine on the card with limits, tells how far it is, and stays ready for the next one', async () => {
    const done = await maker.make(engine(), klein, wish('A harbour', { n: 2 }), never());
    expect(done.files).toHaveLength(2);
    expect(done.files[0]!.type).toBe('image/png');
    expect(done.settings).toMatchObject({ size: '512x512', steps: 4, seed: 7 });
    expect(done.place).toMatchObject({ on: 'gpu', rests: false });
    // Long enough to be asked how far it is.
    await maker.make(engine(), klein, wish('slowly'), never());
    expect(starts()).toHaveLength(1);
    const { args, quiet } = starts()[0];
    expect(args.join(' ')).toMatch(/--diffusion-model a\.gguf --llm b\.gguf --vae c\.safetensors --backend vulkan0 --max-vram 3\.\d\d --max-ram 7\.00/);
    // The key is not on the command line, and overlays stay out.
    expect([args.some((a: string) => /^[0-9a-f]{48}$/.test(a)), quiet]).toEqual([false, '~implicit~']);
    const bodies = log().filter((l) => l.body).map((l) => l.body);
    expect(bodies.map((b) => b.seed)).toEqual([7, 8, 7]);
    expect(bodies[0]).toMatchObject({ batch_count: 1, embed_image_metadata: false, sample_params: { sample_steps: 4, sample_method: 'euler', guidance: { txt_cfg: 1 } } });
    expect(seen.some((s) => s?.state === 'loading')).toBe(true);
    expect(seen.some((s) => s?.on === 'gpu' && s.of === 4 && s.preview?.startsWith('data:image/png'))).toBe(true);
    expect([maker.now, maker.busy]).toEqual([null, false]);
  });
  it('does not count the memory of the loaded model against the next image, and says what is loaded', async () => {
    expect(maker.memory).toBe(null);
    cards = [{ ...cards[0]!, free: 2 * GB }];
    await maker.make(engine(), klein, wish('One'), never());
    expect(maker.memory).toEqual({ id: 'klein', on: 'gpu' });
    // What is missing now is what the model itself holds.
    [cards, ram] = [[{ ...cards[0]!, free: 0.3 * GB }], 1.2];
    await maker.make(engine(), klein, wish('Two'), never());
    expect(starts()).toHaveLength(1);
    // Another one gets that memory too. But when other programs fill the RAM, it is still refused.
    ram = 0.7;
    await expect(maker.make(engine(), klein, wish('Three'), never())).rejects.toThrow('of free RAM');
    expect(await maker.leave()).toBe(true);
    expect(maker.memory).toBe(null);
  });
  it('does one thing at a time, and another model takes the place of the first', async () => {
    await Promise.all([maker.make(engine(), klein, wish('One'), never()), maker.make(engine(), other, wish('Two'), never())]);
    expect(starts()).toHaveLength(2);
    const many = Array.from({ length: 9 }, () => maker.make(engine(), klein, wish('Many'), never()).then(() => 'made', (e: Error) => (e instanceof Busy ? 'busy' : e.message)));
    expect((await Promise.all(many)).filter((r) => r === 'busy')).toHaveLength(1);
  }, 20_000);
  it('ends at once when somebody stops it, also in the engine, and goes on with the next one', async () => {
    const control = new AbortController();
    const going = maker.make(engine(), klein, wish('slowly'), control.signal);
    const next = maker.make(engine(), klein, wish('Next'), never());
    setTimeout(() => control.abort(), 900);
    await expect(going).rejects.toThrow(/abort/i);
    expect((await next).files).toHaveLength(1);
    expect(log().some((l) => l.cancelled)).toBe(true);
    expect(starts()).toHaveLength(1);
  }, 20_000);
  it('ends the work before the PC runs out of RAM, and says so', async () => {
    const going = maker.make(engine(), klein, wish('slowly'), never());
    setTimeout(() => { ram = 0.4; void maker.guard(); }, 900);
    await expect(going).rejects.toThrow('The RAM of this PC was nearly full, so it was stopped.');
    expect(maker.pid).toBeNull();
  }, 20_000);
  it('starts once more after a crash, then on the processor, and tells the reason when that does not help', async () => {
    await expect(maker.make(engine(), klein, wish('crash'), never())).rejects.toThrow('stopped again and again');
    expect(starts().map(({ args }) => args[args.indexOf('--backend') + 1])).toEqual(['vulkan0', 'vulkan0', 'cpu']);
    process.env.PICTURES_BROKEN = '1';
    await expect(maker.make(engine(), klein, wish('Fine'), never())).rejects.toThrow(/The engine stopped\. .*not enough memory/);
    delete process.env.PICTURES_BROKEN;
    expect((await maker.make(engine(), klein, wish('Fine'), never())).files).toHaveLength(1);
    await expect(maker.make(engine(), klein, wish('impossible'), never())).rejects.toThrow('couldn’t make this image');
  }, 30_000);
  it('asks the model in use to rest only when there is no room, and starts nothing without enough memory', async () => {
    inUse = { card: 2.5 * GB, ram: 0.5 * GB };
    cards = [{ ...cards[0]!, free: 0.9 * GB }];
    await maker.make(engine(), klein, wish('A harbour'), never());
    expect(rested).toBe(1);
    await maker.leave();
    cards = [{ ...cards[0]!, free: 0.5 * GB }];
    ram = 2;
    await expect(maker.make(engine(), klein, wish('A harbour'), never())).rejects.toThrow(/FLUX\.2 Klein can’t run now\. RTX 3050 Ti has 0\.2 GB free/);
    expect([starts().length, maker.pid]).toEqual([1, null]);
    // With enough RAM the processor does it.
    ram = 8;
    expect((await maker.make(engine(), klein, wish('A harbour'), never())).place.on).toBe('cpu');
  }, 20_000);
  it('uses the processor on a PC without a card', async () => {
    cards = [];
    expect((await maker.make(engine(), klein, wish('A harbour'), never())).place.on).toBe('cpu');
    expect(starts()[0].args.join(' ')).toMatch(/--backend cpu --max-ram 7\.00/);
    expect(starts()[0].args).not.toContain('--max-vram');
  });
  it('gives the memory back when it is asked to, but not in the middle of its work', async () => {
    const going = maker.make(engine(), klein, wish('slowly'), never());
    await new Promise((r) => setTimeout(r, 700));
    expect(await maker.leave()).toBe(false);
    await going;
    expect([await maker.leave(), maker.pid, existsSync(join(home, 'media.pid'))]).toEqual([true, null, false]);
  }, 20_000);
});

describe('requests for images', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUg==', 'base64');
  const problem = (body: Record<string, unknown>, images?: Buffer[], model = klein) => { try { pictureWish(model, body, images); return 'fine'; } catch (e) { return `${(e as { code: string }).code}: ${(e as Error).message}`; } };
  it('fill in what the model recommends, and keep what was asked for', () => {
    expect(pictureWish(klein, { prompt: ' A harbour ' })).toMatchObject({ prompt: 'A harbour', width: 1024, height: 1024, steps: 4, guidance: 1, count: 1, format: 'png', images: [] });
    // Forms send numbers as text.
    expect(pictureWish(klein, { prompt: 'x', n: '2', steps: '8', guidance: '2.5', seed: '5', size: '768x1000', output_format: 'webp' })).toMatchObject({ count: 2, steps: 8, guidance: 2.5, seed: 5, width: 768, height: 1008, format: 'webp' });
    expect(pictureWish(klein, { prompt: 'x' }).seed).not.toBe(pictureWish(klein, { prompt: 'x' }).seed);
    expect(sizeFor({ size: 'auto' }, klein.recipe)).toEqual([1024, 1024]);
  });
  it('take every size that OpenAI names, its own sizes up to 3840 x 2160, and the nearest one for the model', () => {
    const sd = { ...klein, recipe: { ...klein.recipe, guidance: 7.5, steps: 20, width: 512, height: 512, multiple: 64 } };
    for (const size of ['256x256', '512x512', '1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792', '1536x864', '3840x2160']) expect(sizeFor({ size }, klein.recipe).join('x'), size).toBe(size);
    expect(sizeFor({ size: '1536x864' }, sd.recipe)).toEqual([1536, 896]);
    expect(sizeFor({ width: 768, height: '512' }, sd.recipe)).toEqual([768, 512]);
    expect(sizeFor({ height: 768 }, sd.recipe)).toEqual([512, 768]);
    // The shape of the picture that is changed, with as many pixels as the model likes.
    expect(sizeFor({}, sd.recipe, [3000, 2000])).toEqual([640, 448]);
  });
  it('take steps by any of their names, and quality as more or fewer steps', () => {
    const sd = { ...klein, recipe: { ...klein.recipe, guidance: 7.5, steps: 20 } };
    expect(['low', 'medium', 'auto', 'high', 'max'].map((quality) => pictureWish(sd, { prompt: 'x', quality }).steps)).toEqual([12, 20, 20, 30, 40]);
    expect(pictureWish(klein, { prompt: 'x', quality: 'max' }).steps).toBe(4);
    expect(pictureWish(sd, { prompt: 'x', quality: 'low', num_inference_steps: 33, guidance_scale: 3, output_compression: 60, seed: -1 })).toMatchObject({ steps: 33, guidance: 3, compression: 60, seed: expect.any(Number) });
  });
  it('know how large a picture is', () => {
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from([0, 0, 3, 0, 0, 0, 2, 0])]);
    const jpeg = Buffer.from('ffd8ffe000040000ffc0001108020003000301', 'hex');
    const webp = Buffer.concat([Buffer.from('RIFF0000WEBPVP8X'), Buffer.alloc(8), Buffer.from([255, 2, 0, 255, 1, 0])]);
    expect([png, jpeg, webp, Buffer.from('RIFF')].map(sizeIn)).toEqual([[768, 512], [768, 512], [768, 512], null]);
  });
  it('say what is wrong', () => {
    expect(problem({})).toContain("'prompt' must say");
    expect(problem({ prompt: 'x', size: 'big' })).toContain('invalid_size');
    expect(problem({ prompt: 'x', size: '9000x9000' })).toContain('invalid_size');
    expect(problem({ prompt: 'x', size: '16x16' })).toContain('invalid_size');
    expect(problem({ prompt: 'x', n: 50 })).toBe("invalid_value: 'n' must be a whole number from 1 to 10.");
    expect(problem({ prompt: 'x', steps: 2.5 })).toContain("'steps' must be a whole number");
    expect(problem({ prompt: 'x', output_format: 'gif' })).toContain('Use png, jpeg or webp');
    expect(problem({ prompt: 'x'.repeat(33_000) })).toContain('this one has 33,000');
    expect(problem({ prompt: 'x', response_format: 'url' })).toContain('b64_json');
    expect(problem({ prompt: 'x' }, [Buffer.from('<svg onload=x>')])).toContain('This is not a picture');
    // One that cannot follow several pictures starts from one.
    expect(problem({ prompt: 'x' }, [PNG], other)).toBe('fine');
    expect(problem({ prompt: 'x' }, [PNG, PNG], other)).toContain('Other can change one picture at a time');
    expect(problem({ prompt: 'x', quality: 'best' })).toContain("'quality' can be auto, standard, medium, low, high, hd, xhigh, max.");
    expect(problem({ prompt: 'x', background: 'transparent' })).toContain('without transparent parts');
    expect(problem({ prompt: 'x' }, [PNG])).toBe('fine');
  });
  it('are answered in the form of OpenAI', () => {
    expect(pictureAnswer([{ data: Buffer.from('a') }, { data: Buffer.from('b') }], wish('x', { n: 2 }), 'klein')).toMatchObject({ created: expect.any(Number), data: [{ b64_json: 'YQ==', seed: 7 }, { b64_json: 'Yg==', seed: 8 }], output_format: 'png', size: '512x512' });
  });
});
