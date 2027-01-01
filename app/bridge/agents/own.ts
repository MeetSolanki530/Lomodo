import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import type { ToolInfo, ToolResult } from '../../src/lib/backend/agents.ts';
import { listFolder, openMedia, readFile, searchFiles, write } from './files.ts';
import { aboutVideo, searchWeb, weatherIn } from './search.ts';
import { worked } from './sums.ts';
import { readPage } from './web.ts';

const text = (description: string) => ({ type: 'string', description });
const takes = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
type Input = Record<string, unknown>;
interface Own extends ToolInfo { run(input: Input, folder: string, signal: AbortSignal): Promise<string | ToolResult> | string }
const own = (name: string, risky: boolean, description: string, schema: Record<string, unknown>, examples: Own['examples'], run: Own['run']): Own => ({ from: 'own', name, risky, description, schema, examples, run });
/** A description as the model gets it, with its examples. */
export const taught = ({ description, examples = [] }: Pick<ToolInfo, 'description' | 'examples'>) => [description, ...examples.map(([input, output]) => `Example: ${JSON.stringify(input)} gives: ${output}`)].join('\n');

const LISTED: Own['examples'] = [[{ path: '.' }, '<the names of the files and folders, one in each line>']];
const FOUND: Own['examples'] = [[{ words: 'rent 2026' }, 'a line for each place: <file>:<line number>: <the line>']];

/** A page that does not open is often tried again and again, and then even named as the source. */
const opened: typeof readPage = (url, signal, wanted) => readPage(url, signal, wanted).catch((error: Error) => { throw signal.aborted ? error : new Error(`${error.message} You have not read this page. Do not open it again and do not name it as a source. Use another page, or say that it did not open.`); });

const DAY = 86_400_000;
/** "2027-02-14 is a Sunday, in 45 days. " */
function counted(date: unknown, now: Date): string {
  if (date === undefined || date === null || date === '') return '';
  const [, year, month, day] = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(date)) ?? [];
  const then = Date.UTC(Number(year), Number(month) - 1, Number(day));
  if (!year || new Date(then).getUTCDate() !== Number(day)) throw new Error(`'${String(date).slice(0, 40)}' is no date. Write it as year-month-day.`);
  const days = Math.round((then - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
  const name = new Date(then).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return `${name} is ${days === 0 ? 'today. To count days, give the other day' : days > 0 ? `in ${days} ${days === 1 ? 'day' : 'days'}` : `${-days} ${days === -1 ? 'day' : 'days'} ago`}. Now it is `;
}

/** The tools that come with the app. The descriptions are for the model. What changes each day stands in <> in the examples, or a small model takes it for the truth. */
const all: Own[] = [
  own('current_time', false, 'Gives the date and time of this computer. It also counts the days from today to another date, before or after today. Use it for every question about how long ago or how long until.', takes({ date: text('Only to count days: the other date, past or future, as year-month-day') }, []), [
    [{}, '<weekday>, <day> <month> <year> at <time>'],
    [{ date: '2024-02-29' }, 'Thursday 29 February 2024 is <number> days ago. Now it is <weekday>, <day> <month> <year> at <time>'],
  ], ({ date }) => {
    const now = new Date();
    return `${counted(date, now)}${now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
  }),
  own('calculate', false, 'Works out a sum exactly. Use it for every sum, also for one in a story, such as a shared bill. Knows + - * / ^ %, brackets, pi, sqrt, round, min, max, log, sin and cos. It knows only numbers, no dates and no units.', takes({ sum: text('The whole sum in one go, with its divisions and percent signs, and with how many there are of each thing') }), [
    [{ sum: '540 / (3 * 12)' }, '15 (the price of one egg, when 3 boxes of 12 eggs cost 540)'],
    [{ sum: '18.5% * 240 + 7' }, '51.4'],
  ], ({ sum }) => worked(String(sum))),
  own('list_folder', false, 'Lists the files in a folder.', takes({ path: text('Folder, relative to the main folder. Use . for the main folder.') }, []), LISTED, ({ path }, folder) => listFolder(folder, String(path ?? '.'))),
  own('read_file', false, 'Reads a text file. When you do not know its exact name, use list_folder first.', takes({ path: text('File, relative to the main folder') }), [[{ path: 'notes/plan.txt' }, '<the text of the file>']], ({ path }, folder) => readFile(folder, String(path))),
  own('open_media', false, 'Opens a picture or a recording, so that you can see or hear it.', takes({ path: text('File, relative to the main folder') }), [[{ path: 'photos/garden.jpg' }, '<the picture itself>']], ({ path }, folder) => openMedia(folder, String(path))),
  own('search_files', false, 'Finds words in the names and lines of all text files.', takes({ words: text('The exact words to look for') }), FOUND, ({ words }, folder, signal) => searchFiles(folder, String(words), signal)),
  own('write_file', true, 'Saves a text file. Replaces a file that has the same name.', takes({ path: text('File, relative to the main folder'), text: text('The whole new text') }), [[{ path: 'shopping.txt', text: 'Bread\nMilk' }, 'Saved shopping.txt, 10 bytes.']], ({ path, text: body }, folder) => write(folder, String(path), String(body))),
  own('web_search', true, 'Searches the web for what is new or changes: news, prices, versions, results, opening hours, and who holds an office. Not for knowledge that stays the same.', takes({ words: text('A few words to search for, as in a search engine') }), [
    [{ words: 'library opening hours Oslo' }, 'up to six results, each as: <number>. <title>, <address>, <short excerpt>. Open the best address with read_web_page when the excerpt is not enough. Do not search again for the same with nearly the same words.'],
  ], ({ words }, _, signal) => searchWeb(String(words), signal)),
  own('youtube_video', true, 'Tells what a YouTube video is about: its title, channel, length, and the description and chapters by its maker.', takes({ url: text('The address of the video') }), [[{ url: 'https://www.youtube.com/watch?v=<id>' }, 'Video on YouTube: <title>, Channel: <name>, Length: <minutes>, Published: <date>, Description by its maker: <text>']], ({ url }, _, signal) => aboutVideo(String(url), signal)),
  own('weather', true, 'Gives the weather in one town now and for seven days, beginning with today. Call it once for each town.', takes({ place: text('The town and its country, in English') }), [
    [{ place: 'Oslo, Norway' }, 'Now: <sky>, <degrees>, <rain>, <wind>. Then a line for each day: Today, <date>: <sky>, <lowest> to <highest> °C, <rain and its chance>, <strongest wind>. Tomorrow, <date>: and so on.'],
  ], ({ place }, _, signal) => weatherIn(String(place), signal)),
  own('read_web_page', true, 'Opens a web page or a feed (RSS, Atom) and gives its text and links. Use it when you have an address, such as example.com/news. When only what is new or only one subject is wanted, say so with hours and about, so that the rest does not take your room.', takes({
    url: text('The address of the page'), hours: { type: 'integer', minimum: 1, maximum: 8760, description: 'Only for feeds: entries of the last so many hours, such as 24 for a day or 168 for a week' }, about: text('Only what is about these words, such as: models, API. Leave it out to get everything.'),
  }, ['url']), [
    [{ url: 'https://example.com/opening-hours' }, '<title>, then the text of the page, with links as [words](address)'],
    [{ url: 'https://example.com/feed.xml', hours: 72 }, 'only the entries of the last 72 hours, each with title, time, link and summary'],
  ], ({ url, hours, about }, _, signal) => opened(String(url), signal, { ...(Number(hours) > 0 ? { hours: Number(hours) } : {}), ...(typeof about === 'string' && about.trim() ? { about: about.trim() } : {}) })),
  own('run_command', true, 'Runs a command in Windows PowerShell 5.1 and gives its output. Use PowerShell commands such as Get-ChildItem and Measure-Object, not those of Linux.', takes({ command: text('The whole command') }), [[{ command: '(Get-ChildItem -File).Count' }, '<number>']], ({ command }, folder, signal) => powershell(String(command), folder, signal)),
];

export const ownTools: ToolInfo[] = all.map(({ run: _, ...info }) => info);
/** These need a folder. */
export const fileTools = ['list_folder', 'read_file', 'open_media', 'search_files', 'write_file'];
export async function useOwn(name: string, input: Input, folder: string, signal: AbortSignal): Promise<ToolResult> {
  const tool = all.find((t) => t.name === name);
  if (!tool) throw new Error(`There is no tool ${name}.`);
  const result = await tool.run(input, folder, signal);
  return typeof result === 'string' ? { text: result } : result;
}

function powershell(command: string, folder: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    // UTF-8, or letters outside English would arrive broken.
    const script = `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}`;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { cwd: folder || homedir(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let size = 0;
    const keep = (chunk: Buffer) => { if (size < 400_000) out.push(chunk); size += chunk.length; };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let why = '';
    const end = (reason: string) => { why = reason; spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); };
    const timer = setTimeout(() => end('The command took longer than 60 seconds and was stopped.'), 60_000);
    const stop = () => end('Stopped.');
    signal.addEventListener('abort', stop, { once: true });
    child.once('error', reject);
    child.once('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      // Errors come as XML when nobody watches the console.
      const said = Buffer.concat(out).toString('utf8').replace(/#< CLIXML[\s\S]*?<\/Objs>/g, (xml) => [...xml.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]!.replaceAll('_x000D__x000A_', '\n').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&')).join('')).trim();
      // The lines after the reason show our own wrapping, which only confuses the model.
      const clear = said.replace(/\r?\nAt line:\d+ char:[\s\S]*?(?=\n\S[^+]*? : |$)/g, '');
      if (why) return reject(new Error(`${why}${said ? `\n${said}` : ''}`));
      if (code) return reject(new Error(clear || `No output, ended with code ${code}.`));
      resolve(said || 'Done, without output.');
    });
  });
}
