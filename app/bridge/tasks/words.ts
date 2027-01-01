import type { Task } from '../../src/lib/backend/types.ts';
import { addressesIn, dayOf, momentOf, timeOf, skillMark, toolMark, written } from '../../src/lib/tasks.ts';
import { strings } from '../../src/lib/strings.ts';

/** A task out of words, such as "every Friday at 17:00 the weather for the weekend". The model fills in a form, and only what is possible gets into the task. */
const REPEATS = ['once', 'daily', 'weekdays', 'weekly', 'monthly'] as const;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Form = { name?: unknown; instructions?: unknown; date?: unknown; time?: unknown; repeat?: unknown; weekdays?: unknown; tools?: unknown; result?: unknown };
export const TOOLS = ['web_search', 'read_web_page', 'weather', 'youtube_video', 'calculate'];

export function formFor(words: string, task: Task, now = Date.now()) {
  const given = { name: task.name, ...(task.prompt.trim() === words.trim() ? {} : { instructions: task.prompt }), date: task.time.date, time: task.time.time, repeat: task.time.repeat, weekdays: (task.time.days ?? []).map((d) => DAYS[d]), tools: task.tools.map((k) => k.replace(/^own\//, '')).filter((k) => TOOLS.includes(k)), result: task.makes };
  const tools = TOOLS.map((t) => `${t}: ${strings.tools.own[t]?.[1] ?? ''}`).join('\n');
  return {
    temperature: 0, max_tokens: 1200, chat_template_kwargs: { enable_thinking: false },
    messages: [
      { role: 'system', content: `You fill in the form of a planned task. 'name' is a short title of two to four words. Today is ${DAYS[new Date(now).getDay()]}, ${dayOf(now)}, and it is ${timeOf(now)}.\nChange only what the person asks for, and keep everything else of the form as it is. 'instructions' tells another model what to do each time: write the whole wish there in the language of the person, clearer than they did: first what to do, then what the answer must have in it. Keep every fact, number and name, and add no new ones. Leave out the time, the addresses and the words with @ or /. 'repeat' is once, daily, weekdays (Monday to Friday), weekly or monthly. 'weekdays' is only for weekly. 'time' has 24 hours. Choose only the tools that the work needs:\n${tools}` },
      { role: 'user', content: `The form now:\n${JSON.stringify(given)}\n\nThe wish:\n${words}` },
    ],
    response_format: { type: 'json_schema', json_schema: { name: 'task', schema: { type: 'object', additionalProperties: false, required: ['name', 'instructions', 'date', 'time', 'repeat', 'weekdays', 'tools', 'result'], properties: {
      name: { type: 'string', minLength: 3, maxLength: 60 }, instructions: { type: 'string', minLength: 10 }, date: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }, time: { type: 'string', pattern: '^[0-2][0-9]:[0-5][0-9]$' }, repeat: { type: 'string', enum: [...REPEATS] },
      weekdays: { type: 'array', maxItems: 7, items: { type: 'string', enum: DAYS } }, tools: { type: 'array', maxItems: 5, items: { type: 'string', enum: TOOLS } }, result: { type: 'string', enum: ['document', 'answer'] } } } } },
  };
}
const AGAIN = 'Write the whole instructions again, with this worked in.';
const wishFor = (words: string, prompt: string) => `<instructions>\n${prompt}\n</instructions>\n\nMy wish: ${words}\n\n${AGAIN}`;
/** Changes the instructions as the person asks. Without the example, small models only write the wish down below them (tried with Qwen3.5 2B and Gemma 4 E2B). */
export function changeFor(words: string, prompt: string) {
  return {
    temperature: 0, max_tokens: Math.ceil(prompt.length / 2.5) + 900, chat_template_kwargs: { enable_thinking: false },
    messages: [
      { role: 'system', content: 'You rewrite the instructions of a planned task, which another model follows later. Work the wish of the user into them: change, add or delete the sentences that it concerns. Everything else stays letter by letter, also line breaks, addresses and words that begin with @ or /. Do not do the task, and do not write the wish itself down. Answer only with the whole new instructions.' },
      { role: 'user', content: wishFor('only three, and without headings', 'Write ten tips on gardening with @web_search. Give each a heading.') },
      { role: 'assistant', content: 'Write three tips on gardening with @web_search.' },
      { role: 'user', content: wishFor(words, prompt) },
    ],
  };
}
/** The new instructions. Addresses, tools and skills that were all lost come back, because a small model forgets them more often than anybody wants to drop all of them. */
export function changed(answer: string, before: Pick<Task, 'prompt' | 'tools' | 'skills'>): string {
  const text = answer.replace(/<\/?instructions>/g, '').replace(AGAIN, '').replace(/^\s*```\w*\n([\s\S]*?)\n```\s*$/, '$1').trim();
  if (!text || text === before.prompt.trim()) throw new Error('The model changed nothing. Say it in other words, or choose a larger model.');
  const addresses = addressesIn(before.prompt);
  const kept = addresses.some((a) => text.includes(a)) ? text : [text, addresses.join('\n')].filter(Boolean).join('\n\n');
  return [...before.tools.map(toolMark), ...before.skills.map(skillMark)].some((m) => kept.includes(m)) ? kept : written({ ...before, prompt: kept });
}
/** A time that stands in the words: 7:30, 7.30 pm, 8 am, at 8, 20h. Null when there is none, or more than one. */
export function timeIn(words: string): string | null {
  const found = [...words.replace(/https?:\/\/\S+/g, ' ').matchAll(/(?<![\d:.])(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|h\b|o.clock)?(?![\d:%])/gi)].flatMap((m) => {
    const [all, h, min, mark = ''] = m;
    const at = /\b(?:at|um|à|a las|alle)\s+$/i.test(words.slice(0, m.index).slice(-8));
    if (!min && !mark && !at) return [];
    let hour = Number(h);
    if (/^p/i.test(mark) && hour < 12) hour += 12;
    if (/^a/i.test(mark) && hour === 12) hour = 0;
    return hour < 24 && Number(min ?? 0) < 60 && all ? [`${String(hour).padStart(2, '0')}:${min ?? '00'}`] : [];
  });
  return new Set(found).size === 1 ? found[0]! : null;
}
/** What the model wrote, as far as it is possible. */
export function fromForm(answer: string, words: string, task: Task, now = Date.now()): Task {
  let form: Form;
  try { form = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)) as Form; } catch { throw new Error('The model didn’t fill in the form. Say it in other words, or change the fields yourself.'); }
  const text = (value: unknown, old: string) => (typeof value === 'string' && value.trim() ? value.trim() : old);
  const repeat = REPEATS.find((r) => r === form.repeat) ?? task.time.repeat;
  let [date, time] = [text(form.date, task.time.date), timeIn(words) ?? text(form.time, task.time.time)];
  if (Number.isNaN(momentOf(date, time))) [date, time] = [task.time.date, task.time.time];
  // A day in the past is the next possible one. Small models often take one from their memory.
  if (repeat === 'once' && momentOf(date, time) <= now) date = momentOf(dayOf(now), time) > now ? dayOf(now) : dayOf(now + 86_400_000);
  else if (repeat !== 'once' && date < dayOf(now)) date = dayOf(now);
  const days = Array.isArray(form.weekdays) ? form.weekdays.map((d) => DAYS.indexOf(String(d))).filter((d) => d >= 0) : [];
  // Every day from Monday to Friday has a name of its own.
  const working = repeat === 'weekly' && [...days].sort().join() === '1,2,3,4,5';
  const own = Array.isArray(form.tools) ? form.tools.filter((t): t is string => TOOLS.includes(String(t)) ).map((t) => `own/${t}`) : [];
  // An address can only be opened with a tool.
  const pages = addressesIn(words).some((a) => !/youtu\.?be/.test(a)) ? ['own/read_web_page'] : [];
  return {
    ...task, name: text(form.name, task.name).slice(0, 80), prompt: text(form.instructions, task.prompt), makes: form.result === 'answer' ? 'answer' : 'document',
    time: { date, time, repeat: working ? 'weekdays' : repeat, ...(repeat === 'weekly' && !working && days.length ? { days: [...new Set(days)].sort() } : {}) },
    // Tools that only a person can add, such as those of a server, stay.
    tools: [...task.tools.filter((k) => !TOOLS.includes(k.replace(/^own\//, ''))), ...new Set([...own, ...pages])],
  };
}
