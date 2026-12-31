import type { Skill } from '../src/lib/backend/types.ts';
import { AGAIN, INSTALL, RUN, misses } from '../src/lib/tools.ts';
import type { Box, Job, Kind } from './box.ts';
import type { Skills } from './skills.ts';

/** What a model can do with the programs of skills, in a chat and as an agent. Both run in the box. */
type Input = Record<string, unknown>;
type Known = Pick<Skill, 'name' | 'files'>;
const programsOf = ({ name, files }: Known) => files.filter((f) => f.runs).map((f) => `${name}/${f.path}`);
export const hasPrograms = (skill: Known) => programsOf(skill).length > 0;

/** The two tools as a model gets them. None without a program that can run. */
export function programTools(skills: Known[]): { type: 'function'; function: { name: string; description: string; parameters: Input } }[] {
  const all = skills.flatMap(programsOf).slice(0, 60);
  if (!all.length) return [];
  return [
    { type: 'function', function: { name: RUN, description: 'Runs a program of a skill and gives what it says. Use it when the instructions of the skill name a program or a script.', parameters: { type: 'object', properties: {
      program: { type: 'string', enum: all, description: 'The program' },
      arguments: { type: 'array', items: { type: 'string' }, description: 'What the instructions put after the name of the program, one part each. The text from input can be named as the file input.txt.' },
      input: { type: 'string', description: 'The whole text that the program works on, word for word. It gets it on standard input and as the file input.txt.' },
    }, required: ['program'] } } },
    { type: 'function', function: { name: INSTALL, description: 'Installs packages that a program of a skill needs. Only when a program failed because one is missing, or the user asks for it.', parameters: { type: 'object', properties: {
      kind: { type: 'string', enum: ['python', 'node'], description: 'python for .py, node for .js' },
      packages: { type: 'array', items: { type: 'string' }, description: 'Names of the packages. The name python gets Python itself, when it is missing.' },
    }, required: ['kind', 'packages'] } } },
  ];
}
/** The name of the skill in 'short-mail/scripts/check.py'. */
export const skillIn = (program: unknown) => String(program ?? '').split('/')[0]!;
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))) : typeof value === 'string' && value ? [value] : []);

/** How long a program that missed a package may start again by itself. The person agreed to this very run. */
const FRESH = 600_000;

export class Programs {
  /** What failed for want of a package, by who asked for it. */
  readonly #waiting = new Map<string, { at: number; again: (signal: AbortSignal) => Promise<string> }>();

  constructor(readonly box: Box, readonly skills: Skills) {}

  /** 'names' are the skills that may be used, and 'owner' is the chat or run that asks. */
  async use(name: string, input: Input, names: string[], { owner = '', given = [], folder, save }: Partial<Pick<Job, 'given' | 'folder'>> & Pick<Job, 'save'> & { owner?: string }, signal: AbortSignal): Promise<string> {
    if (name === INSTALL) {
      const done = await this.box.install(input.kind as Kind, list(input.packages), signal);
      const waiting = this.#waiting.get(owner);
      this.#waiting.delete(owner);
      if (!waiting || Date.now() - waiting.at > FRESH) return done;
      // Small models lose the thread here. So the program that was allowed a moment ago runs again.
      return `${done}\n\n${await waiting.again(signal).then((said) => `${AGAIN}\n${said}`, (error: Error) => `The program ran again, and failed: ${error.message}`)}`;
    }
    if (name !== RUN) throw new Error(`There is no tool ${name}.`);
    const wanted = String(input.program ?? '').replaceAll('\\', '/').replace(/^\.\//, '');
    const all = names.map((n) => this.skills.use(n)).flatMap(programsOf);
    // Models also write the short path that stands in the skill.
    const found = all.includes(wanted) ? [wanted] : all.filter((p) => p.slice(p.indexOf('/') + 1) === wanted);
    if (found.length !== 1) throw new Error(`There is no program '${wanted.slice(0, 200)}'. These exist: ${all.join(', ') || 'none'}.`);
    const skill = skillIn(found[0]);
    const job: Job = { skill: this.skills.folderOf(skill), path: found[0]!.slice(skill.length + 1), args: list(input.arguments), input: typeof input.input === 'string' ? input.input : '', given, folder, save };
    const go = async (now: AbortSignal): Promise<string> => {
      try { return await this.box.run(job, now); } catch (error) {
        if (misses((error as Error).message)) this.#waiting.set(owner, { at: Date.now(), again: go });
        if (!job.input && !job.args.length && !given.length && !misses((error as Error).message)) throw new Error(`${(error as Error).message}\n(The program was given no input and no arguments.)`);
        throw error;
      }
    };
    this.#waiting.delete(owner);
    return go(signal);
  }
}
