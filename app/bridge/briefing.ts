import { READ, asFile } from '../src/lib/backend/sse.ts';
import { tokensIn } from '../src/lib/format.ts';
import { learned } from './learning.ts';
import type { Skills } from './skills.ts';
import type { Store } from './store.ts';

/** What the page asks for beside the messages. The engine does not know these. */
interface Asked { skills?: string[]; project?: string; choose?: boolean; learn?: boolean; makes?: boolean; messages: { role: string; content: unknown }[]; tools?: unknown[] }

/** The part of the context that files may fill. The rest is for the conversation. */
export const FILE_ROOM = 0.5;

/** Text that is put before a chat: instructions of its project, and the skills. */
export function briefing({ store, skills }: { store: Store; skills: Skills }, { skills: names = [], project: id }: Pick<Asked, 'skills' | 'project'>, context: number): string {
  const project = id ? store.projects().find((p) => p.id === id) : undefined;
  const fixed = (project?.skills ?? []).filter((name) => skills.all().some((s) => s.name === name && s.on));
  const files = project?.files.some((f) => f.used) ? 'The user gave you files of this project. Answer from them. When the answer is not in them, say so.' : '';
  return [project?.instructions.trim(), files, skills.brief([...fixed, ...names], Math.round(context * 0.25))].filter(Boolean).join('\n\n');
}
/** The files of a project come in a turn of their own, like those of a question. */
function filesOf(store: Store, project?: string): Asked['messages'] {
  const texts = project ? store.projectTexts(project) : [];
  return texts.length ? [{ role: 'user', content: texts.map(({ name, text }) => asFile(name, text.trim())).join('\n\n') }, { role: 'assistant', content: READ }] : [];
}

/** Turns what the page asks for into what the engine reads. */
export function briefed(from: { store: Store; skills: Skills }, body: string, context: number): string {
  const { skills = [], project, choose, learn, makes, ...request } = JSON.parse(body) as Asked;
  if (!skills.length && !project && !choose && !learn && !makes) return JSON.stringify(request);
  const ratings = learn ? from.store.ratings() : [];
  const text = briefing(from, { skills, project }, context);
  const here = project ? from.store.projects().find((p) => p.id === project) : undefined;
  const chosen = [...new Set([...(here?.skills ?? []).filter((name) => from.skills.all().some((s) => s.name === name && s.on)), ...skills])];
  const talk = reminded(learned(ratings, request.messages, Math.round(context * 0.1)), here?.instructions.trim() ?? '', chosen);
  const [first] = talk;
  const top = first?.role === 'system' ? String(first.content) : '';
  const system = [top, text].filter(Boolean).join('\n\n');
  const messages = [...(system ? [{ role: 'system', content: system }] : []), ...filesOf(from.store, project), ...(top ? talk.slice(1) : talk)];
  const tool = choose ? from.skills.chooser(chosen) : null;
  return JSON.stringify({ ...request, messages, ...(tool || makes ? { tools: [...(request.tools ?? []), ...(tool ? [tool] : []), ...(makes ? [MAKES] : [])] } : {}) });
}

/** With files or a long chat in between, a small model forgets what stands at the top. A few words beside the question bring it back. */
function reminded(messages: Asked['messages'], instructions: string, skills: string[]): Asked['messages'] {
  const at = messages.findLastIndex((m) => m.role === 'user');
  const notes = [...(instructions ? [tokensIn(instructions) <= 120 ? instructions : 'Keep to the instructions you were given.'] : []), ...(skills.length ? [`Follow the skill${skills.length > 1 ? ' that fits' : ''}: ${skills.join(', ')}.`] : [])];
  if (at < 0 || !notes.length) return messages;
  const { content } = messages[at]!;
  const note = `\n\n${notes.join('\n')}`;
  return messages.with(at, { ...messages[at]!, content: Array.isArray(content) ? [...content, { type: 'text', text: note }] : `${content}${note}` });
}

/** The page shows the file, and the person decides whether it is saved. */
const MAKES = {
  type: 'function', function: {
    name: 'create_file', description: 'Gives the user a file to save. Use it only when the user asks for a file or a document to download, never for a normal answer or a short example. Text formats only, such as md, txt, csv, html, json, svg or source code.',
    parameters: { type: 'object', properties: { name: { type: 'string', description: 'File name with its ending, such as packing-list.csv' }, text: { type: 'string', description: 'The whole content of the file. Leave it out for a CSV file.' }, columns: { type: 'array', items: { type: 'string' }, description: 'Only for a CSV file: the names of the columns' }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Only for a CSV file, in place of text: each row as a list of values, without the names of the columns' } }, required: ['name'] },
  },
};
