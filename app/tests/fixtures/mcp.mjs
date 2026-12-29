// A small MCP server over stdin and stdout, as of the 2025 protocol. Used by the tests only.
import { createInterface } from 'node:readline';
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
if (process.argv.includes('broken')) { console.error('Missing the word HARBOUR_TOKEN'); process.exit(3); }
const tools = [
  { name: 'tide', description: 'Tells the tide of a harbour.', inputSchema: { type: 'object', properties: { harbour: { type: 'string' } }, required: ['harbour'] } },
  { name: 'fail', description: 'Always fails.', inputSchema: { type: 'object', properties: {} } },
];
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params = {} } = JSON.parse(line);
  if (id === undefined) return;
  if (method === 'initialize') return send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'harbour', version: '1' } } });
  // The list comes in two pages.
  if (method === 'tools/list') return send({ id, result: params.cursor ? { tools: tools.slice(1) } : { tools: tools.slice(0, 1), nextCursor: 'more' } });
  if (method === 'tools/call') {
    const ok = params.name === 'tide';
    return send({ id, result: { content: [{ type: 'text', text: ok ? `High tide in ${params.arguments.harbour} at 04:10. ${process.env.HARBOUR ?? ''}`.trim() : 'The sensor is wet.' }], isError: !ok } });
  }
  send({ id, error: { code: -32601, message: 'Method not found' } });
});
