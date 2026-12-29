// Stands in for "lomodo --dictate": says that the keys are held, then sends a sound, and writes down what it is told.
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const [file, ...does] = process.argv.slice(2);
createInterface({ input: process.stdin }).on('line', (line) => appendFileSync(file, `${line}\n`)).on('close', () => process.exit(0));
for (const what of does) {
  await new Promise((done) => setTimeout(done, 150));
  // A part of what is said, loud enough to be speech.
  if (what === 'part') { const part = Buffer.alloc(16_000); for (let i = 0; i < 8000; i++) part.writeInt16LE(Math.round(8000 * Math.sin(i / 6)), 2 * i); process.stdout.write('part 16000\n'); process.stdout.write(part); continue; }
  if (what === 'end') { process.stdout.write('sound 0\n'); continue; }
  if (what !== 'sound') { process.stdout.write(`${what}\n`); continue; }
  const sound = Buffer.alloc(16_000, 9);
  // In two parts, as a pipe may cut it.
  process.stdout.write('sound 16000\n');
  process.stdout.write(sound.subarray(0, 7001));
  setTimeout(() => process.stdout.write(sound.subarray(7001)), 30);
}
