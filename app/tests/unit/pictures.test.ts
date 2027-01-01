// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { onDisk, partNames } from '../../bridge/media/heads.ts';
import { familyOf, forAll, recipeOf, wholeBytes, FAMILIES } from '../../src/lib/pictures.ts';

const home = mkdtempSync(join(tmpdir(), 'heads-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const put = (name: string, data: Buffer) => { const file = join(home, name); writeFileSync(file, data); return onDisk(file); };
const big = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const small = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const text = (s: string) => Buffer.concat([big(Buffer.byteLength(s)), Buffer.from(s)]);
const safe = (names: string[], more: object = {}) => { const head = Buffer.from(JSON.stringify({ __metadata__: { format: 'pt' }, ...Object.fromEntries(names.map((n) => [n, { dtype: 'F16', shape: [1], data_offsets: [0, 2] }])), ...more })); return Buffer.concat([big(head.length), head, Buffer.alloc(64)]); };
const gguf = (names: string[], words = 0) => Buffer.concat([Buffer.from('GGUF'), small(3), big(names.length), big(2), text('general.architecture'), small(8), text('cosmos'), text('tokens'), small(9), small(8), big(words), ...Array.from({ length: words }, (_, i) => text(`word number ${i}`)),
  ...names.map((n) => Buffer.concat([text(n), small(2), big(4), big(4), small(1), big(0)]))]);
// As they stand in the real files (looked at on 2027-01-01).
const ANIMA = ['blocks.0.adaln_modulation_cross_attn.1.weight', 'blocks.0.mlp.layer1.weight', 'llm_adapter.blocks.0.norm1.weight'];
const VEGA = ['conditioner.embedders.0.transformer.text_model.embeddings.position_embedding.weight', 'conditioner.embedders.1.model.ln_final.bias', 'first_stage_model.decoder.conv_in.bias', 'model.diffusion_model.input_blocks.0.0.bias'];
const SD1 = ['alphas_cumprod', 'cond_stage_model.transformer.text_model.embeddings.position_embedding.weight', 'first_stage_model.decoder.conv_in.bias', 'model.diffusion_model.input_blocks.0.0.bias'];

describe('image models are known by what is in them', () => {
  it('in GGUF and in safetensors, also with a long list of words before it', async () => {
    expect(await partNames(put('a.gguf', gguf(ANIMA)))).toEqual(ANIMA);
    expect(await partNames(put('long.gguf', gguf(ANIMA, 90_000)))).toEqual(ANIMA);
    expect(await partNames(put('v.safetensors', safe(VEGA)))).toEqual(VEGA);
  });
  it('without reading the words of a chat model', async () => {
    const read: number[] = [];
    const chat = Buffer.from(gguf(['token_embd.weight'], 90_000).toString('latin1').replace('\x06\0\0\0\0\0\0\0cosmos', '\x05\0\0\0\0\0\0\0llama'), 'latin1');
    const from = put('chat.gguf', chat);
    expect(await partNames(async (a, b) => { read.push(b - a); return from(a, b); })).toEqual([]);
    expect(read).toEqual([16, 1024 ** 2]);
  });
  it('by their kind, and everything else is none', () => {
    expect([ANIMA, VEGA, SD1].map((n) => familyOf(n)?.id)).toEqual(['anima', 'sdxl', 'sd1']);
    // A chat model, half a model, and a patch for one.
    for (const other of [['token_embd.weight', 'blk.0.attn_k.weight'], VEGA.slice(0, 2), ['lora_unet_down_blocks_0.lora_up.weight'], []]) expect(familyOf(other)).toBeNull();
  });
  it('and broken or strange files are refused, without filling the memory', async () => {
    const bad = [Buffer.from('GGUF'), gguf(ANIMA).subarray(0, 90), Buffer.from('<html>not found</html>'), Buffer.alloc(0), Buffer.concat([big(2 ** 40), Buffer.from('{}')]), Buffer.concat([big(20), Buffer.from('{"a": broken}        ')])];
    for (const [i, data] of bad.entries()) await expect(partNames(put(`bad${i}`, data)), String(i)).rejects.toThrow();
  });
  it('fast ones get few steps, and the size counts all files', () => {
    const sdxl = FAMILIES.find((f) => f.id === 'sdxl')!;
    expect([recipeOf(sdxl, 'SDXL-base'), recipeOf(sdxl, 'sdxl_lightning_8step'), recipeOf(sdxl, 'sdxl-turbo')].map((r) => [r.steps, r.guidance])).toEqual([[20, 5], [8, 1], [4, 1]]);
    expect(wholeBytes(1_421_648_000, FAMILIES[0]!)).toBe(2_072_159_206);
    for (const { partners, recipe } of FAMILIES) { expect(recipe.width % recipe.multiple).toBe(0); for (const p of partners) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/); }
  });
  it('pages for adults only are not offered', () => {
    expect(['maker/WAI-NSFW-SDXL', 'maker/nude-mix'].map((id) => forAll(id))).toEqual([false, false]);
    expect([forAll('maker/mix', ['not-for-all-audiences']), forAll('segmind/Segmind-Vega', ['text-to-image'])]).toEqual([false, true]);
  });
});
