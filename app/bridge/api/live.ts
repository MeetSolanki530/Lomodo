import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { connect } from 'node:net';
import { type Duplex, Transform } from 'node:stream';

/** A short text as a client sends it over a WebSocket. */
function message(text: string) {
  const bytes = Buffer.from(text);
  return Buffer.concat([Buffer.from([0x81, 0x80 | bytes.length, 0, 0, 0, 0]), bytes]);
}
const CANCEL = message('{"type":"response.cancel"}');
const GOODBYE = 0x88;

/**
 * Passes on what a client sends. The engine goes on with an answer although nobody listens any more,
 * so before the goodbye of the client it is told to stop.
 */
export function stopAtGoodbye(): Transform {
  let head: number[] = [];
  let left = 0;
  let done = false;
  return new Transform({
    transform(chunk: Buffer, _, next) {
      for (let i = 0; i < chunk.length && !done;) {
        if (left) {
          const step = Math.min(left, chunk.length - i);
          left -= step;
          i += step;
          continue;
        }
        if (!head.length && chunk[i] === GOODBYE) {
          done = true;
          this.push(chunk.subarray(0, i));
          this.push(CANCEL);
          this.push(chunk.subarray(i));
          return next();
        }
        head.push(chunk[i++]!);
        if (head.length < 2) continue;
        const short = head[1]! & 127;
        const wide = short === 126 ? 2 : short === 127 ? 8 : 0;
        if (head.length < 2 + wide + (head[1]! & 128 ? 4 : 0)) continue;
        left = wide ? head.slice(2, 2 + wide).reduce((n, byte) => n * 256 + byte, 0) : short;
        head = [];
      }
      this.push(chunk);
      next();
    },
  });
}

export const refuse = (socket: Duplex, status: string) => void socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);

/** The engine has one line and leaves a second client waiting without a word. A page cannot read a refusal, so it is told in an event. */
export function sayBusy(request: IncomingMessage, socket: Duplex) {
  const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  const event = Buffer.from('{"type":"error","error":{"code":"line_busy","message":"Another call is going on."}}');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.end(Buffer.concat([Buffer.from([0x81, event.length]), event, Buffer.from([GOODBYE, 0])]));
}

/** Joins a client to the live voice of the engine. */
export function join(request: IncomingMessage, socket: Duplex, head: Buffer, { url, key }: { url: string; key: string }, path: string) {
  const { hostname, port, host } = new URL(url);
  const inner = connect(Number(port), hostname, () => {
    const { origin: _, 'x-api-key': __, ...headers } = request.headers;
    const lines = Object.entries({ ...headers, host, authorization: `Bearer ${key}` }).map(([name, value]) => `${name}: ${value}`);
    inner.write(`${request.method} ${path} HTTP/1.1\r\n${lines.join('\r\n')}\r\n\r\n`);
    const said = stopAtGoodbye();
    said.write(head);
    inner.pipe(socket).pipe(said).pipe(inner, { end: false });
  });
  inner.on('error', () => socket.destroy());
  inner.on('close', () => socket.end());
  // A client that says nothing more is gone.
  socket.on('end', () => socket.destroy());
  socket.on('close', () => {
    // Also for a client that vanished without a goodbye. What still comes is thrown away, or the engine may not read this.
    if (inner.writable) inner.write(CANCEL);
    inner.resume();
    setTimeout(() => inner.destroy(), 1000).unref();
  });
}
