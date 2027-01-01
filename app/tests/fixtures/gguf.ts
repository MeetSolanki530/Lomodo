/** Builds a small GGUF file with facts and no weights. */
export function makeGguf(facts: Record<string, string | number | boolean | string[] | number[]>, padding = 0): Buffer {
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  const u64 = (n: number) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
  const text = (s: string) => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);
  const parts = [Buffer.from('GGUF'), u32(3), u64(0), u64(Object.keys(facts).length)];
  for (const [name, value] of Object.entries(facts)) {
    parts.push(text(name));
    if (Array.isArray(value) && typeof value[0] === 'number') parts.push(u32(9), u32(4), u64(value.length), ...value.map((n) => u32(Number(n))));
    else if (Array.isArray(value)) parts.push(u32(9), u32(8), u64(value.length), ...value.map((v) => text(String(v))));
    else if (typeof value === 'boolean') parts.push(u32(7), Buffer.from([Number(value)]));
    else if (typeof value === 'string') parts.push(u32(8), text(value));
    else parts.push(u32(4), u32(value));
  }
  return Buffer.concat([...parts, Buffer.alloc(padding, 7)]);
}

/** One with a name that begins with 'Wide' needs 3.1 GB for a conversation of 8K tokens. */
/** Its template knows no thinking. */
export const testPlain = (name: string) => makeGguf({ 'general.architecture': 'llama', 'general.name': name, 'llama.context_length': 32768, 'general.license': 'mit', 'tokenizer.chat_template': '{{ messages }}' });
export const testModel = (name: string, padding = 0) => makeGguf({
  ...(name.startsWith('Wide') ? { 'llama.block_count': 100, 'llama.embedding_length': 1024, 'llama.attention.head_count': 8 } : {}),
  'general.architecture': 'llama', 'general.name': name, 'tokenizer.ggml.tokens': ['a', 'bc', 'def'],
  'llama.context_length': 32768, 'general.license': 'mit', 'tokenizer.chat_template': '{% if enable_thinking %}',
}, padding);

/** Pooling 1 to 3 makes embeddings, 4 is a reranker. */
export const testEmbedder = (name: string, pooling = 1, more: Record<string, string | number | boolean> = {}) => makeGguf({
  'general.architecture': 'bert', 'general.name': name, 'bert.context_length': 2048, 'general.license': 'apache-2.0', 'tokenizer.chat_template': '{% if enable_thinking %}',
  ...(pooling ? { 'bert.pooling_type': pooling } : {}), ...more,
});

/** Answers typed questions. The type is one of the engine's own names. */
export const testDecider = (name: string, type: string, more: Record<string, string | number | boolean> = {}) => makeGguf({
  'general.architecture': 'llama', 'general.name': name, 'llama.context_length': 4096, 'general.license': 'apache-2.0', 'tokenizer.chat_template': '{% if enable_thinking %}', 'llama.decision.type': type, ...more,
});

/** The second file of a model: what it can see, hear and say. */
export const testHelper = (abilities: ('vision' | 'audio' | 'gen_audio')[], more: Record<string, string | string[]> = {}) =>
  makeGguf({ 'general.architecture': 'clip', 'clip.projector_type': 'lfm2', ...Object.fromEntries(abilities.map((a) => [`clip.has_${a}_encoder`, true])), ...more });

/** A model that only reads aloud, and the file with its voices. */
export const testVoice = (name: string) => makeGguf({ 'general.architecture': 'kokoro', 'general.name': name, 'general.tags': ['text-to-speech'], 'kokoro.context_length': 512, 'kokoro.attention.causal': false, 'general.license': 'apache-2.0' });
export const testVoiceHelper = () => makeGguf({ 'general.architecture': 'clip', 'clip.has_gen_audio_encoder': true, 'clip.gen.audio.projector_type': 'kokoro' });

/** A model that only writes down speech. */
export const testEars = (name: string) => makeGguf({ 'general.architecture': 'qwen3vl', 'general.name': name, 'general.tags': ['automatic-speech-recognition'], 'qwen3vl.context_length': 65536 });

/** The head of a Whisper file, in the format of whisper.cpp. */
export function testWhisper(padding = 0, { sound = 1500, width = 384 } = {}): Buffer {
  const numbers = [51_865, sound, width, 6, 4, 448, width, 6, 4, 80, 1009];
  const head = Buffer.alloc(48);
  head.write('lmgg', 'latin1');
  numbers.forEach((n, i) => head.writeInt32LE(n, 4 + 4 * i));
  return Buffer.concat([head, Buffer.alloc(padding, 7)]);
}

/** The head of an image model of the kind SDXL. */
export function testPictures(size = 0): Buffer {
  const names = ['conditioner.embedders.1.model.ln_final.bias', 'first_stage_model.decoder.conv_in.bias', 'model.diffusion_model.input_blocks.0.0.bias'];
  const head = Buffer.from(JSON.stringify(Object.fromEntries(names.map((n) => [n, { dtype: 'F16', shape: [1], data_offsets: [0, 2] }]))));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(head.length));
  return Buffer.concat([length, head, Buffer.alloc(Math.max(2, size))]);
}
