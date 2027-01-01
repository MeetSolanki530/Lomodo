// Stands in for sd-server of stable-diffusion.cpp, by its API guide. Words in the prompt make it slow, crash or fail.
import { createServer } from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
const option = (name) => process.argv[process.argv.indexOf(name) + 1];
if (process.env.PICTURES_LOG) appendFileSync(process.env.PICTURES_LOG, `${JSON.stringify({ args: process.argv.slice(2), quiet: process.env.VK_LOADER_LAYERS_DISABLE })}\n`);
if (process.env.PICTURES_BROKEN) { console.error('[ERROR] model.cpp: not enough memory for the model'); process.exit(1); }
// The build with CUDA knows no key. Words in its surroundings make it fail.
const cuda = process.argv.includes('cuda0');
if (process.argv.includes('vulkan0') && process.env.PICTURES_NO_VULKAN) { console.error('[ERROR] ggml_vulkan: no device'); process.exit(1); }
if (cuda && process.env.PICTURES_NO_CUDA) { console.error('[ERROR] ggml_cuda_init: failed'); process.exit(1); }
const key = cuda ? '' : readFileSync(option('--api-key-file'), 'utf8');
/** A blue pixel. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const jobs = new Map();
createServer(async (request, response) => {
  const json = (status, body) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (!cuda && request.headers.authorization !== `Bearer ${key}`) return json(401, { error: { message: 'no key' } });
  if (request.url === '/sdcpp/v1/capabilities') return json(200, { supported_modes: ['img_gen'] });
  const parts = []; for await (const part of request) parts.push(part);
  const [, id, cancel] = /^\/sdcpp\/v1\/jobs\/(\w+)(\/cancel)?$/.exec(request.url) ?? [];
  if (request.url === '/sdcpp/v1/img_gen') {
    const body = JSON.parse(Buffer.concat(parts).toString());
    if (process.env.PICTURES_LOG) appendFileSync(process.env.PICTURES_LOG, `${JSON.stringify({ body })}\n`);
    if (/crash/.test(body.prompt) && !process.env.PICTURES_STEADY) process.exit(3);
    if (/only vulkan/.test(body.prompt) && cuda) process.exit(3);
    // As the real one does when the card is full: it lives on, says nothing in the answer, and the reason only in its log.
    if (/card full/.test(body.prompt) && !process.argv.includes('cpu')) { console.error('[ERROR] ggml: failed to allocate buffer'); body.prompt = 'impossible'; }
    if (/only processor/.test(body.prompt) && !process.argv.includes('cpu')) process.exit(3);
    const name = `job${jobs.size + 1}`; jobs.set(name, { body, at: Date.now(), status: 'generating' });
    return json(202, { id: name, kind: 'img_gen', status: 'queued' });
  }
  const job = jobs.get(id); if (!job) return json(404, { error: { message: 'no such job' } });
  if (cancel) { job.status = 'cancelled'; if (process.env.PICTURES_LOG) appendFileSync(process.env.PICTURES_LOG, '{"cancelled":true}\n'); return json(200, { id, status: 'generating', cancel_requested: true }); }
  const each = /slowly/.test(job.body.prompt) ? 400 : 20, total = job.body.sample_params.sample_steps, done = Math.min(total, Math.floor((Date.now() - job.at) / each));
  if (job.status === 'generating' && done >= total) job.status = /impossible/.test(job.body.prompt) ? 'failed' : 'completed';
  json(200, { id, status: job.status, progress: { stage: done < total ? 'sampling' : 'vae_decode', completed: done, total }, preview: done ? { b64_json: PNG } : null,
    result: job.status === 'completed' ? { output_format: 'png', images: [{ index: 0, b64_json: PNG }] } : null, error: job.status === 'failed' ? { code: 'generation_failed', message: 'generate_image returned empty results' } : job.status === 'cancelled' ? { message: 'job cancelled by client' } : null });
}).listen(Number(option('--listen-port')), option('--listen-ip'));
