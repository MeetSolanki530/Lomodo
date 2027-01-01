import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** More pages in the list of models, as the site describes them. */
export interface HubPage { id: string; kind?: string; task?: string; tags?: string[]; parameters?: number; updated?: string; files: HubFile[] }
export interface HubFile { path: string; data?: Buffer; size?: number; sha?: string }

/** Answers like the Hugging Face API for one model. `delay` slows each block of a file. */
export async function startHub(repo: string, files: HubFile[], delay = 0, more: HubPage[] = [], newest: { version: string; data: Buffer; digest?: string } | null = null) {
  const pages: HubPage[] = [{ id: repo, kind: 'llama', files }, ...more];
  const requests: string[] = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://hub');
    requests.push(`${url.pathname}${url.search} ${request.headers.range ?? ''}`.trim());
    const json = (body: unknown) => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    // The newest release of the app, as GitHub describes it.
    if (url.pathname === '/latest' && newest) {
      const name = `Lomodo_${newest.version}_x64-setup.exe`;
      return json({ tag_name: `v${newest.version}`, html_url: `http://${request.headers.host}/notes`, assets: [
        { name: `${name}.sha256`, size: 93, digest: null, browser_download_url: `http://${request.headers.host}/release/${name}.sha256` },
        { name, size: newest.data.length, digest: newest.digest ?? `sha256:${createHash('sha256').update(newest.data).digest('hex')}`, browser_download_url: `http://${request.headers.host}/release/${name}` },
      ] });
    }
    if (url.pathname === '/api/models') {
      const task = url.searchParams.get('pipeline_tag');
      const tags = url.searchParams.getAll('filter').filter((t) => t !== 'gguf');
      return json(pages.filter((p) => p.id.toLowerCase().includes(url.searchParams.get('search')!.toLowerCase()) && (!task || p.task === task) && tags.every((t) => p.tags?.includes(t)))
        .map((p) => ({ id: p.id, downloads: 12345, pipeline_tag: p.task, tags: p.tags, gguf: { architecture: p.kind, total: p.parameters }, lastModified: p.updated, siblings: p.files.map((f) => ({ rfilename: f.path })) })));
    }
    const one = pages.find((p) => url.pathname === `/api/models/${p.id}`);
    if (one) return json({ id: one.id, downloads: 0, pipeline_tag: one.task, tags: one.tags });
    const [, asked, folder = ''] = /^\/api\/models\/([^/]+\/[^/]+)\/tree\/main(?:\/(\w+))?$/.exec(url.pathname) ?? [];
    const page = pages.find((p) => asked === p.id);
    if (page) {
      // Like the site: files in folders are not in this list, and a folder has a list of its own.
      return json(page.files.filter((f) => (f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '') === folder).map((f) => ({ path: f.path, size: f.size ?? f.data!.length, lfs: { oid: f.sha ?? createHash('sha256').update(f.data ?? '').digest('hex'), size: f.size ?? f.data!.length } })));
    }
    const data = newest && url.pathname === `/release/Lomodo_${newest.version}_x64-setup.exe` ? newest.data : pages.flatMap((p) => p.files.map((f) => ({ ...f, at: `/${p.id}/resolve/main/${f.path}` }))).find((f) => url.pathname === f.at || url.pathname === `/release/${f.path}`)?.data;
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(request.headers.range ?? '') ?? [];
    if (!data || !from) return response.writeHead(404).end();
    response.writeHead(206);
    for (let at = Number(from); at <= Number(to) && !response.destroyed; at += 262_144) {
      response.write(data.subarray(at, Math.min(at + 262_144, Number(to) + 1)));
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests,
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
