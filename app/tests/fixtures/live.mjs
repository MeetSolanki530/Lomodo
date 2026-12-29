// Live voice like that of llama-server, for the fake engine. Answers each question with its length and a tone.
import { createHash } from 'node:crypto';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function live(request, socket) {
  const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.on('error', () => {});
  const send = (event) => {
    const body = Buffer.from(JSON.stringify(event));
    const head = body.length < 126 ? Buffer.from([0x81, body.length]) : body.length < 65536 ? Buffer.from([0x81, 126, body.length >> 8, body.length & 255]) : null;
    if (!socket.destroyed) socket.write(Buffer.concat([head, body]));
  };
  let heard = 0;
  let silent = false;
  let asked = 0;
  let questions = 0;
  let answer = null;
  let typed = '';
  const done = (status, output_tokens) => { answer = null; send({ type: 'response.done', response: { status, usage: { output_tokens } } }); };
  async function speak() {
    const mine = (answer = {});
    const tone = Buffer.alloc(4800);
    for (let i = 0; i < 2400; i++) tone.writeInt16LE(Math.round(3000 * Math.sin(i / 8)), i * 2);
    send({ type: 'response.created' });
    // The second question asks for something in a language it cannot speak.
    const text = typed ? `You typed ${typed}.` : questions === 2 ? 'હું તમારી સાથે વાત કરું છું.' : `Question ${questions} had ${(asked / 48_000).toFixed(1)} seconds.`;
    typed = '';
    for (const word of text.split(/(?= )/)) send({ type: 'response.output_text.delta', delta: word });
    if (silent) return done('completed', 10);
    // The third answer is a long one.
    for (let i = 0; i < (questions === 3 ? 200 : 10); i++) {
      await wait(20);
      if (answer !== mine) return;
      send({ type: 'response.output_audio.delta', delta: tone.toString('base64') });
    }
    done('completed', 40);
  }
  const on = {
    'session.update': ({ session }) => { silent = !session.output_modalities.includes('audio'); send({ type: 'session.updated', session }); },
    'input_audio_buffer.append': ({ audio }) => { heard += Buffer.from(audio, 'base64').length; },
    'input_audio_buffer.clear': () => { heard = 0; send({ type: 'input_audio_buffer.cleared' }); },
    'input_audio_buffer.commit': () => { asked = heard; heard = 0; send({ type: 'input_audio_buffer.committed' }); },
    'conversation.item.create': ({ item }) => { typed = item.content[0].text; send({ type: 'conversation.item.added', item }); },
    'response.create': () => { questions++; void speak(); },
    'response.cancel': () => { if (answer) done('cancelled', 20); },
  };
  let pending = Buffer.alloc(0);
  socket.on('data', (data) => {
    pending = Buffer.concat([pending, data]);
    for (;;) {
      if (pending.length < 2) return;
      const short = pending[1] & 127;
      const start = short === 126 ? 4 : short === 127 ? 10 : 2;
      if (pending.length < start + 4) return;
      const size = short === 126 ? pending.readUInt16BE(2) : short === 127 ? Number(pending.readBigUInt64BE(2)) : short;
      if (pending.length < start + 4 + size) return;
      const mask = pending.subarray(start, start + 4);
      const body = Buffer.from(pending.subarray(start + 4, start + 4 + size)).map((byte, i) => byte ^ mask[i % 4]);
      const kind = pending[0] & 15;
      pending = pending.subarray(start + 4 + size);
      if (kind === 8) return socket.end(Buffer.from([0x88, 0]));
      if (kind !== 1) continue;
      const event = JSON.parse(body.toString());
      if (on[event.type]) on[event.type](event);
      else send({ type: 'error', error: { message: `unknown event type: ${event.type}` } });
    }
  });
}
