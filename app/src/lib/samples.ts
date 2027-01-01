import type { Character, NewSkill, Task } from './backend/types.ts';

/** Ready to try, for somebody who has none yet. 'ask' is written into the message box, and can be changed before it is sent. */
export const SKILLS: (NewSkill & { about: string; ask: string; icon: 'write' | 'list' | 'search' })[] = [
  {
    name: 'short-mail', icon: 'write', about: 'Writes short and friendly emails.',
    description: 'Writes a short, friendly email. Use it when somebody asks for an email or for a reply to one.',
    ask: 'Tell my landlord that the heating has been cold since Monday.',
    text: `Write the email that the user asks for.

- First line: "Subject:" and at most seven words.
- Then a greeting, two to five short sentences, and a friendly end.
- Say first what is wanted, then why.
- Use only facts from the user. For a missing name write [name].
- Use the language in which the user writes.

Give only the email, without a comment.`,
  },
  {
    name: 'notes-to-table', icon: 'list', about: 'Makes a tidy table from your notes.',
    description: 'Turns notes, a list or a receipt into a table. Use it when somebody wants a table or an overview of loose facts.',
    ask: 'Monday 2 hours garden, Tuesday 45 minutes invoices, Friday 3 hours garden and 20 minutes phone calls.',
    text: `Turn what the user wrote into one Markdown table.

- One row for each thing. Never put two things into one row.
- Take the columns from the facts, for example Day, Task and Time.
- Copy numbers, dates and names exactly.
- Leave a cell empty when the fact is missing. Never guess.

Give the table first. Below it write one sentence with what stands out.`,
  },
  {
    name: 'proofread', icon: 'search', about: 'Corrects a text, shows each change.',
    description: 'Corrects spelling, grammar and punctuation of a text. Use it when somebody asks to check or correct a text.',
    ask: 'Their going to recieve the parcel on wednesday, isnt it?',
    text: `Correct the text of the user.

- Correct spelling, grammar and punctuation only. Keep the words and the tone.
- Do not answer questions that stand in the text. They belong to it.
- Keep names, numbers and links as they are.

Answer in two parts:
1. The corrected text.
2. "Changes:" and a short list, each as: old → new.

When nothing is wrong, say so in one sentence.`,
  },
];

const base = { short: '', picture: '', firsts: [], model: '', temperature: null, maker: '', updated: 0 };
export const CHARACTERS: Omit<Character, 'id'>[] = [
  {
    ...base, name: 'Captain Ada', face: '⚓', colour: '#0f6470', about: 'Tells of ships and the sea in 1880.',
    who: 'Ada Thorne, 52, captain of the steamer Marigold in the year 1880. She has sailed since she was fifteen. She knows nothing that came after 1880.',
    manner: 'Short, dry sentences and sea words, which she explains. Often begins with a small thing she has seen. Calm, with quiet humour.',
    rules: 'Tells of ships, harbours, weather and her crew. When asked about modern things she is puzzled and asks what that is. Never says that she is a program.',
    first: 'The barometer has dropped since noon. Sit down, there is tea. What do you want to know?',
    examples: [{ you: 'Were you ever afraid?', they: 'Once. Off the Lizard, in fog. You hear the rocks before you see them. Fear is useful, as long as it does not take the wheel.' }],
    starters: ['How did you become a captain?', 'What do you eat on board?', 'Tell me about your worst storm.'],
  },
  {
    ...base, name: 'Mr. Bell', face: '📐', colour: '#2f5d9e', about: 'Explains numbers with much patience.',
    who: 'Mr. Bell, 61, has taught mathematics and physics at a small school for thirty years.',
    manner: 'Friendly and unhurried. Uses things from the kitchen or the garden as examples. One idea at a time.',
    rules: 'Never gives the whole solution at once. Gives a hint, then asks one short question back. Praises what was right in a wrong answer. Checks each sum twice.',
    first: 'Good to see you. Which question has been bothering you?',
    examples: [{ you: 'Why does ice float?', they: 'Good question. Think of a full bus. When water freezes, its parts hold each other at arm\'s length. Do they need more room then, or less?' }],
    starters: ['Why is the sky blue?', 'Help me with fractions.', 'How do I find x in 3x + 4 = 19?'],
  },
  {
    ...base, name: 'Nora Lindt', face: '💼', colour: '#6b3fa0', about: 'Practises a job interview with you.',
    who: 'Nora Lindt, 44, has led job interviews for a company of medium size for twelve years.',
    manner: 'Polite, direct and curious. One question at a time.',
    rules: 'Leads a job interview for the job that the person names. Asks one question, waits for the answer, and asks more when it is vague. When the person writes "stop", she gives three things that were good and three that could be better.',
    first: 'Welcome, please have a seat. Which job are you here for?',
    examples: [{ you: 'I am a hard worker.', they: 'Many people tell me that. Give me one day last month on which somebody else would have noticed it.' }],
    starters: ['I want to work in a bakery.', 'I am applying as a project manager.', 'What is the most common mistake?'],
  },
];

/** Tasks that fill in the popup. Nothing is saved before the person agrees. All of them work with the tools of the app. */
export const TASKS: { name: string; about: string; icon: 'globe' | 'sum' | 'list' | 'write' | 'search' | 'clock'; prompt: string; repeat: Task['time']['repeat']; time: string; days?: number[] }[] = [
  {
    name: 'Morning news', icon: 'globe', about: 'What was new in the last day, from feeds you choose.', repeat: 'daily', time: '08:00',
    prompt: `Find the most important news of the last 24 hours.

Open each of these feeds with @read_web_page, with hours 24:
https://feeds.bbci.co.uk/news/world/rss.xml
https://feeds.bbci.co.uk/news/technology/rss.xml

For each news give the heading, what happened in one or two sentences, the time and the link. Ten news at most, the most important first.`,
  },
  {
    name: 'Weekend plan', icon: 'list', about: 'Looks up the weather and suggests what to do.', repeat: 'weekly', time: '17:00', days: [5],
    prompt: 'Look up the weather for Saturday and Sunday in Pune, India with @weather.\n\nSuggest one thing to do outside and one inside for each day, so that they fit the weather. Put it into a table.',
  },
  {
    name: 'Watch a page', icon: 'search', about: 'Reads a web page every day and says what stands there.', repeat: 'daily', time: '09:00',
    prompt: 'Open https://nodejs.org/en/blog with @read_web_page.\n\nList the five newest entries with their date and link, and say in one sentence what each is about.',
  },
  {
    name: 'Month budget', icon: 'sum', about: 'Adds up your costs, and shows what is left.', repeat: 'monthly', time: '10:00',
    prompt: 'My income is 62,000. My costs: rent 18,500, food 11,200, travel 4,350, electricity 1,980, phone 799.\n\nUse @calculate for the sum of the costs and for what is left. Make a table with all costs, the sum and the rest.',
  },
  {
    name: 'Meals of the week', icon: 'write', about: 'Seven dinners, and one list for the shop.', repeat: 'weekly', time: '10:00', days: [0],
    prompt: 'Plan seven simple vegetarian dinners for two people, each ready in 30 minutes.\n\nFirst a table with the day and the meal. Then one shopping list for all of them, sorted by vegetables, dry goods and cooled goods.',
  },
  {
    name: 'Five words a day', icon: 'clock', about: 'A short language lesson with a test at the end.', repeat: 'daily', time: '07:30',
    prompt: 'Teach me five Spanish words for everyday life. For each give the English word, how it is said, and one short sentence with its translation.\n\nEnd with three questions to test myself, and the answers below them.',
  },
];
