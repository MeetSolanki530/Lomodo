// Makes images with the real engine, through the same queue, memory check and launch as the app. It ends by itself when the PC gets short or hot.
// node tests/real/pictures.mjs <folder of the engine> <folder for results> <recipe as JSON> slot=file ... [-- prompt]
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { pictureWish } from '../../bridge/api/images.ts';
import { Maker } from '../../bridge/media/maker.ts';
import { pictureEngine } from '../../bridge/media/pictures.ts';

const args = process.argv.slice(2);
const at = args.indexOf('--');
const [engine, out, recipe, ...files] = at < 0 ? args : args.slice(0, at);
const prompt = at < 0 ? 'A small harbour in the morning, two fishing boats, calm water, painted in watercolour' : args.slice(at + 1).join(' ');
const slots = Object.fromEntries(files.map((f) => f.split(/=(.*)/s).slice(0, 2)));
mkdirSync(out, { recursive: true });
const GB = 1024 ** 3;
const smi = () => execFileSync('nvidia-smi', ['--query-gpu=name,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).split(',').map((v) => v.trim());
const card = () => { const [name, used, total] = smi(); return { id: 'Vulkan0', name, kind: 'gpu', free: (total - used) * 1024 ** 2, total: total * 1024 ** 2 }; };
const model = { id: 'test', short: 'test', name: 'Test', kind: 'image', parts: Object.values(slots).map((f) => statSync(f).size), slots, recipe: JSON.parse(recipe) };
const log = [];
let shown = '';
let maker;
maker = new Maker({ cards: async () => (process.env.CPU ? [] : [card()]), inUse: () => null, rest: async () => {}, wish: () => 'auto', said: (text) => { log.push(text); writeFileSync(join(out, 'engine.log'), log.join('\n')); }, changed: () => { const n = maker?.now; const line = n && `${n.state} ${n.stage ?? ''} ${n.done ?? ''}/${n.of ?? ''}`; if (line && line !== shown) { shown = line; console.log(`  ${((Date.now() - n.began) / 1000).toFixed(1)} s ${line}`); } } }, join(out, 'media.pid'));
const base = { card: Number(smi()[1]), ram: freemem() };
const top = { card: 0, ram: 0, heat: 0 };
const control = new AbortController();
const watch = setInterval(() => { const [, used, , heat] = smi(); top.card = Math.max(top.card, used - base.card); top.ram = Math.max(top.ram, base.ram - freemem()); top.heat = Math.max(top.heat, Number(heat)); void maker.guard(); if (heat > 88) { console.log('STOPPED: the card is too hot'); control.abort(); } }, 700);
console.log(`files ${(model.parts.reduce((a, b) => a + b) / GB).toFixed(2)} GB, card free ${(card().free / GB).toFixed(1)} GB, RAM free ${(freemem() / GB).toFixed(1)} of ${(totalmem() / GB).toFixed(1)} GB`);
try {
  for (const size of (process.env.SIZES ?? '512x512').split(',')) {
    Object.assign(top, { card: 0, ram: 0, heat: 0 });
    const began = Date.now();
    const made = await maker.make(pictureEngine(() => [join(engine, 'sd-server.exe')], out), model, pictureWish(model, { prompt, size, seed: 42, ...(process.env.STEPS ? { steps: process.env.STEPS } : {}) }), control.signal);
    writeFileSync(join(out, `${size}.png`), made.files[0].data);
    console.log(`${size}: ${((Date.now() - began) / 1000).toFixed(1)} s on the ${made.place.on}, limit ${(made.place.most.card / GB).toFixed(2)} GB, most used: card ${(top.card / 1024).toFixed(2)} GB, RAM ${(top.ram / GB).toFixed(2)} GB, ${top.heat} degrees, file ${(made.files[0].data.length / 1e3).toFixed(0)} KB`);
  }
} catch (error) { console.log('FAIL', error.message); } finally { clearInterval(watch); await maker.leave(); maker.close(); writeFileSync(join(out, 'engine.log'), log.join('\n')); process.exitCode = 0; }
setTimeout(() => process.exit(), 1500);
