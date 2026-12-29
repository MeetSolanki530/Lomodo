// @vitest-environment node
import { spawn } from 'node:child_process';
import { expect, it } from 'vitest';
import { Awake } from '../../bridge/awake.ts';
import { crashed } from '../../bridge/engine/engine.ts';

it('keeps the PC awake while there is work, and lets go a little later', async () => {
  const started: ReturnType<typeof spawn>[] = [];
  const start = () => { const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }); started.push(child); return child; };
  const awake = new Awake();
  awake.tick(false, start);
  expect(started).toHaveLength(0);
  for (const busy of [true, true, false, true]) awake.tick(busy, start);
  expect(started).toHaveLength(1);
  const gone = new Promise((r) => started[0]!.once('exit', r));
  for (let i = 0; i < 11; i++) awake.tick(false, start);
  await gone;
  awake.tick(true, start);
  expect(started).toHaveLength(2);
  const second = new Promise((r) => started[1]!.once('exit', r));
  awake.close();
  await second;
});

it('knows a crash of the graphics driver from another failure', () => {
  expect([0xc0000005, 0xc0000409, -1073741819].map((code) => crashed(code, []))).toEqual([true, true, true]);
  expect(crashed(1, ['ggml_cuda_compute_forward: CUDA error: device lost'])).toBe(true);
  expect([crashed(1, ['error: failed to load model']), crashed(0, []), crashed(null, [])]).toEqual([false, false, false]);
});
