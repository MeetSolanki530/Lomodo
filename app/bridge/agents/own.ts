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
const own = (name: string, risky: boolean, description: string, schema: Record<string, unknown>, run: Own['run']): Own => ({ from: 'own', name, risky, description, schema, run });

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

/** The tools that come with the app. The descriptions are for the model. */
const all: Own[] = [
  own('current_time', false, 'Gives the date and time of this computer. Give it another day to count the days until then, or since.', takes({ until: text('Only to count days: the other day, as year-month-day, such as 2027-02-14') }, []), ({ until: date }) => {
    const now = new Date();
    return `${counted(date, now)}${now.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;
  }),
  own('calculate', false, 'Works out a sum exactly. Use it for every sum, also for one in a story, such as a shared bill. Knows + - * / ^ %, brackets, sqrt, round, min, max, log, sin and cos.', takes({ sum: text('The whole sum in one go, with its divisions and percent signs, for example (14 * 37 - 9) / 23 or 18.5% * 240 + 7') }), ({ sum }) => worked(String(sum))),
  own('list_folder', false, 'Lists the files in a folder.', takes({ path: text('Folder, relative to the main folder. Use . for the main folder.') }, []), ({ path }, folder) => listFolder(folder, String(path ?? '.'))),
  own('read_file', false, 'Reads a text file.', takes({ path: text('File, relative to the main folder') }), ({ path }, folder) => readFile(folder, String(path))),
  own('open_media', false, 'Opens a picture or a recording, so that you can see or hear it.', takes({ path: text('File, relative to the main folder') }), ({ path }, folder) => openMedia(folder, String(path))),
  own('search_files', false, 'Finds words in the names and lines of all text files.', takes({ words: text('The exact words to look for') }), ({ words }, folder, signal) => searchFiles(folder, String(words), signal)),
  own('write_file', true, 'Saves a text file. Replaces a file that has the same name.', takes({ path: text('File, relative to the main folder'), text: text('The whole new text') }), ({ path, text: body }, folder) => write(folder, String(path), String(body))),
  own('web_search', true, 'Searches the web for what is new or changes: news, prices, versions, results, opening hours, and who holds an office. Not for knowledge that stays the same.', takes({ words: text('A few words to search for, as in a search engine') }), ({ words }, _, signal) => searchWeb(String(words), signal)),
  own('youtube_video', true, 'Tells what a YouTube video is about: its title, channel, length, and the description and chapters by its maker.', takes({ url: text('The address of the video') }), ({ url }, _, signal) => aboutVideo(String(url), signal)),
  own('weather', true, 'Gives the weather in a town now and for the next seven days.', takes({ place: text('The town and its country, such as Pune, India') }), ({ place }, _, signal) => weatherIn(String(place), signal)),
  own('read_web_page', true, 'Opens a web page and gives its text and links. Use it when you have an address, such as example.com/news.', takes({ url: text('The address of the page') }), ({ url }, _, signal) => readPage(String(url), signal)),
  own('run_command', true, 'Runs a command in Windows PowerShell 5.1 and gives its output. Use PowerShell commands such as Get-ChildItem and Measure-Object, not those of Linux.', takes({ command: text('For example (Get-ChildItem -File).Count') }), ({ command }, folder, signal) => powershell(String(command), folder, signal)),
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
