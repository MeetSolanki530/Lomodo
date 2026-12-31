// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { write } from '../../bridge/api/whisper.ts';
import { Library } from '../../bridge/models/library.ts';
import { isPack, packName } from '../../bridge/models/tiny.ts';
import { neededOf, placeStarters } from '../../bridge/starters.ts';
import { heardBy } from '../../src/lib/heard.ts';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'tiny-')); });
afterEach(() => rmSync(home, { recursive: true, force: true }));
const serve = async (answer: (path: string) => { status?: number; body: unknown }) => {
  const server = createServer((request, response) => { request.resume(); const { status = 200, body } = answer(request.url!); response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => server.close() };
};

describe('TinyASR', () => {
  it('is known by the names of its files, with the languages in them', () => {
    expect(['models/en-ru-uk.tzf.gz', 'gu-bn-pa-si-or-as.tzf.gz', 'yue.tzf.gz'].every(isPack)).toBe(true);
    expect(['tinylid.bin.gz', 'silero_vad.onnx.gz', 'archive.tar.gz', 'EN.tzf.gz.part0'].some(isPack)).toBe(false);
    expect(packName('gu-bn-pa-si-or-as.tzf.gz')).toBe('Gujarati, Bangla, Punjabi, Sinhala, Odia, Assamese');
  });
  it('stands in the library as a model for speech, and a broken file does not', () => {
    mkdirSync(join(home, 'TinyASR'));
    writeFileSync(join(home, 'TinyASR', 'hi-mr-ur.tzf.gz'), gzipSync('x'));
    writeFileSync(join(home, 'TinyASR', 'fr-de.tzf.gz'), 'no gzip');
    const [model, ...others] = new Library(() => home, () => {}).models();
    expect(others).toEqual([]);
    expect(model).toMatchObject({ id: 'TinyASR/hi-mr-ur.tzf.gz', name: 'TinyASR Hindi, Marathi, Urdu', short: 'tinyasr-hi-mr-ur', tiny: true, whisper: true, transcribes: true, chats: false, languages: ['hi', 'mr', 'ur'], licence: 'apache-2.0' });
  });
  it('lists its packs by language, without the other files of the page', async () => {
    const file = (path: string) => ({ path: `models/${path}`, size: 5, lfs: { oid: 'x' } });
    const paths: string[] = [];
    const hub = await serve((path) => { paths.push(path); return { body: path.includes('/tree/') ? [file('hi-mr-ur.tzf.gz'), file('tinylid.bin.gz'), file('fr-de.tzf.gz')] : { id: 'TelegramMessenger/TinyASR' } }; });
    try {
      const library = new Library(() => home, () => {}, hub.url);
      expect(await library.repoFiles('TelegramMessenger/TinyASR')).toMatchObject({ tiny: true, transcribes: true, helper: null, files: [{ path: 'models/fr-de.tzf.gz', quant: 'French, German' }, { quant: 'Hindi, Marathi, Urdu' }] });
      expect(paths.some((p) => p.endsWith('/tree/main/models'))).toBe(true);
    } finally { hub.close(); }
  });
  it('names the language that no pack here knows', async () => {
    const engine = await serve(() => ({ status: 422, body: { error: 'gu' } }));
    try { await expect(write(engine.url, new Blob(['x']), {}, AbortSignal.timeout(5000))).rejects.toThrow('This is Gujarati, and no TinyASR on this PC knows it.'); } finally { engine.close(); }
    const other = await serve(() => ({ body: { language: 'hi', duration: 1, text: 'नमस्ते', segments: [] } }));
    try { expect(await write(other.url, new Blob(['x']), {}, AbortSignal.timeout(5000))).toMatchObject({ language: 'hindi', text: 'नमस्ते' }); } finally { other.close(); }
  });
  it('offers the languages of all packs together', () => {
    const pack = (...languages: string[]) => ({ tiny: true, whisper: true, short: 't', languages });
    const all = [pack('en', 'hi'), pack('gu', 'en'), { languages: ['de'] }];
    expect(heardBy(all[0] as never, all)).toEqual(['en', 'gu', 'hi']);
    expect(heardBy({ whisper: true, short: 'whisper-tiny-en' }, all)).toEqual(['en']);
    expect(heardBy({ whisper: true, short: 'whisper-tiny' }, all).length).toBeGreaterThan(90);
  });
});

describe('the speech models of the installer', () => {
  const shelf = () => { const at = join(home, 'shelf'); mkdirSync(at); for (const n of ['en-es-it-pt.tzf.gz', 'ggml-tiny-q8_0.bin', 'other.txt']) writeFileSync(join(at, n), n); return at; };
  const place = (has: boolean, from: string) => placeStarters(join(home, 'mark'), join(home, 'models'), () => has, from);
  it('are put in place once, and stay away after they were deleted', () => {
    const from = shelf();
    expect(place(false, from)).toEqual(['en-es-it-pt.tzf.gz', 'ggml-tiny-q8_0.bin']);
    // They stay as long as there is no other model for speech.
    const [tiny, whisper] = ['TinyASR/en-es-it-pt.tzf.gz', 'whisper.cpp/ggml-tiny-q8_0.bin'].map((id) => ({ id, transcribes: true })) as [{ id: string; transcribes: boolean }, { id: string; transcribes: boolean }];
    expect([...neededOf(join(home, 'mark'), [tiny, whisper, { id: 'chat', transcribes: false }])].sort()).toEqual([tiny.id, whisper.id]);
    expect(neededOf(join(home, 'mark'), [tiny, whisper, { id: 'whisper.cpp/ggml-base-q5_1.bin', transcribes: true }]).size).toBe(0);
    expect(neededOf(join(home, 'nothing'), [tiny]).size).toBe(0);
    const file = join(home, 'models', 'TinyASR', 'en-es-it-pt.tzf.gz');
    expect(readFileSync(file, 'utf8')).toBe('en-es-it-pt.tzf.gz');
    rmSync(file);
    expect([place(false, from), existsSync(file)]).toEqual([[], false]);
  });
  it('leave a PC alone that has one already', () => {
    expect([place(true, shelf()), existsSync(join(home, 'models'))]).toEqual([[], false]);
  });
});
