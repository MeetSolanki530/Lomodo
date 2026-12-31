import { appendFileSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import type { LogLine } from '../src/lib/backend/types.ts';

/** Lines that stay in the memory for the page. The engine alone writes ten for each answer. */
const KEPT = 3000;
/** Bytes of the file before a new one is begun. The one before it is kept. */
const LARGEST = 2_000_000;
/** Lines of a moment go out together. */
const PAUSE = 200;

/** What the app, its API and the engine do, for the page with the logs and for a file. Texts of chats and the API key never go in. */
export class Log {
  readonly #lines: LogLine[] = [];
  readonly #watchers = new Set<(lines: LogLine[]) => void>();
  #fresh: LogLine[] = [];
  #timer: NodeJS.Timeout | undefined;
  #last = 0;
  #over = false;

  constructor(readonly file: string, readonly secret: () => string = () => '') {}

  add(from: LogLine['from'], text: string, level: LogLine['level'] = 'info') {
    if (this.#over) return;
    const secret = this.secret();
    const line: LogLine = { id: ++this.#last, at: Date.now(), from, level, text: (secret ? text.replaceAll(secret, '(key)') : text).trimEnd().slice(0, 2000) };
    this.#lines.push(line);
    if (this.#lines.length > KEPT) this.#lines.splice(0, this.#lines.length - KEPT);
    this.#fresh.push(line);
    this.#timer ??= setTimeout(() => this.flush(), PAUSE).unref();
  }

  /** Gives everything that is known, and then each new line. */
  watch(watcher: (lines: LogLine[]) => void): () => void {
    this.flush();
    watcher([...this.#lines]);
    this.#watchers.add(watcher);
    return () => this.#watchers.delete(watcher);
  }

  flush() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const lines = this.#fresh;
    this.#fresh = [];
    if (!lines.length) return;
    this.#watchers.forEach((watcher) => watcher(lines));
    // The engine has a file of its own.
    const own = lines.filter((line) => line.from !== 'engine');
    if (own.length) this.#write(own.map(inFile).join(''));
  }

  /** Requests that break off at the end are not written any more. */
  close() {
    this.flush();
    this.#over = true;
  }

  #write(text: string) {
    try {
      if (existsSync(this.file) && statSync(this.file).size > LARGEST) {
        const before = this.file.replace(/\.log$/, '-before.log');
        rmSync(before, { force: true });
        renameSync(this.file, before);
      }
      appendFileSync(this.file, text);
    } catch { /* A full disk must not end the app. */ }
  }
}

const inFile = ({ at, from, level, text }: LogLine) => `${new Date(at).toISOString()} ${from}${level === 'info' ? '' : ` ${level}`} ${text.replace(/\r?\n/g, ' ')}\r\n`;

/** What the engine only says because it is asked for its layers ('-lv 4'): how it reads the file, plans the memory and prepares each answer. Warnings and errors are never left out. */
const CHATTER = /^(?:srv\s+(?:update_|update:|find_better|server_strea|get_availab|init:|init_listene.*(?:registered|enable))|slot\s+(?:operator|init_sampler|create_check|update_slots|get_availabl|launch_slot_:.*sampler|select:.*skipping)|cmn\s+(?!.*threadpool)|(?!srv |slot |cmn |llama_server))/;
export const isChatter = (line: string) => { const [, weight, text = ''] = /^[\d.]+ ([DIWE]) (.*)$/.exec(line) ?? []; return weight ? !['W', 'E'].includes(weight) && CHATTER.test(text.trim()) : false; };
/** How many layers of the model are on the graphics card, and how many it has. */
export function layersIn(text: string): [number, number] | null { const found = /offloaded (\d+)\/(\d+) layers to GPU/.exec(text); return found ? [Number(found[1]), Number(found[2])] : null; }

/** Takes the output of the engine as it comes and gives whole lines, with what the engine says about their weight. */
export function engineLines(say: (text: string, level: LogLine['level']) => void, heard?: (line: string) => void) {
  let rest = '';
  let quiet = false;
  return (data: string) => {
    const lines = (rest + data).split(/\r?\n/);
    rest = lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      heard?.(line);
      if (isChatter(line)) { quiet = true; continue; }
      // Its longer notes go on in lines without a time.
      if (quiet && !/^[\d.]+ [DIWE] /.test(line)) continue;
      quiet = false;
      // "0.06.599.061 I slot release: id 0": time since the start, weight, text.
      const [, weight = 'I', text = line] = /^[\d.]+ ([DIWE]) (.*)$/.exec(line) ?? [];
      say(text.trim(), weight === 'E' ? 'error' : weight === 'W' ? 'warn' : 'info');
    }
  };
}
