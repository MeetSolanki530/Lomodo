import type { ToolUse } from './backend/agents.ts';
import type { ChatTool, Skill } from './backend/types.ts';
import { tokensIn } from './format.ts';
import { strings } from './strings.ts';

/** A tool as chats, projects and settings keep it: where it comes from, a slash and its name, such as own/web_search or mcp:id/name. */
export const keyOf = ({ from, name }: Pick<ToolUse, 'from' | 'name'>) => `${from}/${name}`;
export const useOf = (key: string): ToolUse => { const at = key.indexOf('/'); return { from: key.slice(0, at) as ToolUse['from'], name: key.slice(at + 1), ask: false }; };
/** Of the tools that come with the app, those that need no folder. The others are for agents. */
export const FOR_CHATS = ['web_search', 'read_web_page', 'youtube_video', 'weather', 'current_time', 'calculate'];

/** These stay on this PC and change nothing. */
export const HARMLESS = ['own/current_time', 'own/calculate'];
/** The name for people. Those of a person or a server have their own. */
export const labelOf = (key: string) => { const { from, name } = useOf(key); return ((from === 'own' || ofSkills(name)) && strings.tools.own[name]?.[0]) || name || key; };
export const aboutOf = ({ key, description, server }: Pick<ChatTool, 'key' | 'description' | 'server'>) => strings.tools.own[useOf(key).name]?.[1] ?? [server, description.replace(/\s+/g, ' ')].filter(Boolean).join(': ');
const squeezed = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** The tool that somebody means by @websearch, @web_search or @web. The whole name counts first, then the first one that begins so. */
export function toolCalled<T extends Pick<ChatTool, 'key'>>(word: string, tools: T[]): T | undefined {
  const said = squeezed(word);
  const names = (t: T) => [useOf(t.key).name, labelOf(t.key)].map(squeezed);
  return tools.find((t) => names(t).includes(said)) ?? (said.length > 2 ? tools.find((t) => names(t).some((n) => n.startsWith(said))) : undefined);
}

/** What the model calls each tool. The page and the service both work it out from the same list, so it is the same for both. */
export function callNames(keys: string[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const key of keys) {
    const plain = useOf(key).name.replace(/[^\w-]+/g, '_').slice(0, 60) || 'tool';
    let name = plain;
    for (let i = 2; names.has(name) || name === 'create_file' || name === 'edit_file' || name === 'use_skill' || name === DIRECT || ofSkills(name); i++) name = `${plain}_${i}`;
    names.set(name, key);
  }
  return names;
}

/** A long text in parts of at most so many tokens, cut where a paragraph or at least a sentence ends. */
export function partsOf(text: string, most: number): string[] {
  const parts: string[] = [];
  let part = '';
  for (const piece of text.split(/(?<=\n\s*\n)|(?<=[.!?。！？]["')\]]?\s)/)) {
    if (part && tokensIn(part + piece) > most) { parts.push(part.trim()); part = ''; }
    part += piece;
    // One without any end, such as a table or a line of code.
    while (tokensIn(part) > most) {
      const cut = Math.max(200, Math.floor((part.length * most) / tokensIn(part) * 0.95));
      parts.push(part.slice(0, cut).trim());
      part = part.slice(cut);
    }
  }
  if (part.trim()) parts.push(part.trim());
  return parts.filter(Boolean);
}

/** Without the addresses of its links, which only cost room. */
export const unlinked = (text: string) => text.replace(/\[([^\]\n]*)\]\(\S+?\)/g, '$1').replace(/[ \t]{2,}/g, ' ');
const stem = (word: string) => (word.length > 5 ? word.slice(0, 5) : word);
/** Words that stand in every question. */
const COMMON = new Set('the and that this what which when where who whom whose how why with from have has had was were are is it its they them their you your for into about then than also does did done will would could should can may tell give show find search look page website link please said says there here most more some any all one two each both only just very much many really exactly'.split(' '));

/** The passages of a long text that fit a question best, word for word and in their order. The beginning is always there, because it says what the text is. */
export function passagesOf(text: string, question: string, most: number): string {
  const pieces = partsOf(text, 160);
  const wanted = [...new Set(words(question).filter((w) => w.length > 2 && !COMMON.has(w)).map(stem))];
  const held = pieces.map((piece) => new Set(words(piece).map(stem)));
  // A word that stands everywhere says little about where the answer is.
  const worth = new Map(wanted.map((w) => [w, Math.log(1 + pieces.length / (1 + held.filter((h) => h.has(w)).length))]));
  const score = pieces.map((_, i) => wanted.reduce((sum, w) => sum + (held[i]!.has(w) ? worth.get(w)! : 0), 0));
  // What stands beside a good passage often goes on with it.
  const order = pieces.map((_, i) => i).sort((a, b) => (score[b]! + 0.25 * Math.max(score[b - 1] ?? 0, score[b + 1] ?? 0)) - (score[a]! + 0.25 * Math.max(score[a - 1] ?? 0, score[a + 1] ?? 0)) || a - b);
  const taken = new Set<number>();
  let room = most;
  for (const i of [0, ...order]) { const size = tokensIn(pieces[i] ?? ''); if (!taken.has(i) && size <= room) { taken.add(i); room -= size; } }
  return [...taken].sort((a, b) => a - b).map((i, n, all) => `${n && all[n - 1] !== i - 1 ? '[…]\n\n' : ''}${pieces[i]}`).join('\n\n');
}

/** The whole text counts, and not one fact of it. */
export const wantsAll = (question: string) => /\b(?:summar\w*|sum (?:it|this|that|them)? ?up|tl;?dr|overview|key (?:points|takeaways)|main (?:points|ideas?)|gist|recap|outline|what(?:'s| is| does)? (?:this|that|it|the) .{0,40}\babout|zusammenfass\w*|r[ée]sum\w*|resum\w*|riassun\w*|saar|saransh)\b|सारांश|સારાંશ/iu.test(question);

/** Notes of a small model, without the lines that name somebody or a number that does not stand in the text. */
export function checkedNotes(notes: string, source: string): string {
  const known = new Set(words(source));
  return notes.split(/\n+/).filter((line) => {
    if (/nothing here/i.test(line)) return false;
    const plain = unlinked(line);
    const numbers = plain.match(/\d+/g) ?? [];
    // A capital inside a sentence begins a name.
    const names = [...plain.matchAll(/(?<=\p{Ll}[,;]? |"|\()\p{Lu}[\p{L}'’-]{2,}/gu)].map((m) => words(m[0])[0]!);
    return numbers.every((n) => source.includes(n)) && names.every((n) => known.has(n));
  }).join('\n').trim();
}

/** What small models get wrong in a call. "18.5% of 200" is sometimes sent as 18.5 * 200, and the sign comes back when the question has it. */
export function mended(key: string, input: Record<string, unknown>, question: string): Record<string, unknown> {
  // They also forget to give a program its text. It stands below the question, or after its colon. The person sees it before it runs.
  if (key === `skill/${RUN}` && !input.input && !(Array.isArray(input.arguments) && input.arguments.length)) {
    const text = /^[^\n]*\n([\s\S]+)$/.exec(question.trim())?.[1] ?? /^[^:]{3,200}:\s+(\S[\s\S]*)$/.exec(question.trim())?.[1];
    return text ? { ...input, input: text.trim() } : input;
  }
  if (key !== 'own/calculate' || typeof input.sum !== 'string') return input;
  let { sum } = input;
  for (const [, n] of question.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|percent\b)/gi)) sum = sum.replace(new RegExp(`(?<![\\d.])${n!.replace(',', '.').replace('.', '\\.')}(?![\\d.])(?!\\s*(?:%|/\\s*100))`, 'g'), `${n!.replace(',', '.')}%`);
  return sum === input.sum ? input : { ...input, sum };
}

const words = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Words that turn a wish into its opposite, or tell about a skill without asking for it. */
const NOT = new Set(['dont', 'not', 'no', 'never', 'without', 'stop', 'ohne', 'nicht', 'sans', 'pas', 'sin', 'delete', 'remove', 'edit', 'rename']);
const SKILL = new Set(['skill', 'skills']);
const alike = (a: string, b: string) => { let same = 0; while (same < a.length && a[same] === b[same]) same++; return a === b || (same >= 5 && Math.max(a.length, b.length) - same <= 4); };

/**
 * Skills that a message asks for by name: "use /personal humanizer skill on this", "run the short-mail skill".
 * People write a name with spaces, a slash or a small mistake, and small models then do not find it. So the app does.
 */
export function namedIn(text: string, skills: Pick<Skill, 'name'>[]): string[] {
  // What is quoted or stands after a line break is what the skill is for, and seldom its name.
  const said = words(text.replaceAll(/[’']/g, '').slice(0, 600));
  const slashed = new Set([...text.matchAll(/(?:^|\s)\/([\p{L}\p{N}][\p{L}\p{N}-]*)/gu)].map((m) => words(m[1]!)[0]!));
  const all = skills.map((s) => ({ name: s.name, parts: words(s.name) }));
  const wanted = (at: number) => !said.slice(Math.max(0, at - 4), at).some((w) => NOT.has(w));
  return all.filter(({ name, parts }) => {
    for (let i = 0; i <= said.length - parts.length; i++) {
      if (!parts.every((p, n) => alike(said[i + n]!, p)) || !wanted(i)) continue;
      const [before, after] = [said[i - 1] ?? '', said[i + parts.length] ?? ''];
      // One usual word, such as "table", is only a name when something says so.
      if (parts.length > 1 || SKILL.has(before) || SKILL.has(after) || slashed.has(said[i]!)) return true;
    }
    // A part of the name is enough beside the word skill, when no other skill has it too.
    return said.some((word, i) => SKILL.has(word) && [i - 1, i + 1].some((at) => {
      const near = said[at];
      return near !== undefined && near.length > 3 && wanted(at) && parts.some((p) => alike(near, p)) && all.filter((o) => o.name !== name).every((o) => !o.parts.some((p) => alike(near, p)));
    }));
  }).map(({ name }) => name);
}

/** A question that speaks of skills, or has a part of the name of one in it. Then the model may open one that is only used when it is asked for. */
export function speaksOfSkill(text: string, skills: Pick<Skill, 'name'>[]): boolean {
  const said = words(text);
  return said.some((w) => SKILL.has(w)) || skills.some((s) => words(s.name).some((p) => p.length > 5 && said.some((w) => alike(w, p))));
}

/** Offered beside the tools, so that a model that does not think first has something to choose when it needs none. Small ones otherwise search the web for what they know. */
export const DIRECT = 'answer_directly';

/** Tools for the programs of skills. They come with a skill that has some, and nobody picks them. */
export const RUN = 'run_skill_program';
export const INSTALL = 'install_package';
/** Stands before what a program said that ran again after an install. */
export const AGAIN = 'The program ran again, and said:';
export const ofSkills = (name: string) => name === RUN || name === INSTALL;
/** Whether a program failed only because something has to be installed first. */
export const misses = (why: string) => /^(Python is missing|The \w+ package \S+ is missing\.)/.test(why);
/** What a model reads when a tool did not work. After a program it also reads what to do now, or it invents a result. */
export function failedTool(name: string, why: string): string {
  if (!ofSkills(name)) return `Error: ${why}`;
  // The reason comes last, because small models repeat the end.
  const next = name === INSTALL ? 'Nothing was installed. Tell the user this reason in plain words'
    : /^Python is missing/.test(why) ? `Get it with ${INSTALL}, kind python and the package python. The program then runs again by itself. The reason`
    : / package \S+ is missing\./.test(why) ? `The program did not run to its end. Install the package with ${INSTALL}. The program then runs again by itself. The reason`
      : 'The program failed and gave no result. If your input or arguments were wrong or missing, run it once more with the right ones. Otherwise tell the user this reason in plain words, without inventing a result';
  return `${next}:\n${why}`;
}
