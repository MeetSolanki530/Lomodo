// Compares engine options on the real model: node tests/real/options.mjs <model file> <image helper file>, both inside the models folder
// One engine at a time, because they share the GPU.
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const home = join(homedir(), '.lomodo');
const root = join(home, 'engine/b13865-cuda13.5');
const [model, helper] = process.argv.slice(2).map((file) => join(home, 'models', file));
if (!helper) throw new Error('Give a model file and its image helper file.');
const gpu = () => Number(execFileSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits']).toString());
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 480, height: 320 } });
await page.setContent('<body style="margin:0;background:#fff"><svg width="480" height="320"><circle cx="120" cy="160" r="80" fill="red"/><rect x="260" y="80" width="160" height="160" fill="blue"/><text x="180" y="305" font-size="40" font-family="Arial">TERN 42</text></svg>');
const picture = `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;
await browser.close();

const eyes = ['--mmproj', helper];
const cases = {
  'default': [...eyes],
  'margin 256': [...eyes, '-fitt', '256', '-np', '1', '--image-min-tokens', '1024'],
  'margin 256, images on CPU': [...eyes, '--no-mmproj-offload', '-fitt', '256', '-np', '1', '--image-min-tokens', '1024'],
  'margin 256, no images': ['-fitt', '256', '-np', '1'],
};
const results = {};
for (const [name, args] of Object.entries(cases)) {
  const child = spawn(join(root, 'llama/llama-server.exe'), ['-m', model, '--host', '127.0.0.1', '--port', '18080', '-c', '8192', ...args],
    { env: { ...process.env, PATH: `${join(root, 'cudart')};${process.env.PATH}` }, stdio: 'ignore', windowsHide: true });
  const ask = async (content, max_tokens) => {
    const r = await (await fetch('http://127.0.0.1:18080/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ max_tokens, temperature: 0, messages: [{ role: 'user', content }], chat_template_kwargs: { enable_thinking: false } }) })).json();
    return r.error ? { error: r.error.message } : { text: r.choices[0].message.content, speed: +r.timings.predicted_per_second.toFixed(1), promptMs: Math.round(r.timings.prompt_ms) };
  };
  try {
    while (child.exitCode === null && !(await fetch('http://127.0.0.1:18080/health').catch(() => null))?.ok) await new Promise((r) => setTimeout(r, 200));
    const memory = gpu();
    const chat = await ask('Explain how tides work.', 100);
    const image = args.includes('--mmproj') ? await ask([{ type: 'image_url', image_url: { url: picture } }, { type: 'text', text: 'Name the shapes, their colours and the text. One line.' }], 60) : null;
    results[name] = { memory, peak: gpu(), speed: chat.speed, image };
  } catch (error) { results[name] = { error: String(error), exit: child.exitCode }; }
  if (child.exitCode === null) { const gone = new Promise((r) => child.once('exit', r)); child.kill(); await gone; }
}
console.log(JSON.stringify(results, null, 1));
writeFileSync('tests/real/results/options.json', JSON.stringify(results, null, 2));
