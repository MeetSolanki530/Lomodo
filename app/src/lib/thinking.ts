import type { Model } from './backend/types.ts';

/** What a model lets you choose: nothing, on and off, or the levels it has. */
export function choicesOf(model: Pick<Model, 'thinking' | 'chats'> | null, levels: string[]): string[] {
  if (!model?.chats) return [];
  const named = levels.filter((level) => level !== 'none');
  if (!named.length) return model.thinking ? ['on', 'off'] : [];
  return [...(model.thinking || levels.includes('none') ? ['off'] : []), ...named];
}

/** The last choice for this model. At first it is on, at a medium level if there is one. */
export function choiceOf(choices: string[], kept?: string): string {
  if (kept && choices.includes(kept)) return kept;
  const [middle] = ['on', 'medium'].filter((name) => choices.includes(name));
  return middle ?? choices.at(-1) ?? 'off';
}
