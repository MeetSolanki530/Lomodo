import type { Model, Settings } from '../src/lib/backend/types.ts';
import { gigabytes } from '../src/lib/format.ts';
import { version } from '../src/lib/releases.ts';

// What a person sees after typing "lomodo" in a terminal.
export const usage = `Lomodo ${version}

  lomodo serve [model]   Run the API without the window. Stop it with Ctrl+C.
  lomodo list            Show the models on this PC.
  lomodo key             Show the API key.
  lomodo version         Show the version.

A part of the model name is enough, for example: lomodo serve omni`;

export const modelList = (models: Model[]) => models.map((m) => `${m.short}   ${m.id}   ${gigabytes(m.bytes)} GB${m.embeds ? ', embeddings' : m.transcribes ? ', speech to text' : ''}`).join('\n');

/** Finds the model that was meant, or says what to type instead. */
export function pickModel<T extends Model>(models: T[], wanted?: string): T {
  if (!models.length) throw new Error('There is no model on this PC yet. Open Lomodo to download one.');
  const choices = (list: T[]) => `\n\n${modelList(list)}`;
  if (!wanted) {
    if (models.length === 1) return models[0]!;
    throw new Error(`Say which model to run, for example: lomodo serve ${models[0]!.short}${choices(models)}`);
  }
  const text = wanted.toLowerCase().replaceAll('\\', '/');
  const same = models.filter((m) => [m.short, m.id, m.name].some((n) => n.toLowerCase() === text));
  const found = same.length ? same : models.filter((m) => m.id.toLowerCase().includes(text) || m.name.toLowerCase().includes(text));
  if (found.length === 1) return found[0]!;
  throw new Error(found.length ? `Several models match "${wanted}". Type more of the name.${choices(found)}` : `No model matches "${wanted}".${choices(models)}`);
}

export const served = (model: Model, { port, network }: Settings) => `${model.name} is ready.
Address: http://127.0.0.1:${port}/v1${network ? ' (also open to other devices on this network)' : ''}
API key: type "lomodo key" in another window. Stop with Ctrl+C.`;
