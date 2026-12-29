/** Packs samples as a 16-bit mono WAV file. */
export function wavBytes(samples: Float32Array, rate: number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true));
  return view.buffer;
}

/** The parts one after the other, as a WAV file in an address. */
export function wavAddress(parts: Float32Array[], rate: number): string {
  const all = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  const bytes = new Uint8Array(wavBytes(all, rate));
  let text = '';
  // In pieces, because a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  return `data:audio/wav;base64,${btoa(text)}`;
}

/** Reads a 16-bit WAV file as one channel. Null for any other sound. */
export function readWav(data: ArrayBuffer): { samples: Float32Array; rate: number } | null {
  const view = new DataView(data);
  const name = (at: number) => String.fromCharCode(...new Uint8Array(data, at, 4));
  if (data.byteLength < 44 || name(0) !== 'RIFF' || name(8) !== 'WAVE') return null;
  let rate = 0;
  let channels = 0;
  for (let at = 12; at + 8 <= data.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    const from = at + 8;
    if (name(at) === 'fmt ' && from + 16 <= data.byteLength) {
      const kind = view.getUint16(from, true);
      channels = view.getUint16(from + 2, true);
      rate = view.getUint32(from + 4, true);
      if (![1, 0xfffe].includes(kind) || view.getUint16(from + 14, true) !== 16 || !channels || !rate) return null;
    } else if (name(at) === 'data' && rate) {
      // Programs that write while recording may leave the size open.
      const count = Math.floor(Math.min(size, data.byteLength - from) / 2 / channels);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += view.getInt16(from + (i * channels + c) * 2, true);
        samples[i] = sum / channels / 0x8000;
      }
      return { samples, rate };
    }
    at = from + size + (size % 2);
  }
  return null;
}
