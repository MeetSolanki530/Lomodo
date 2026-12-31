import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tiny } from './packs.ts';

const NOTE = 'Speech models that came with Lomodo. Delete this file to get them again.';

/**
 * Puts the speech models that came with the installer into the folder of the models, so that dictation works on a new PC without a download.
 * Only once, and not where somebody has a model for speech already. One that is deleted later stays away.
 */
export function placeStarters(mark: string, folder: string, hasSpeech: () => boolean, shelf = join(import.meta.dirname, 'packs/speech')): string[] {
  if (existsSync(mark) || !existsSync(shelf)) return [];
  const placed: string[] = [];
  if (!hasSpeech()) for (const { name, model } of tiny) {
    const from = join(shelf, name);
    if (!model || !existsSync(from)) continue;
    const to = join(folder, model, name);
    if (existsSync(to)) continue;
    mkdirSync(join(folder, model), { recursive: true });
    // Under another name first, so that half a file is never taken for a model.
    copyFileSync(from, `${to}.new`);
    renameSync(`${to}.new`, to);
    placed.push(name);
  }
  writeFileSync(mark, `${NOTE}\n${placed.join('\n')}\n`);
  return placed;
}

/**
 * The models of the installer that cannot be deleted now, by their ids: dictation and Transcribe would no longer work.
 * As soon as another model for speech is there, all of them can go.
 */
export function neededOf(mark: string, models: { id: string; transcribes: boolean }[]): Set<string> {
  let placed: string[] = [];
  try { placed = readFileSync(mark, 'utf8').split('\n').slice(1).filter(Boolean); } catch { /* None came with it. */ }
  const ours = new Set(tiny.filter(({ name, model }) => model && placed.includes(name)).map(({ name, model }) => `${model}/${name}`));
  return models.some((m) => m.transcribes && !ours.has(m.id)) ? new Set() : ours;
}
