// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCKED, Previews } from '../../bridge/preview.ts';
import { type PrintJob, Printer } from '../../bridge/printer.ts';

const closers: (() => unknown)[] = [];
afterEach(() => { for (const close of closers.splice(0)) close(); });
async function open() {
  const pages = new Previews();
  const server = createServer((request, response) => pages.answer(request.url!.slice('/app'.length), response));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  closers.push(() => server.close());
  return { pages, get: (path: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`) };
}

describe('pages of a model', () => {
  it('are locked up by the browser, whatever they hold', async () => {
    const { pages, get } = await open();
    const answer = await get(pages.keep('<!DOCTYPE html>\n<title>x</title>'));
    const rules = answer.headers.get('content-security-policy')!;
    expect(rules).toBe(LOCKED);
    // No address of its own, so no cookie, no store and no call to the app.
    expect(rules).toContain('sandbox allow-scripts;');
    expect(rules).not.toMatch(/allow-same-origin|allow-popups|allow-top|allow-modals|allow-forms|allow-downloads|https?:/);
    for (const rule of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-src 'none'", "frame-ancestors 'self'"]) expect(rules).toContain(rule);
    expect([answer.headers.get('cache-control'), answer.headers.get('x-content-type-options')]).toEqual(['no-store', 'nosniff']);
    const html = await answer.text();
    // The type of the document stays first, and the lines are those of the model.
    expect(html).toMatch(/^<!DOCTYPE html><script>/);
    expect(html.split('\n')).toHaveLength(2);
  });
  it('are only there for a moment, and only under their own address', async () => {
    const { pages, get } = await open();
    const all = Array.from({ length: 14 }, (_, i) => pages.keep(`page ${i}`));
    expect(new Set(all).size).toBe(14);
    expect([(await get(all[0]!)).status, (await get(all[13]!)).status, (await get('/app/preview/../x')).status]).toEqual([404, 200, 404]);
    expect(() => pages.keep('x'.repeat(9 * 1024 ** 2))).toThrow('too large');
  });
});

describe('a PDF', () => {
  it('is made by the window, each with its own answer', async () => {
    const jobs: PrintJob[] = [];
    const printer = new Printer((job) => jobs.push(job));
    const [one, two] = [printer.print('/app/preview/a', 'C:\\a.pdf'), printer.print('/app/preview/b', 'C:\\b.pdf')];
    printer.printed('2 The disk is full.');
    printer.printed('1 ok');
    printer.printed('9 ok');
    printer.printed('nonsense');
    await expect(one).resolves.toBeUndefined();
    await expect(two).rejects.toThrow('The PDF couldn’t be made. The disk is full.');
    expect(jobs).toEqual([{ id: 1, page: '/app/preview/a', file: 'C:\\a.pdf' }, { id: 2, page: '/app/preview/b', file: 'C:\\b.pdf' }]);
  });
  it('says why not, without a window or when nothing comes', async () => {
    await expect(new Printer().print('/x', 'x')).rejects.toThrow('only be made in the window');
    await expect(new Printer(() => {}, 20).print('/x', 'x')).rejects.toThrow('It took too long.');
  });
});
