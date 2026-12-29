import { mkdir, open, readFile as readBytes, readdir, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const LARGEST = 1024 * 1024;
const SKIP = new Set(['node_modules', '.git']);

/** The real place of a path, which must be inside the folder. Links that lead out of it are followed first. */
async function inside(folder: string, path: string): Promise<string> {
  if (!folder) throw new Error('No folder is chosen for this agent.');
  const root = await realpath(folder);
  const wanted = resolve(root, path || '.');
  const outside = (at: string) => at !== root && !at.startsWith(root.endsWith(sep) ? root : root + sep);
  // Checked before anything is opened: Windows would already sign in at the computer that a path like \\pc\share names.
  if (outside(wanted)) throw new Error(`'${path}' is outside the folder of this agent.`);
  let known = wanted;
  const rest: string[] = [];
  // A new file has no real place yet, but its folder has one.
  for (;;) {
    const real = await realpath(known).catch(() => null);
    if (real) { known = join(real, ...rest); break; }
    rest.unshift(basename(known));
    if (dirname(known) === known) break;
    known = dirname(known);
  }
  if (outside(known)) throw new Error(`'${path}' is outside the folder of this agent.`);
  // On Windows "notes.txt:hidden" and "CON" are no usual files.
  if (/:/.test(relative(root, known)) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(basename(known))) throw new Error(`'${path}' is not a name for a file.`);
  return known;
}
const missing = (path: string) => () => { throw new Error(`There is no '${path}' in the folder.`); };

async function textOf(file: string, path: string): Promise<string> {
  const handle = await open(file, 'r').catch(missing(path));
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error(`'${path}' is a folder.`);
    const data = Buffer.alloc(Math.min(info.size, LARGEST));
    await handle.read(data, 0, data.length, 0);
    if (data.subarray(0, 4096).includes(0)) throw new Error(`'${path}' is not a text file.`);
    return data.toString('utf8').replace(/^\ufeff/, '');
  } finally { await handle.close(); }
}

export async function listFolder(folder: string, path: string): Promise<string> {
  const at = await inside(folder, path);
  const found = await readdir(at, { withFileTypes: true }).catch(missing(path));
  const lines = await Promise.all(found.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 300).map(async (f) => (f.isDirectory() ? `${f.name}/` : `${f.name} (${(await stat(join(at, f.name)).catch(() => ({ size: 0 }))).size} bytes)`)));
  return lines.join('\n') || 'The folder is empty.';
}

const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const SOUNDS: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4', ogg: 'audio/ogg' };
/** A picture or recording for a model that can see or hear. */
export async function openMedia(folder: string, path: string): Promise<{ text: string; media: string[] }> {
  const at = await inside(folder, path);
  const type = { ...PICTURES, ...SOUNDS }[path.split('.').at(-1)!.toLowerCase()];
  if (!type) throw new Error(`'${path}' is no picture or sound that can be opened. Possible are ${[...Object.keys(PICTURES), ...Object.keys(SOUNDS)].join(', ')}.`);
  const info = await stat(at).catch(missing(path));
  if (info.size > 20 * LARGEST) throw new Error(`'${path}' is larger than 20 MB.`);
  return { text: `${path} is attached.`, media: [`data:${type};base64,${(await readBytes(at)).toString('base64')}`] };
}

export async function readFile(folder: string, path: string): Promise<string> { return textOf(await inside(folder, path), path); }

/** Lines that hold the words, in the text files of the folder. */
export async function searchFiles(folder: string, words: string, signal: AbortSignal): Promise<string> {
  const root = await inside(folder, '.');
  const wanted = words.toLowerCase().trim();
  if (!wanted) throw new Error('Say which words to look for.');
  const hits: string[] = [];
  const queue = [root];
  let looked = 0;
  while (queue.length && hits.length < 60 && looked < 3000 && !signal.aborted) {
    const at = queue.shift()!;
    for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
      const file = join(at, entry.name);
      if (entry.isDirectory()) { if (!SKIP.has(entry.name)) queue.push(file); continue; }
      if (!entry.isFile() || ++looked > 3000) continue;
      const name = relative(root, file);
      if (entry.name.toLowerCase().includes(wanted)) hits.push(name);
      const text = await textOf(file, name).catch(() => '');
      text.split(/\r?\n/).forEach((line, i) => { if (hits.length < 60 && line.toLowerCase().includes(wanted)) hits.push(`${name}:${i + 1}: ${line.trim().slice(0, 200)}`); });
    }
  }
  return hits.join('\n') || `Nothing in ${looked} files has '${words}'.`;
}

export async function write(folder: string, path: string, text: string): Promise<string> {
  const at = await inside(folder, path);
  await mkdir(dirname(at), { recursive: true });
  await writeFile(at, text, 'utf8');
  return `Saved ${relative(await realpath(folder), at)}, ${Buffer.byteLength(text)} bytes.`;
}
