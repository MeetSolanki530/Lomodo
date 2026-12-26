import { createHash } from 'node:crypto';
import { type Socket, connect, createServer } from 'node:net';
import { resolve } from 'node:path';

/** Either this program runs the service, or it found the one that already does. */
export type Seat = { first: true; tell(address: string): void } | { first: false; address: string; other: Socket };

const pipeOf = (home: string) => `\\\\.\\pipe\\lomodo-${createHash('sha256').update(resolve(home).toLowerCase()).digest('hex').slice(0, 16)}`;

/** The one that runs, or null. Does not take the seat. */
export function findSeat(home: string): Promise<{ first: false; address: string; other: Socket } | null> {
  return new Promise((done) => {
    const other = connect(pipeOf(home));
    let text = '';
    const hear = (data: Buffer) => {
      text += data;
      if (!text.endsWith('\n')) return;
      other.off('data', hear).resume();
      done({ first: false, address: text.trim(), other });
    };
    other.on('data', hear).on('error', () => {}).once('close', () => done(null));
  });
}

/**
 * One service for each home folder: two would end each other's engine.
 * Windows removes the pipe when its owner is gone, also after a crash, so nothing can be left behind.
 */
export async function takeSeat(home: string): Promise<Seat> {
  for (let left = 20; ; left--) {
    let tell!: (address: string) => void;
    const address = new Promise<string>((done) => (tell = done));
    const server = createServer((socket) => {
      socket.on('error', () => {});
      void address.then((a) => socket.write(`${a}\n`));
    });
    const first = await new Promise<boolean>((done, fail) => {
      server.once('error', (error: NodeJS.ErrnoException) => (error.code === 'EADDRINUSE' ? done(false) : fail(error)));
      server.listen(pipeOf(home), () => done(true));
    });
    if (first) return { first, tell };
    const found = await findSeat(home);
    if (found) return found;
    // It ended between the two steps, so the seat is free now.
    if (!left) throw new Error('Another Lomodo is closing. Try again in a moment.');
    await new Promise((done) => setTimeout(done, 100));
  }
}
