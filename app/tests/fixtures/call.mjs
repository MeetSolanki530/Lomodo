// Stands in for "lomodo --call": counts what it is told to play, and hears silence.
let [waiting, silenced] = [0, 0];
let got = Buffer.alloc(0);
process.stdin.on('data', (part) => {
  got = Buffer.concat([got, part]);
  while (got.length >= 5 && got.length >= 5 + got.readUInt32LE(1)) {
    const [kind, size] = [String.fromCharCode(got[0]), got.readUInt32LE(1)];
    if (kind === 'p') waiting += size / 2;
    if (kind === 's') { waiting = 0; silenced++; }
    got = got.subarray(5 + size);
  }
}).on('end', () => process.exit(0));
if (process.argv[2] === 'broken') { process.stderr.write('no microphone'); process.exit(1); }
setInterval(() => {
  waiting = Math.max(0, waiting - 1200);
  const block = Buffer.alloc(2408);
  block.writeUInt32LE(waiting, 0);
  block.writeFloatLE(waiting ? 0.1 : 0, 4);
  block.writeInt16LE(16384, 8);
  // Cut in the middle, as a pipe may do.
  process.stdout.write(block.subarray(0, 1001));
  process.stdout.write(block.subarray(1001));
}, 50);
