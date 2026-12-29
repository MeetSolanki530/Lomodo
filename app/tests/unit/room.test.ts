// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseGguf } from '../../bridge/models/gguf.ts';
import { talkOf } from '../../bridge/models/library.ts';
import type { Status } from '../../src/lib/backend/types.ts';
import { placeNow, roomFor } from '../../src/lib/room.ts';
import { makeGguf } from '../fixtures/gguf.ts';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

describe('the memory of a conversation', () => {
  // The numbers of the engine for these files, from its own log (b13368).
  it('is that of the engine for LFM3 Omni: 96 MB at 8K, 768 MB at 64K, and 7.5 MB that never grow', () => {
    const kinds = Array.from({ length: 24 }, (_, i) => (i < 13 ? 'none' : i < 19 ? 'whole' : 'near'));
    const talk = talkOf(parseGguf(makeGguf({
      'general.architecture': 'lfm3', 'lfm3.block_count': 24, 'lfm3.embedding_length': 2048, 'lfm3.attention.head_count': 16, 'lfm3.attention.key_length': 128, 'lfm3.attention.value_length': 128,
      'lfm3.attention.sliding_window': 256, 'lfm3.attention.head_count_kv': kinds.map((k) => (k === 'none' ? 0 : 4)), 'lfm3.attention.sliding_window_pattern': kinds.map((k) => Number(k === 'near')),
    })))!;
    expect([8192 * talk.each, 65536 * talk.each, talk.fixed].map((n) => n / MB)).toEqual([96, 768, 7.5]);
  });
  it('is that of the engine for Gemma 4, where layers share their memory: 48 MB at 8K, 384 MB at 64K, and 12 MB', () => {
    const talk = talkOf(parseGguf(makeGguf({
      'general.architecture': 'gemma4', 'gemma4.block_count': 35, 'gemma4.embedding_length': 1536, 'gemma4.attention.head_count': 8, 'gemma4.attention.head_count_kv': 1, 'gemma4.attention.key_length': 512, 'gemma4.attention.value_length': 512,
      'gemma4.attention.key_length_swa': 256, 'gemma4.attention.value_length_swa': 256, 'gemma4.attention.sliding_window': 512, 'gemma4.attention.shared_kv_layers': 20,
      'gemma4.attention.sliding_window_pattern': Array.from({ length: 35 }, (_, i) => Number(i % 5 !== 4)),
    })))!;
    expect([8192 * talk.each, 65536 * talk.each, talk.fixed].map((n) => n / MB)).toEqual([48, 384, 12]);
  });
  it('works for a plain model, and is unknown without its facts', () => {
    // Llama 3.1 8B: 1 GB at 8K, as its log says.
    const talk = talkOf({ 'general.architecture': 'llama', 'llama.block_count': 32, 'llama.embedding_length': 4096, 'llama.attention.head_count': 32, 'llama.attention.head_count_kv': 8 })!;
    expect((8192 * talk.each) / GB).toBe(1);
    expect(talkOf({ 'general.architecture': 'llama' })).toBeNull();
    expect(talkOf({ 'general.architecture': 'bert', 'bert.block_count': 6, 'bert.attention.causal': false })).toBeNull();
  });
});

describe('where a model would run now', () => {
  const model = { bytes: 2.2 * GB, talk: { fixed: 8 * MB, each: 12_288 } };
  const now = (used: number, ramUsed = 8, state: Status['state'] = 'stopped') => ({ state, memoryTotal: 4 * GB, memoryUsed: used * GB, ramTotal: 16 * GB, ramUsed: ramUsed * GB }) as Status;
  it('counts the length of the context', () => {
    expect([8192, 32768, 65536].map((n) => placeNow(model, now(0.4), n, null))).toEqual(['gpu', 'gpu', 'split']);
    expect(roomFor(model, 65536)).toBeGreaterThan(roomFor(model, 8192) + 700 * MB);
  });
  it('sees what other programs use, and that the model in use leaves', () => {
    expect(placeNow(model, now(2.5), 8192, null)).toBe('split');
    expect(placeNow(model, now(3, 8, 'running'), 8192, model)).toBe('gpu');
    expect(placeNow(model, now(3.5, 15), 8192, null)).toBe('none');
  });
  it('says nothing without a graphics card, unless there is too little memory', () => {
    const plain = { ...now(0), memoryTotal: 0, memoryUsed: 0 };
    expect(placeNow(model, plain, 8192, null)).toBeNull();
    expect(placeNow(model, { ...plain, ramUsed: 14 * GB }, 8192, null)).toBe('none');
    expect(placeNow(model, { ...plain, ramTotal: 0 }, 8192, null)).toBeNull();
  });
});
