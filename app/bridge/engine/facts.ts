import { execFile } from 'node:child_process';
import type { PictureProgram } from '../media/program.ts';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { cpus, freemem, release, totalmem } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import type { EngineFacts, EngineProgram } from '../../src/lib/backend/types.ts';
import { version } from '../../src/lib/releases.ts';
import { COMMON, commonFolder } from '../models/tiny.ts';
import { packs } from '../packs.ts';
import { RELEASE, WHISPER } from './builds.ts';

const run = promisify(execFile);
const quiet = { windowsHide: true, timeout: 20_000 };

/** A file that cannot be read, such as a link to nowhere, counts nothing. */
const bytesOf = (file: string) => { try { return statSync(file).size; } catch { return 0; } };
export const sizeOf = (folder: string): number => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).reduce((sum, f) => sum + (f.isDirectory() ? sizeOf(join(folder, f.name)) : f.isFile() ? bytesOf(join(folder, f.name)) : 0), 0) : 0);

/** The card as its driver describes it. Null without a card of NVIDIA. */
async function cardOf(): Promise<EngineFacts['card']> {
  try {
    const names = 'name,driver_version,memory.total,memory.used,utilization.gpu,temperature.gpu,power.draw,compute_cap';
    const [{ stdout }, head] = await Promise.all([run('nvidia-smi', [`--query-gpu=${names}`, '--format=csv,noheader,nounits'], quiet), run('nvidia-smi', [], quiet)]);
    const [name = '', driver = '', total, used, load, heat, power, chip = ''] = stdout.trim().split('\n')[0]!.split(', ').map((s) => s.trim());
    const number = (word: string | undefined) => (Number.isFinite(Number(word)) && word ? Number(word) : null);
    return { name, driver, chip, cuda: /CUDA[^:]*Version:\s*([\d.]+)/.exec(head.stdout)?.[1] ?? '', total: Number(total) * 1024 ** 2, used: Number(used) * 1024 ** 2, load: number(load), heat: number(heat), power: number(power) };
  } catch { return null; }
}

/** The packages in the box. Only names are read each time, because this is asked every few seconds. Their size is counted again when something came or went. */
let counted = { stamp: '', bytes: 0 };
export function packagesIn(box: string): EngineFacts['packages'] {
  const [site, modules] = [join(box, 'python', 'Lib', 'site-packages'), join(box, 'node_modules')];
  const python = (existsSync(site) ? readdirSync(site) : []).flatMap((n) => { const [, name, version] = /^(.+)-([^-]+)\.dist-info$/.exec(n) ?? []; return name && name !== 'pip' ? [`${name} ${version}`] : []; });
  let node: string[] = [];
  // npm writes down here what it has put into this folder.
  try { node = Object.entries((JSON.parse(readFileSync(join(modules, '.package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string }> }).packages).map(([at, { version = '' }]) => `${at.split('node_modules/').at(-1)} ${version}`.trim()); } catch { /* None yet. */ }
  const sorted = (list: string[]) => [...new Set(list)].sort((x, y) => x.localeCompare(y));
  const stamp = [box, ...python, ...node].join();
  if (counted.stamp !== stamp) counted = { stamp, bytes: python.length + node.length ? sizeOf(site) + sizeOf(modules) : 0 };
  return { python: sorted(python), node: sorted(node), bytes: counted.bytes };
}

/** Python writes down in the box where it came from. */
export function pythonIn(box: string): EngineFacts['python'] {
  let text: string;
  try { text = readFileSync(join(box, 'python', 'pyvenv.cfg'), 'utf8'); } catch { return undefined; }
  const of = (name: string) => new RegExp(`^${name}\\s*=\\s*(.+?)\\s*$`, 'mi').exec(text)?.[1] ?? '';
  return { version: of('version'), own: of('home').toLowerCase().startsWith(box.toLowerCase()) };
}

/** What is installed and what this PC has. Everything is read now, and what cannot be read is left out. */
export async function engineFacts(root: string, box = '', shelf = join(import.meta.dirname, 'packs'), pictures: readonly (readonly ['pictures' | 'cudaPictures', Pick<PictureProgram, 'bytes' | 'build'>])[] = []): Promise<EngineFacts> {
  // What came with the installer, or was fetched later, and then lies in the box.
  const packed = ({ name, folder, file }: (typeof packs)['npm']) => { for (const at of [join(shelf, name), join(box, folder, file)]) try { return statSync(at).size; } catch { /* Not here. */ } return 0; };
  const python = box ? pythonIn(box) : undefined;
  const cuda = /-cuda([\d.]+)$/.exec(basename(root))?.[1] ?? '';
  const parts: EngineFacts['parts'] = [
    { id: 'llama', version: RELEASE, bytes: sizeOf(join(root, 'llama')) }, { id: 'whisper', version: WHISPER.version, bytes: sizeOf(join(root, 'whisper')) },
    { id: 'tiny', version: '0.1.0', bytes: commonFolder() ? COMMON.reduce((sum, name) => sum + statSync(join(commonFolder(), name)).size, 0) : 0 },
    ...pictures.map(([id, { build, bytes }]) => ({ id, version: build, bytes })),
    ...(cuda ? [{ id: 'cuda' as const, version: cuda, bytes: sizeOf(join(root, 'cudart')) }] : []),
    { id: 'node', version: process.version.slice(1), bytes: statSync(process.execPath).size },
    { id: 'python', version: packs.python.version, bytes: packed(packs.python) }, { id: 'npm', version: packs.npm.version, bytes: packed(packs.npm) },
  ];
  const all = cpus();
  const windows = release().split('.').at(-1) ?? '';
  return { app: version, node: process.version.slice(1), folder: root, cuda, parts: parts.filter((p) => p.bytes), packages: box ? packagesIn(box) : { python: [], node: [], bytes: 0 }, ...(python ? { python } : {}), card: await cardOf(), processor: { name: all[0]?.model.trim() ?? '', threads: all.length }, ram: { total: totalmem(), free: freemem() }, windows: `Windows ${Number(windows) >= 22_000 ? '11' : '10'}, ${windows}` };
}

/** How much memory running programs take on the card and beside it, as Windows counts it. It takes a few seconds. */
export async function memoryOf(programs: Omit<EngineProgram, 'card' | 'ram'>[]): Promise<EngineProgram[]> {
  if (!programs.length) return [];
  // The numbers are whole, so nothing from outside gets into the command.
  const ids = programs.map((p) => Math.trunc(p.pid));
  // Without the end, one program that is gone would count as a failure of the whole.
  const script = `$i=@(${ids.join(',')});$c=@{};Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction SilentlyContinue|ForEach-Object{if($_.Name -match '^pid_(\\d+)_'){$n=[int]$Matches[1];if($i -contains $n){$c[$n]+=[double]$_.DedicatedUsage}}};foreach($n in $i){$p=Get-Process -Id $n -ErrorAction SilentlyContinue;if($p){"$n,$($c[$n]),$($p.WorkingSet64)"}};exit 0`;
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], quiet).catch(() => ({ stdout: '' }));
  const seen = new Map(stdout.trim().split(/\r?\n/).map((line) => { const [pid, card, ram] = line.split(','); return [Number(pid), { card: card ? Number(card) : null, ram: ram ? Number(ram) : null }]; }));
  return programs.map((p) => ({ ...p, ...(seen.get(p.pid) ?? { card: null, ram: null }) }));
}
