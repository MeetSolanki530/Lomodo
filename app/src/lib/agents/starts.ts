import type { Agent } from '../backend/agents.ts';
import { blank } from './studio.svelte.ts';

const own = (name: string, ask = false) => ({ from: 'own', name, ask });

/** Agents to begin with. The first of each is the one that is opened. */
export const starts: Record<string, (free: (name: string) => string) => Agent[]> = {
  empty: (free) => [blank(free('agent'))],
  files: (free) => [blank(free('file-finder'), {
    description: 'Finds answers in the files of one folder.', tools: ['list_folder', 'search_files', 'read_file'].map((n) => own(n)),
    instructions: 'You answer questions about the files in the folder of the user. Search or list the files first, then read the one that fits. Say in which file you found the answer. When the files do not tell, say so.',
  })],
  team: (free) => {
    const expert = blank(free('refunds'), { description: 'Handles broken goods and money back.', instructions: 'You handle broken goods and refunds. Ask for the order number if it is missing. Say what happens next, in two sentences at most.' });
    return [blank(free('front-desk'), { description: 'Talks with customers first.', instructions: 'You welcome customers of a small shop and answer general questions in a friendly way, in two sentences at most.', agents: [{ id: expert.id, how: 'handoff' }] }), expert];
  },
  review: (free) => {
    const writer = blank(free('writer'), { description: 'Writes the text.', saveAs: 'draft', instructions: 'Write a short text for this task: {input}\nWhen you get notes, write the whole text again with them. This was your last text: {draft?}\nAnswer with the text only.' });
    const critic = blank(free('critic'), { description: 'Checks the text.', instructions: 'This is the task: {input}\nThis is the text: {draft}\nIf the text is clear and fits the task, call finish_loop. Otherwise give two short notes on what to change.' });
    return [blank(free('write-and-review'), { kind: 'loop', rounds: 3, description: 'Writes a text and improves it.', agents: [{ id: writer.id, how: 'step' }, { id: critic.id, how: 'step' }] }), writer, critic];
  },
};
