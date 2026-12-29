import { spawn, spawnSync } from 'node:child_process';
import { Client, ProtocolError, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio';
import type { McpServer, ServerState, ToolInfo, ToolResult } from '../../src/lib/backend/agents.ts';
import { identity } from '../../src/lib/identity.ts';

/** The first start of a server often downloads it. */
const START = 180_000;
const ANSWER = 120_000;
interface Line { client: Client; tools: ToolInfo[]; /** Of a program on this PC. */ pid: number | null }

/** Asks a program to end by closing its input, and ends it with everything it started when it does not. npx starts the server as a program of its own. */
async function end({ client, pid }: Pick<Line, 'client' | 'pid'>) {
  const timer = pid === null ? undefined : setTimeout(() => spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }), 1200);
  await client.close().catch(() => {});
  clearTimeout(timer);
}

/** Connections to MCP servers. Each is made when it is first needed, and kept. */
export class Servers {
  readonly #lines = new Map<string, Promise<Line>>();
  readonly #states = new Map<string, ServerState>();
  readonly #pids = new Set<number>();

  constructor(readonly known: () => McpServer[]) {}

  state(id: string): ServerState { return this.#states.get(id) ?? { id, state: 'off', tools: [] }; }

  async connect(id: string): Promise<ServerState> {
    await this.#line(id).catch(() => {});
    return this.state(id);
  }

  async drop(id: string) {
    const line = this.#lines.get(id);
    this.#lines.delete(id);
    this.#states.delete(id);
    await line?.then(end).catch(() => {});
  }

  /** The app ends, so there is no time to wait. */
  close() {
    for (const pid of this.#pids) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    this.#pids.clear();
    this.#lines.clear();
  }

  async use(id: string, name: string, input: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const ask = async () => (await this.#line(id)).client.callTool({ name, arguments: input }, { signal, timeout: ANSWER });
    const result = await ask().catch(async (error: Error) => {
      // A server at an address may have been started again since, and then knows nothing of this connection. The tool did not run.
      if (signal.aborted || !this.known().find((s) => s.id === id)?.url || !/fetch failed|session|HTTP 404/i.test(error.message)) throw error;
      await this.drop(id);
      return ask();
    });
    const { text, media } = written(result as { content?: unknown; structuredContent?: unknown });
    if ((result as { isError?: boolean }).isError) throw new Error(text || 'The tool failed without a reason.');
    return { text: text || (media?.length ? '' : 'Done, without output.'), media };
  }

  #line(id: string): Promise<Line> {
    const open = this.#lines.get(id);
    if (open) return open;
    const server = this.known().find((s) => s.id === id);
    if (!server) return Promise.reject(new Error('This server was removed.'));
    this.#states.set(id, { id, state: 'starting', tools: [] });
    const line = this.#open(server);
    this.#lines.set(id, line);
    line.then(({ client, tools, pid }) => {
      if (this.#lines.get(id) !== line) return void end({ client, pid });
      this.#states.set(id, { id, state: 'ready', tools });
    }, (error: Error) => {
      if (this.#lines.get(id) !== line) return;
      this.#lines.delete(id);
      this.#states.set(id, { id, state: 'failed', error: error.message, tools: [] });
    });
    return line;
  }

  /**
   * Nearly every server knows the older way to say hello, and a program that does not says so at once.
   * Asking for the protocol first would start each program twice, and cut off the download of its first start.
   */
  async #open(server: McpServer): Promise<Line> {
    if (server.url) return this.#greet(server, 'auto');
    return this.#greet(server, 'legacy').catch((error: Error) => { if (error.cause instanceof ProtocolError) return this.#greet(server, 'auto'); throw error; });
  }

  async #greet(server: McpServer, mode: 'auto' | 'legacy'): Promise<Line> {
    let said = '';
    const transport = server.url
      ? new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers ?? {} } })
      : new StdioClientTransport({ command: server.command!, args: server.args ?? [], env: { ...getDefaultEnvironment(), ...server.env }, stderr: 'pipe' });
    if (transport instanceof StdioClientTransport) transport.stderr?.on('data', (chunk: Buffer) => { said = (said + chunk.toString('utf8')).slice(-2000); });
    const client = new Client({ name: identity.name, version: '1' }, { versionNegotiation: { mode } });
    const pidOf = () => (transport instanceof StdioClientTransport ? transport.pid : null);
    const gone = (pid: number | null) => { if (pid !== null) this.#pids.delete(pid); };
    let pid: number | null = null;
    // Known while it starts, so that it also ends when the app is closed meanwhile.
    const watch = setInterval(() => { pid ??= pidOf(); if (pid !== null) { this.#pids.add(pid); clearInterval(watch); } }, 50);
    try {
      await client.connect(transport, { timeout: server.url ? 60_000 : START });
      pid ??= pidOf();
      if (pid !== null) this.#pids.add(pid);
      const tools: ToolInfo[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor === undefined ? {} : { cursor }, { timeout: 60_000 });
        // Hints of the server about safety are not to be trusted, so everything asks first.
        for (const tool of page.tools) tools.push({ from: `mcp:${server.id}`, name: tool.name, description: tool.description ?? tool.title ?? '', schema: tool.inputSchema as Record<string, unknown>, risky: true });
        cursor = page.nextCursor;
      } while (cursor !== undefined && tools.length < 1000);
      const known = this.#lines.get(server.id);
      client.onclose = () => { gone(pid); if (this.#lines.get(server.id) === known) { this.#lines.delete(server.id); this.#states.set(server.id, { ...this.state(server.id), state: 'off' }); } };
      return { client, tools, pid };
    } catch (error) {
      await end({ client, pid });
      gone(pid);
      throw new Error(reason(server, error as Error, said), { cause: error });
    } finally { clearInterval(watch); }
  }
}

function reason(server: McpServer, error: Error, said: string): string {
  const last = said.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-3).join('\n');
  if (server.url) return /fetch failed|ECONNREFUSED|ENOTFOUND/i.test(error.message) ? `${server.name} does not answer at ${server.url}. Check that it is running and that the address is right.` : /401|403|unauthorized/i.test(error.message) ? `${server.name} refused the connection. It may need a key under Headers.` : `${server.name} could not be reached: ${error.message}`;
  if ((error as NodeJS.ErrnoException).code === 'ENOENT' || /not recognized|ENOENT/i.test(last)) return `The program '${server.command}' was not found. Install it first${/^(npx|node|npm)/.test(server.command ?? '') ? ' (it comes with Node.js)' : /^uvx?$/.test(server.command ?? '') ? ' (it comes with uv for Python)' : ''}.`;
  return `${server.name} did not start: ${last || error.message}`;
}

/** The parts of an answer: what can be read, and the pictures and sounds. */
export function written({ content, structuredContent }: { content?: unknown; structuredContent?: unknown }): ToolResult {
  const parts = (Array.isArray(content) ? content : []) as { type: string; text?: string; data?: string; mimeType?: string; uri?: string; name?: string; resource?: { text?: string; uri?: string } }[];
  const media = parts.filter((p) => (p.type === 'image' || p.type === 'audio') && p.data).map((p) => `data:${p.mimeType ?? (p.type === 'image' ? 'image/png' : 'audio/wav')};base64,${p.data}`);
  const text = parts.map((p) => (p.type === 'text' ? p.text : p.type === 'resource' ? p.resource?.text ?? p.resource?.uri : p.type === 'resource_link' ? `${p.name ?? ''} ${p.uri}`.trim() : '') ?? '').filter(Boolean).join('\n').trim();
  return { text: text || (structuredContent === undefined ? '' : JSON.stringify(structuredContent)), ...(media.length ? { media } : {}) };
}
