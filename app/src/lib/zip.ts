/** ZIP files, read and written without a package. Works in the page and in the service. */
export interface Entry { path: string; data: Uint8Array<ArrayBuffer> }
export interface Limits { files: number; bytes: number }

const END = 0x06054b50;
const [CENTRAL, LOCAL] = [0x02014b50, 0x04034b50];
const broken = () => new Error('This is no ZIP file that can be read.');

async function unpack(data: Uint8Array<ArrayBuffer>, most: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw broken(); });
    if (done) break;
    // What the file says about its size is not trusted.
    if ((size += value.length) > most) { void reader.cancel(); throw new Error('This ZIP file is larger inside than it says.'); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

/** Every file inside, with its path as it is written there. 'only' picks some of them. */
export async function readZip(data: Uint8Array<ArrayBuffer>, limits: Limits, only: (path: string) => boolean = () => true): Promise<Entry[]> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = data.length - 22;
  while (end >= 0 && end > data.length - 65_558 && view.getUint32(end, true) !== END) end--;
  if (end < 0 || view.getUint32(end, true) !== END) throw broken();
  const count = view.getUint16(end + 10, true);
  if (count > limits.files) throw new Error(`This ZIP file has ${count} files. ${limits.files} are possible.`);
  const files: Entry[] = [];
  let left = limits.bytes;
  try {
    for (let i = 0, at = view.getUint32(end + 16, true); i < count; i++) {
      if (view.getUint32(at, true) !== CENTRAL) throw broken();
      const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)];
      const [packed, size] = [view.getUint32(at + 20, true), view.getUint32(at + 24, true)];
      const [name, extra, note] = [view.getUint16(at + 28, true), view.getUint16(at + 30, true), view.getUint16(at + 32, true)];
      const kind = (view.getUint32(at + 38, true) >>> 28) & 15;
      const start = view.getUint32(at + 42, true);
      const path = new TextDecoder().decode(data.subarray(at + 46, at + 46 + name)).replaceAll('\\', '/');
      at += 46 + name + extra + note;
      if (path.endsWith('/') || !only(path)) continue;
      if (flags & 1) throw new Error('This ZIP file has a password. Unpack it first.');
      if (kind === 10) throw new Error(`'${path}' is a link to another place, which is not allowed.`);
      if (method !== 0 && method !== 8) throw new Error(`'${path}' is packed in a way that is not known here.`);
      if (size > left) throw new Error(`This ZIP file holds more than ${Math.floor(limits.bytes / 1024 ** 2)} MB.`);
      if (view.getUint32(start, true) !== LOCAL) throw broken();
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      const raw = data.slice(from, from + packed);
      const content = method ? await unpack(raw, size) : raw;
      left -= content.length;
      files.push({ path, data: content });
    }
  } catch (error) { throw error instanceof RangeError ? broken() : error; }
  return files;
}

const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const checksum = (data: Uint8Array) => { let c = 0xffffffff; for (const byte of data) c = table[(c ^ byte) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Not packed smaller, because these are a few small texts. */
export function writeZip(files: { path: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  for (const { path, data } of files) {
    const name = new TextEncoder().encode(path);
    const sum = checksum(data);
    const head = new Uint8Array(30 + name.length);
    const first = new DataView(head.buffer);
    first.setUint32(0, LOCAL, true); first.setUint16(4, 20, true); first.setUint16(6, 0x800, true); first.setUint32(10, 0x21 << 16, true); first.setUint32(14, sum, true); first.setUint32(18, data.length, true); first.setUint32(22, data.length, true); first.setUint16(26, name.length, true);
    head.set(name, 30);
    const entry = new Uint8Array(46 + name.length);
    const second = new DataView(entry.buffer);
    second.setUint32(0, CENTRAL, true); second.setUint16(4, 20, true); second.setUint16(6, 20, true); second.setUint16(8, 0x800, true); second.setUint32(12, 0x21 << 16, true); second.setUint32(16, sum, true); second.setUint32(20, data.length, true); second.setUint32(24, data.length, true); second.setUint16(28, name.length, true); second.setUint32(42, at, true);
    entry.set(name, 46);
    parts.push(head, data);
    list.push(entry);
    at += head.length + data.length;
  }
  const last = new Uint8Array(22);
  const view = new DataView(last.buffer);
  view.setUint32(0, END, true); view.setUint16(8, files.length, true); view.setUint16(10, files.length, true); view.setUint32(12, list.reduce((n, e) => n + e.length, 0), true); view.setUint32(16, at, true);
  const all = [...parts, ...list, last];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const part of all) { out.set(part, to); to += part.length; }
  return out;
}
