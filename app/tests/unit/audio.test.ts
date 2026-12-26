import { expect, it } from 'vitest';
import { spokenParts, toWav } from '../../src/lib/audio.ts';

it('speaks the words of an answer, not its marks or code', () => {
  expect(spokenParts('# Title\n\nUse **this** `name`.\n\n```js\nconst secret = 1;\n```\n\n- one\n- two')).toEqual(['Title', 'Use this name.', 'one', 'two']);
  expect(spokenParts('```\nonly code\n```')).toEqual([]);
});

it('cuts long text at sentences, and loses nothing', () => {
  const text = `${'This is a sentence with several words. '.repeat(20)}${'endless '.repeat(60)}`.trim();
  const parts = spokenParts(text);
  expect(parts.every((p) => p.length <= 220)).toBe(true);
  expect(parts.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
  expect(parts[0]!.endsWith('.')).toBe(true);
});

it('writes a valid WAV file', async () => {
  const wav = toWav(new Float32Array([0, 1, -1, 2]), 16000);
  const bytes = await new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(wav);
  });
  const data = new DataView(new Uint8Array(bytes).buffer);
  expect([data.byteLength, data.getUint32(24, true), data.getInt16(46, true), data.getInt16(48, true), data.getInt16(50, true)]).toEqual([52, 16000, 32767, -32767, 32767]);
});
