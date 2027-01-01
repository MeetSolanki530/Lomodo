import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent, Decision, ModelInput, ModelOutput, Run, RunEvent, RunRequest, RunSummary, Step, ToolInfo, ToolResult, ToolUse } from '../../src/lib/backend/agents.ts';
import { failedTool } from '../../src/lib/tools.ts';
import { addressesIn } from '../../src/lib/tasks.ts';
import type { AgentBook } from './book.ts';
import { team } from './check.ts';
import type { Servers } from './mcp.ts';
import { needs, partOf, refsIn, stow } from './media.ts';
import { schemaOf } from '../../src/lib/agents/config.ts';
import { runFunction } from './code.ts';
import { askModel } from './model.ts';
import { ownTools, taught, useOwn } from './own.ts';
import { sendRequest } from './web.ts';
import { type Programs, hasPrograms, programTools, skillIn } from '../programs.ts';
import { type Skills, chooserOf, howToRun, startOf, withPlaces } from '../skills.ts';

type Message = Record<string, unknown>;
export interface Deps {
  book: AgentBook;
  servers: Servers;
  /** A streamed chat completion, through the gateway. */
  ask(body: Record<string, unknown>, signal: AbortSignal): Promise<Response>;
  /** Writes down a recording with a model that hears. */
  hear(model: string, sound: Buffer, type: string, signal: AbortSignal): Promise<string>;
  /** What the API calls this model, or null when it is gone. */
  modelName(id: string): string | null;
  /** What a model can take in. Empty is the model in use. Null when that is not known. */
  senses(id: string): { sees: boolean; hears: boolean } | null;
  /** Tokens that the model can keep in mind. */
  context(): number;
  /** Instructions for kinds of work, which agents can be given like tools. */
  skills?: Skills;
  /** Runs the programs of skills. */
  programs?: Programs;
  /** Saves a file in the folder for downloads, and gives its place. */
  keep?(name: string, data: Buffer): string;
}
/** What else a run can start with, when it comes through the API. */
export interface Start { by?: 'app' | 'api'; /** One that is not saved, such as for a task. */ agent?: Agent; /** Tokens of one answer at most. What was written until then is kept. */ longest?: number; /** After each result the model reads its instructions again, because small ones lose sight of them behind long texts. */ remind?: boolean; /** The conversation before the question. */ before?: Message[]; /** The question with its pictures and sounds, in the parts of chat completions. */ content?: Message[]; /** Instructions of the app that asks. */ extra?: string; /** Nobody can be asked, so tools that ask are refused. */ alone?: boolean }

interface Live { run: Run; control: AbortController; waiting: Map<string, (decision: Decision) => void>; allowed: Set<string>; stepwise: boolean; start: Start; done: Promise<Run>; /** What was said in the recordings, by their reference. */ heard: Map<string, string>; /** Letters that the model has to read so far, and how many of them are one token, as this model counts. */ filled?: number; each?: number }
interface Outcome { text: string; /** An agent ended the loop. */ finished?: boolean }
/** A tool as the model sees it, and what happens when it is called. */
interface Offer { schema: Message; use?: ToolUse; job?: Agent; to?: Agent; finish?: boolean; /** Opens a skill, or one of its files. */ skill?: 'use' | 'read'; /** Runs a program of a skill, or installs a package for one. */ program?: string; required: string[] }

const MOST_HANDOFFS = 10;
const DEEPEST = 6;
/** The same call so often ends the run. The third time it is only told so. */
const STUBBORN = 4;
/** So often a model is asked to begin with a tool, and so many tokens a call can have when it does not think. */
const [ASKED, CALL] = [2, 1024];
/** Measured: with these words also models that ignore 'required' call a tool at once (Qwen without thinking). */
const TOOL_FIRST = 'First get what the task needs: your next message is only a call of a tool, without any text. You write the answer later, when you have its result.';
const toolFirst = (messages: Message[], again: boolean): Message[] => [...(messages[0]?.role === 'system' ? [{ ...messages[0], content: `${messages[0].content}\n\n${TOOL_FIRST}` }, ...messages.slice(1)] : [{ role: 'system', content: TOOL_FIRST }, ...messages]), ...(again ? [{ role: 'user', content: 'You have not used a tool yet. Call the one that fits now.' }] : [])];
/** Tokens that one more call and a short result need. */
const ONE_MORE = 700;
/** A call that a model wrote as words, because it may call nothing any more. */
const CALL_IN_WORDS = /<tool_call>|<function=\w/;
/** For a model without tools that calls one all the same. */
const ALONE = 'You have no tools. Write the answer itself now, in words.';
const ENOUGH = 'There is no room for more tools. Write the whole answer now, with what you have found until here. Say in one line what you could not look up, if something important is missing.';
/** Measured with LFM3 1.7B: with these words it keeps the other values of its call, such as the hours, 6 times of 6. With the address alone never. What is opened already is left out, because small models else open the first address again and again. */
const again = (question: string, open: string[], ending: boolean, chosen = '') => {
  if (open.length && !ending) return `The result stands above. ${open.length === 1 ? 'One address is' : `${open.length} addresses are`} not opened yet. Call the tool again in the same way as before, with the same other values${chosen && ` (${chosen})`}, for the next one: ${open[0]}`;
  const rest = addressesIn(question).reduce((text, address) => text.replaceAll(address, ''), question).replace(/^[\s\-*•]*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return `${addressesIn(question).length ? 'All addresses are opened, and the results stand above. ' : ''}The instructions again:\n${rest}\n\n${ending ? ENOUGH : 'If something is still missing, get it with a tool. Otherwise write the whole result now, exactly as the instructions say.'}`;
};
const TOO_LONG = /request has \d+ tokens|exceeds? the (available )?context/i;
/** The longest results of tools are cut until all of it fits. */
function fitted(messages: Message[], most: number): Message[] {
  const all = messages.map((m) => ({ ...m }));
  const length = () => JSON.stringify(all).length;
  for (let i = 0; i < 400 && length() > most; i++) {
    const long = all.filter((m) => m.role === 'tool' && typeof m.content === 'string' && m.content.length > 400).sort((a, b) => String(b.content).length - String(a.content).length)[0];
    if (!long) break;
    long.content = `${String(long.content).slice(0, Math.max(300, Math.floor(String(long.content).length * 0.7)))}\n(Shortened.)`;
  }
  return all;
}
export const SKILL = 'skill';
const SAID = '(What is said in this recording: ';
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
const asText = (content: unknown): string => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((c: { text?: string }) => c.text ?? '').filter(Boolean).join('\n') : '');
const toolKey = (use: ToolUse) => `${use.from}/${use.name}`;

/** Puts in the values that earlier agents saved. {name?} may be missing. */
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{([a-zA-Z_]\w*)(\?)?\}/g, (all, name: string, optional) => (Object.hasOwn(values, name) ? values[name]! : optional ? '' : all));

/** Runs agents, and writes down every step. */
export class Runner {
  readonly #live = new Map<string, Live>();
  readonly #listeners = new Set<(event: RunEvent) => void>();

  constructor(readonly deps: Deps) {}

  on(listener: (event: RunEvent) => void): () => void { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #tell(event: RunEvent) { for (const listener of [...this.#listeners]) listener(event); }

  /** An agent is at work. One that waits for a yes may wait for hours. */
  get working() { return [...this.#live.values()].some(({ run }) => run.state === 'running'); }

  /** Also while it goes on. */
  run(id: string): Run | null { return this.#live.get(id)?.run ?? this.deps.book.run(id); }
  runs(agent?: string): RunSummary[] { return this.deps.book.runs(agent); }
  done(id: string): Promise<Run> { return this.#live.get(id)?.done ?? Promise.resolve(this.deps.book.run(id)!); }
  stop(id: string) { this.#live.get(id)?.control.abort(); }
  close() { for (const { control } of this.#live.values()) control.abort(); }

  remove(id: string) {
    if (this.#live.has(id)) throw new Error('This run is still going on. Stop it first.');
    return this.deps.book.removeRun(id);
  }

  decide(id: string, step: string, decision: Decision) {
    const answer = this.#live.get(id)?.waiting.get(step);
    if (!answer) throw new Error('This step isn’t waiting for an answer.');
    answer(decision);
  }

  /** Starts at once and goes on by itself. */
  start(request: RunRequest, start: Start = {}): Run {
    const agents = this.deps.book.agents();
    const root = start.agent ?? agents.find((a) => a.id === request.agentId);
    if (!root) throw new Error('This agent doesn’t exist.');
    const seed = request.from ? this.#seed(request.from, agents) : null;
    const input = seed?.input ?? request.input.trim();
    const files = [...(request.images ?? []), ...(request.audio ?? [])].map(partOf);
    const content = start.content ?? (files.length ? [...files, ...(input ? [{ type: 'text', text: input }] : [])] : null);
    if (!input && !content?.length) throw new Error('Write what the agent should do.');
    const thread = request.thread || `thread_${randomUUID().replaceAll('-', '')}`;
    const run: Run = {
      id: `run_${randomUUID().replaceAll('-', '')}`, agentId: root.id, agentName: root.name, thread, by: start.by ?? 'app', state: 'running', input, output: '', began: Date.now(), ended: null, tokensIn: 0, tokensOut: 0,
      steps: [], values: { ...seed?.values, ...request.values, input }, design: structuredClone(team(seed?.agent ?? root, agents).concat(seed && !team(seed.agent, agents).some((a) => a.id === root.id) ? [root] : [])),
      media: [...(seed?.media ?? [])], given: seed?.given ?? [],
    };
    const before = (start.before ?? (request.thread ? this.#said(request.thread, run.media) : [])).map((m) => ({ ...m, content: stow(m.content, run.media) }));
    const question = stow(content ?? input, run.media);
    if (!seed) run.given = refsIn(question);
    const talk = seed?.messages ?? [...before, { role: 'user', content: question }];
    this.#fits(seed?.agent ?? root, talk);
    const live: Live = { run, control: new AbortController(), waiting: new Map(), allowed: new Set(), stepwise: request.stepwise ?? false, start, done: null as never, heard: new Map() };
    this.#live.set(run.id, live);
    this.deps.book.saveRun(run);
    this.#changed(live);
    // The caller first gets the run, then its steps.
    live.done = Promise.resolve().then(() => this.#agent(live, seed?.agent ?? root, talk, null, 0))
      .then(({ text }) => { run.output = text; run.state = 'done'; }, (error) => { run.state = live.control.signal.aborted ? 'stopped' : 'failed'; if (run.state === 'failed') run.error = reason(error); })
      .then(() => {
        run.ended = Date.now();
        this.#live.delete(run.id);
        try { this.deps.book.saveRun(run); } catch { /* The app is closing. */ }
        this.#changed(live);
        return run;
      });
    return run;
  }

  /** Question and answer of earlier runs. What tools said is left out, to save room. */
  #said(thread: string, media: string[]): Message[] {
    return this.deps.book.thread(thread).filter((r) => r.state === 'done').flatMap((r) => {
      // The pictures and sounds of an earlier question move into this run.
      const files = (r.given ?? []).flatMap((ref) => { const file = r.media[Number(ref.slice(6))]; return file ? [file.startsWith('data:') ? partOf(file) : { type: 'input_audio', input_audio: { data: file, format: 'wav' } }] : []; });
      return [{ role: 'user', content: files.length ? stow([...files, ...(r.input ? [{ type: 'text', text: r.input }] : [])], media) : r.input }, { role: 'assistant', content: r.output }];
    });
  }

  /** Says at once when a model cannot see or hear what it is given. */
  #fits(agent: Agent, talk: Message[]) {
    const senses = agent.kind === 'model' ? this.deps.senses(agent.model) : null;
    const { sees, hears } = needs(talk);
    if (senses && sees && !senses.sees) throw new Error(`The model of ${agent.name} can’t see pictures. Choose one that can.`);
    if (senses && hears && !senses.hears) throw new Error(`The model of ${agent.name} can’t hear. Choose one that can.`);
  }

  /** Where a new run goes on from an old one. */
  #seed({ run: id, step: stepId, output, messages }: NonNullable<RunRequest['from']>, agents: Agent[]): { agent: Agent; messages: Message[]; input: string; values: Record<string, string>; media: string[]; given: string[] } {
    const run = this.run(id);
    const step = run?.steps.find((s) => s.id === stepId);
    const parent = run?.steps.find((s) => s.id === step?.parent);
    if (!run || !step || !parent || parent.parent || !['model', 'tool'].includes(step.kind)) throw new Error('A run can only go on from a question to the model or a tool of the first agent.');
    const agent = agents.find((a) => a.id === step.agent);
    if (!agent) throw new Error('The agent of this step was deleted.');
    const without = (all: Message[]) => all.filter((m) => m.role !== 'system');
    const base = { agent, input: run.input, values: run.values, media: run.media, given: run.given };
    if (step.kind === 'model') return { ...base, messages: without(messages ?? (step.input as ModelInput).messages) };
    const mine = run.steps.filter((s) => s.parent === parent.id);
    const asked = mine.slice(0, mine.indexOf(step)).findLast((s) => s.kind === 'model')!;
    const { text, calls, thinking } = asked.output as ModelOutput;
    const after = mine.slice(mine.indexOf(asked) + 1);
    const next = after.findIndex((s) => s.kind === 'model');
    const results = next < 0 ? after : after.slice(0, next);
    return {
      ...base, messages: [...without((asked.input as ModelInput).messages), said(text, thinking, calls),
        ...calls.map((call, i) => ({ role: 'tool', tool_call_id: call.id, name: call.name, content: results[i] === step ? output ?? String(step.output ?? '') : String(results[i]?.output ?? results[i]?.error ?? 'Not used.') }))],
    };
  }

  #changed({ run }: Live) {
    const { steps: _, values, design: __, media: ___, given: ____, ...rest } = run;
    this.#tell({ type: 'run', run: { ...rest }, values: { ...values } });
  }
  #open(live: Live, fields: Pick<Step, 'kind' | 'agent' | 'name' | 'parent' | 'input'> & Partial<Step>): Step {
    const step: Step = { id: `step_${randomUUID().replaceAll('-', '').slice(0, 20)}`, state: 'running', began: Date.now(), ended: null, output: null, ...fields };
    live.run.steps.push(step);
    this.#tell({ type: 'step', run: live.run.id, step });
    return step;
  }
  #close(live: Live, step: Step, fields: Partial<Step> = {}) {
    Object.assign(step, { state: 'done', ended: Date.now(), ...fields });
    this.#tell({ type: 'step', run: live.run.id, step });
    try { this.deps.book.saveRun(live.run); } catch { /* The app is closing. */ }
  }

  async #agent(live: Live, agent: Agent, messages: Message[], parent: string | null, depth: number, inLoop = false): Promise<Outcome> {
    if (depth > DEEPEST) throw new Error('Too many agents call each other in a row. Remove a link between them.');
    const question = asText(messages.findLast((m) => m.role === 'user')?.content);
    let now = agent;
    let talk = messages;
    for (let handed = 0; ; handed++) {
      if (handed > MOST_HANDOFFS) throw new Error(`The conversation was handed over ${MOST_HANDOFFS} times without an answer.`);
      const step = this.#open(live, { kind: 'agent', agent: now.id, name: now.name, parent, input: question });
      try {
        const got = now.kind === 'model' ? await this.#turns(live, now, talk, step, depth, inLoop) : { ...(await this.#order(live, now, question, step, depth)), next: undefined, talk };
        if (got.next) { this.#close(live, step, { output: null }); now = got.next; talk = got.talk; continue; }
        if (now.saveAs && !got.finished) { live.run.values[now.saveAs] = got.text; this.#changed(live); }
        this.#close(live, step, { output: got.text });
        return { text: got.text, finished: got.finished };
      } catch (error) {
        this.#close(live, step, { state: 'failed', error: live.control.signal.aborted ? 'Stopped' : reason(error) });
        throw error;
      }
    }
  }

  /** Its agents one after the other. Each gets the answer of the one before. */
  async #order(live: Live, agent: Agent, question: string, step: Step, depth: number): Promise<Outcome> {
    const steps = agent.agents.filter((a) => !a.off).map(({ id }) => live.run.design.find((a) => a.id === id)).filter((a) => a !== undefined);
    if (!steps.length) throw new Error(`${agent.name} has no agents to run.`);
    let text = question;
    // Of a loop the result is what was saved last: the text, and not the notes about it.
    const result = () => { const kept = agent.kind === 'loop' ? steps.findLast((a) => a.saveAs && Object.hasOwn(live.run.values, a.saveAs)) : undefined; return kept ? live.run.values[kept.saveAs]! : text; };
    for (let round = 0; round < (agent.kind === 'loop' ? agent.rounds : 1); round++) {
      for (const one of steps) {
        const got = await this.#agent(live, one, [{ role: 'user', content: text }], step.id, depth + 1, agent.kind === 'loop');
        // Whoever ends the loop has no text of its own. The last one counts.
        if (got.finished) return { text: steps.some((a) => a.saveAs) ? result() : got.text || text };
        text = got.text;
      }
    }
    return { text: result() };
  }

  /** What the model can call: tools, other agents, and the end of a loop. */
  async #offers(live: Live, agent: Agent, inLoop: boolean): Promise<Map<string, Offer>> {
    const offers = new Map<string, Offer>();
    const add = (wanted: string, description: string, parameters: Record<string, unknown>, more: Omit<Offer, 'schema' | 'required'>) => {
      const plain = wanted.replace(/[^\w-]+/g, '_').slice(0, 60) || 'tool';
      let name = plain;
      for (let i = 2; offers.has(name); i++) name = `${plain}_${i}`;
      offers.set(name, { ...more, required: Array.isArray(parameters.required) ? parameters.required as string[] : [], schema: { type: 'function', function: { name, description, parameters } } });
    };
    const mine = this.deps.book.httpTools();
    const skills = this.#skills(agent);
    if (skills.length > 1) { const { function: { name, description, parameters } } = chooserOf(skills.map(({ name: skill, description: about }) => ({ name: skill, description: about }))) as { function: { name: string; description: string; parameters: Record<string, unknown> } }; add(name, description, parameters, { skill: 'use' }); }
    if (skills.some((s) => s.files.length)) add('read_skill_file', 'Reads a text file that belongs to a skill.', { type: 'object', properties: { ...(skills.length > 1 ? { name: { type: 'string', enum: skills.map((s) => s.name), description: 'The skill' } } : {}), path: { type: 'string', description: 'The file, as the skill names it' } }, required: [...(skills.length > 1 ? ['name'] : []), 'path'] }, { skill: 'read' });
    if (this.deps.programs) for (const { function: f } of programTools(skills)) add(f.name, f.description, f.parameters, { program: f.name });
    for (const use of agent.tools.filter((t) => !t.off && t.from !== SKILL)) {
      const info = await this.info(use, mine);
      add(info.name, taught(info), info.schema, { use });
    }
    for (const { id, how } of agent.agents.filter((a) => !a.off)) {
      const other = live.run.design.find((a) => a.id === id);
      if (!other) continue;
      const about = other.description || `The agent ${other.name}.`;
      if (how === 'handoff') add(`transfer_to_${other.name.replaceAll('-', '_')}`, `Hands the whole conversation over to the agent ${other.name}, which then answers. ${about}`, { type: 'object', properties: {}, required: [] }, { to: other });
      else add(other.name.replaceAll('-', '_'), about, { type: 'object', properties: { input: { type: 'string', description: 'The whole task, with everything this agent needs to know. It does not see the conversation.' } }, required: ['input'] }, { job: other });
    }
    if (inLoop) add('finish_loop', 'Ends the work, because the result is good enough. Call it only when nothing has to change any more.', { type: 'object', properties: {}, required: [] }, { finish: true });
    return offers;
  }

  /** The skills of an agent. One that is gone or switched off is said at once, because the agent would work without its instructions. */
  #skills(agent: Agent) { return agent.tools.filter((t) => t.from === SKILL && !t.off).map(({ name }) => this.deps.skills!.use(name)); }

  /** A skill as a model reads it. An agent opens the files by itself. */
  #skillText(name: string, agent: Agent): string {
    const skill = this.deps.skills!.use(name);
    const runs = agent.tools.some((t) => t.from === 'own' && t.name === 'run_command' && !t.off);
    const files = skill.files.length ? `Files of this skill, which read_skill_file opens: ${skill.files.slice(0, 60).map((f) => f.path).join(', ')}.` : '';
    const boxed = !!this.deps.programs && skill.files.some((f) => f.runs);
    const first = skill.files.find((f) => f.program && !(boxed && f.runs));
    const programs = boxed ? howToRun(name, skill.files) : first ? (runs ? `To run a program of it, use run_command with its path as it is written here, such as: ${startOf(first.path)}` : 'You have no tool that runs its programs. Do the work yourself, and say so when that is not possible.') : '';
    return `<skill name="${name}">\n${[skill.text, files, programs].filter(Boolean).join('\n\n')}\n</skill>`;
  }

  /** A tool as it is now. */
  async info({ from, name }: ToolUse, http = this.deps.book.httpTools()): Promise<ToolInfo> {
    const gone = () => new Error(`The tool ${name} no longer exists. Remove it from the agent.`);
    if (from === 'own') { const found = ownTools.find((t) => t.name === name); if (!found) throw gone(); return found; }
    if (from === 'http') {
      const tool = http.find((t) => t.name === name);
      if (!tool) throw gone();
      return { from, name, description: tool.description, risky: tool.method !== 'GET', schema: schemaOf(tool.values) };
    }
    if (from === 'code') {
      const tool = this.deps.book.codeTools().find((t) => t.name === name);
      if (!tool) throw gone();
      return { from, name, description: tool.description, risky: true, schema: schemaOf(tool.values) };
    }
    const server = await this.deps.servers.connect(from.slice('mcp:'.length));
    if (server.state !== 'ready') throw new Error(server.error ?? 'The server of a tool isn’t ready.');
    const found = server.tools.find((t) => t.name === name);
    if (!found) throw gone();
    return found;
  }

  async useTool({ from, name }: ToolUse, input: Record<string, unknown>, folder: string, signal: AbortSignal): Promise<ToolResult> {
    if (from === 'own') return useOwn(name, input, folder, signal);
    if (from === 'code') {
      const tool = this.deps.book.codeTools().find((t) => t.name === name);
      if (!tool) throw new Error(`The tool ${name} no longer exists.`);
      return { text: await runFunction(this.deps.programs!.box, tool, input, (file, data) => this.#keep(folder, file, data), signal) };
    }
    if (from !== 'http') return this.deps.servers.use(from.slice('mcp:'.length), name, input, signal);
    const tool = this.deps.book.httpTools().find((t) => t.name === name);
    if (!tool) throw new Error(`The tool ${name} no longer exists.`);
    return sendRequest(tool, input, signal);
  }

  /** Asks the model, does what it calls, and asks again, until it answers. */
  async #turns(live: Live, agent: Agent, before: Message[], parent: Step, depth: number, inLoop: boolean): Promise<Outcome & { next?: Agent; talk: Message[] }> {
    const { signal } = live.control;
    const model = agent.model ? this.deps.modelName(agent.model) : '';
    if (model === null) throw new Error(`The model of ${agent.name} is no longer on this PC. Choose another one.`);
    const offers = await this.#offers(live, agent, inLoop);
    const [skill, another] = this.#skills(agent);
    // One skill is always followed. With several, the model opens the one that fits.
    const system = [fill(agent.instructions, live.run.values).trim(), skill && !another ? `Follow the instructions of this skill.\n\n${this.#skillText(skill.name, agent)}` : '', shelf(agent, offers), crew(offers), depth ? '' : live.start.extra?.trim()].filter(Boolean).join('\n\n');
    const settings: Record<string, unknown> = {
      ...(agent.temperature === null ? {} : { temperature: agent.temperature }),
      ...(agent.effort ? { chat_template_kwargs: { enable_thinking: agent.effort !== 'off' }, ...(['on', 'off'].includes(agent.effort) ? {} : { reasoning_effort: agent.effort }) } : {}),
      ...(agent.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: agent.schema } } } : {}),
    };
    const tools = [...offers.values()].map((o) => o.schema);
    /** What was called before, because small models often repeat a call that brought nothing new. */
    const called = new Map<string, { times: number; failed: boolean }>();
    const { longest } = live.start;
    /** How often it was asked for a tool and gave none. */
    let unused = 0;
    const messages: Message[] = [...(system ? [{ role: 'system', content: system }] : []), ...(tools.length ? await this.#withWords(live, agent, model, before, parent) : before)];
    /** It only repeats itself, so it has to write now. */
    let stuck = false;
    /** It wrote a call where the answer belongs, so it does not see its tools any more. */
    let bare = false;
    /** The engine refused a question because it was too long. */
    let refused = 0;
    for (let turn = 0; turn < agent.maxTurns + refused; turn++) {
      const context = this.deps.context();
      const forAnswer = longest ?? Math.min(2048, Math.round(context / 4));
      const each = live.each ?? 3;
      const remind = live.start.remind && called.size > 0;
      const weight = JSON.stringify(tools).length + (remind ? live.run.input.length + 400 : 0);
      // A model goes on looking things up until nothing fits any more. Before that, and in its last turn, it has to answer with what it has.
      const ending = called.size > 0 && (stuck || refused > 0 || turn === agent.maxTurns - 1 || (JSON.stringify(messages).length + weight) / each + forAnswer + ONE_MORE > context);
      const first = agent.mustUse && tools.length > 0 && !called.size && unused < ASKED;
      // A call is short, so an answer out of the head ends soon. One that is longer, such as a whole file, has its second turn for it.
      const short = first && !unused && agent.effort === 'off';
      const input: ModelInput = { model, messages: bare && !ending ? [...messages, { role: 'user', content: ALONE }] : first ? toolFirst(messages, unused > 0) : ending ? [...fitted(messages, (context - forAnswer) * each - weight - ENOUGH.length - 200), { role: 'user', content: remind ? again(live.run.input, [], true) : ENOUGH }] : [...messages, ...(remind ? [{ role: 'user', content: again(live.run.input, this.#unopened(live), false, this.#chosen(live)) }] : [])], tools: bare ? [] : tools, settings: { ...settings, ...(longest ? { max_tokens: longest } : {}), ...(ending && !bare ? { tool_choice: 'none' } : {}), ...(first ? { tool_choice: 'required', ...(short ? { max_tokens: CALL } : {}) } : {}) } };
      // There from the start: the page adds each word to it.
      const answer: ModelOutput = { thinking: '', text: '', calls: [] };
      const step = this.#open(live, { kind: 'model', agent: agent.id, name: model || 'model', parent: parent.id, input, output: answer });
      let got;
      try {
        signal.throwIfAborted();
        got = await askModel(this.deps.ask, input, live.run.media, answer, signal, (piece) => this.#tell({ type: 'piece', run: live.run.id, step: step.id, ...piece }));
      } catch (error) {
        this.#close(live, step, { state: 'failed', error: signal.aborted ? 'Stopped' : reason(error) });
        if (!signal.aborted && called.size > 0 && refused < 2 && TOO_LONG.test(reason(error))) { refused++; live.each = each * 0.75; continue; }
        throw error;
      }
      if (got.tokensIn) live.each = Math.min(4, Math.max(1.5, (JSON.stringify(input.messages).length + weight) / got.tokensIn));
      if (ending) { if (!stuck && turn < agent.maxTurns + refused - 1) live.run.full = true; if (answer.text.trim()) answer.calls = []; }
      live.run.tokensIn += got.tokensIn;
      live.run.tokensOut += got.tokensOut;
      const { cut, ...counts } = got;
      if (ending ? CALL_IN_WORDS.test(answer.text) : !tools.length && /^\s*(?:<tool_call>|<function=\w)/.test(answer.text)) {
        if (!bare) { bare = true; refused++; this.#close(live, step, { ...counts, name: got.model || step.name }); this.#changed(live); continue; }
        // What it said before the call is kept. Without any words there is no answer.
        answer.text = answer.text.slice(0, answer.text.search(CALL_IN_WORDS)).trim();
        if (!answer.text) { const error = `${agent.name} asked for a tool again instead of writing its answer. Try it once more, or use a larger model.`; this.#close(live, step, { ...counts, state: 'failed', error }); throw new Error(error); }
      }
      const empty = !answer.calls.length && !answer.text.trim();
      // Some models write the answer at once, out of their head, although a tool was demanded.
      if (first && (cut ? short : !answer.calls.length)) { unused++; this.#close(live, step, { ...counts, name: got.model || step.name }); this.#changed(live); continue; }
      const limited = cut && longest !== undefined && got.tokensOut >= longest;
      const problem = ending && answer.calls.length ? turn === agent.maxTurns + refused - 1 ? `${agent.name} used all ${agent.maxTurns} turns without an answer. Give it clearer instructions, or more turns.` : 'The context is full, and the model still asked for tools instead of writing its answer. Choose a longer context, or give it less to do.' : limited ? (answer.calls.length || empty ? `The model used all ${longest} tokens of the longest answer before it was done. Allow a longer one${answer.thinking ? ', or switch off thinking' : ''}.` : '') : cut ? 'The answer was cut, because the memory of the model is full. Choose a longer context length in Settings, or give the agent less to read.' : empty ? 'The model gave no answer.' : '';
      this.#close(live, step, { ...counts, name: got.model || step.name, ...(problem ? { state: 'failed', error: problem } : {}) });
      this.#changed(live);
      if (problem) throw new Error(problem);
      // Small models often write the name of the function instead of calling it.
      if (inLoop && !answer.calls.length && /^\W*finish_loop\W*$/.test(answer.text)) return { text: '', finished: true, talk: messages };
      if (limited) live.run.cut = true;
      if (!answer.calls.length) return { text: answer.text.trim(), talk: messages };

      messages.push(said(answer.text, answer.thinking, answer.calls));
      live.filled = JSON.stringify(messages.map((m) => m.content)).length + JSON.stringify(tools).length;
      let next: Agent | undefined;
      let finished = false;
      const shown: Message[] = [];
      /** Null for a call that was not done. */
      const results = new Map<string, string | null>();
      for (const call of answer.calls) {
        const offer = offers.get(call.name);
        const over = next !== undefined || finished;
        const same = `${call.name} ${call.input}`;
        const { times, failed } = called.get(same) ?? { times: 0, failed: false };
        if (times >= 2 && live.start.remind) stuck = true;
        if (times >= STUBBORN) throw new Error(`${agent.name} called ${call.name} again and again with the same arguments. Give it clearer instructions, or another model.`);
        const result = over ? 'Not done, because the work went on elsewhere.' : (times > 1 || failed) && !offer?.to && !offer?.finish ? (failed ? 'This exact call failed before and would fail again. Change it, or do it in another way.' : 'You already called this with exactly these arguments, and the result above will not change. Use it to answer, or try something else.') : await this.#call(live, agent, call, offer, parent, depth, [...offers.keys()], shown);
        // Instructions such as "then say that it is saved" weigh more for a small model than the result of a tool. So the fact stands there too.
        if (result?.startsWith('Refused: ')) {
          const fact = `Important: the user refused ${call.name}. It did not run and nothing was changed, whatever these instructions say. Tell the user so, and never say that it was done.`;
          if (messages[0]?.role === 'system') { if (!String(messages[0].content).includes(fact)) messages[0] = { ...messages[0], content: `${messages[0].content}\n\n${fact}` }; } else messages.unshift({ role: 'system', content: fact });
        }
        called.set(same, { times: times + 1, failed: failed || Boolean(result?.startsWith('Error: ')) });
        if (!over && result === null) { if (offer!.to) next = offer!.to; else finished = true; }
        live.filled += result?.length ?? 0;
        results.set(call.id, over ? null : result);
        messages.push({ role: 'tool', tool_call_id: call.id, name: call.name, content: result ?? 'Done.' });
      }
      // The result of a tool can only be text, so its pictures and sounds follow it.
      if (shown.length) messages.push(...await this.#withWords(live, agent, model, [{ role: 'user', content: shown }], parent));
      if (finished) return { text: answer.text.trim(), finished: true, talk: messages };
      if (next) return { text: '', next, talk: handedOver(messages, new Set(answer.calls.filter((c) => offers.get(c.name)?.to || results.get(c.id) === null).map((c) => c.id))) };
    }
    throw new Error(`${agent.name} used all ${agent.maxTurns} turns without an answer. Give it clearer instructions, or more turns.`);
  }

  /**
   * With tools at hand, models forget that they can hear, and ask for the recording. Without tools the same model hears well.
   * So it first writes down what is said, and gets the words beside the sound.
   */
  async #withWords(live: Live, agent: Agent, model: string, messages: Message[], parent: Step): Promise<Message[]> {
    const { run, heard, control: { signal } } = live;
    const isSound = (part: Message) => part.type === 'input_audio';
    const changed: Message[] = [];
    for (const message of messages) {
      if (!Array.isArray(message.content) || !message.content.some(isSound)) { changed.push(message); continue; }
      const content: Message[] = [];
      const parts = message.content as Message[];
      for (const [i, part] of parts.entries()) {
        content.push(part);
        // A run that goes on from an earlier step has the words already.
        if (String(parts[i + 1]?.text ?? '').startsWith(SAID)) continue;
        const [ref] = isSound(part) ? refsIn([part]) : [];
        const sound = ref && run.media[Number(ref.slice('media:'.length))];
        if (!sound) continue;
        if (!heard.has(ref)) {
          const step = this.#open(live, { kind: 'tool', agent: agent.id, name: 'listen', from: 'own', parent: parent.id, input: { recording: ref } });
          const [, type, data] = /^data:([\w./+-]+)[^,]*,(.*)$/s.exec(sound) ?? [];
          const given = (part.input_audio as { format?: string } | undefined)?.format;
          try {
            const text = (await this.deps.hear(model, Buffer.from(data ?? sound, 'base64'), type ?? (given === 'mp3' ? 'audio/mpeg' : 'audio/wav'), signal)).trim();
            heard.set(ref, text);
            this.#close(live, step, { output: text });
          } catch (error) {
            this.#close(live, step, { state: 'failed', error: signal.aborted ? 'Stopped' : reason(error) });
            if (signal.aborted) throw error;
            heard.set(ref, '');
          }
        }
        if (heard.get(ref)) content.push({ type: 'text', text: `${SAID}"${heard.get(ref)}")` });
      }
      changed.push({ ...message, content });
    }
    return changed;
  }

  /** Does one call. What goes wrong is told to the model, which can then try something else. Null means the work goes on elsewhere. */
  async #call(live: Live, agent: Agent, call: ModelOutput['calls'][number], offer: Offer | undefined, parent: Step, depth: number, names: string[], shown: Message[]): Promise<string | null> {
    const { signal } = live.control;
    let input: Record<string, unknown> = {};
    let broken = '';
    try { const given = JSON.parse(call.input || '{}'); if (given && typeof given === 'object' && !Array.isArray(given)) input = given; else broken = 'The arguments must be a JSON object.'; } catch { broken = 'The arguments are not valid JSON.'; }
    if (offer?.use?.from === 'own' && offer.use.name === 'run_command' && typeof input.command === 'string') {
      for (const { name, files } of this.#skills(agent)) if (files.length) input.command = withPlaces(String(input.command), this.deps.skills!.folderOf(name), files);
    }
    const skill = offer?.skill ? String(input.name ?? this.#skills(agent)[0]?.name ?? '') : offer?.program ? this.#skillOf(agent, input) : '';
    const step = this.#open(live, { kind: offer?.to ? 'handoff' : 'tool', agent: agent.id, name: offer?.to?.name ?? offer?.job?.name ?? offer?.use?.name ?? (skill || call.name), from: offer?.use?.from ?? (offer?.job ? 'agent' : offer?.skill || offer?.program ? SKILL : undefined), parent: parent.id, input: broken ? call.input : input });
    try {
      if (!offer) throw new Error(`There is no tool ${call.name}. Available: ${names.join(', ') || 'none'}.`);
      if (broken) throw new Error(broken);
      const absent = offer.required.filter((name) => input[name] === undefined);
      if (absent.length) throw new Error(`These arguments are missing: ${absent.join(', ')}.`);
      if (offer.skill) {
        if (!this.#skills(agent).some((s) => s.name === skill)) throw new Error(`This agent has no skill ${skill}.`);
        const said = offer.skill === 'use' ? this.#skillText(skill, agent) : this.#short(live, this.deps.skills!.read(skill, String(input.path)));
        this.#close(live, step, { output: said });
        return said;
      }
      const key = offer.use ? toolKey(offer.use) : offer.program ? `${SKILL}/${offer.program}` : '';
      const asks = offer.program ? this.#asks(agent, skill) : offer.use?.ask;
      if (offer.use?.pinned !== undefined && live.run.by === 'app') {
        const output = this.#short(live, offer.use.pinned);
        this.#close(live, step, { output, pinned: true });
        return output;
      }
      if ((asks && !live.allowed.has(key)) || (live.stepwise && !offer.finish)) {
        if (live.start.alone) return this.#refuse(live, step, 'This tool needs somebody to agree, and nobody can be asked here.');
        const decision = await this.#wait(live, step);
        if (decision.always && key) live.allowed.add(key);
        if (!decision.agree) return this.#refuse(live, step, decision.reason?.trim() || 'The user did not agree to this.');
        if (decision.input && typeof decision.input === 'object' && !Array.isArray(decision.input)) { input = decision.input as Record<string, unknown>; step.input = input; }
        // The clock of the step is for the work, not for the waiting.
        Object.assign(step, { state: 'running', began: Date.now() });
        this.#tell({ type: 'step', run: live.run.id, step });
      }
      if (offer.to || offer.finish) { this.#close(live, step, { output: null }); return null; }
      const { text, media = [] }: ToolResult = offer.job ? await this.#agent(live, offer.job, [{ role: 'user', content: String(input.input) }], step.id, depth + 1) : offer.program ? { text: await this.deps.programs!.use(offer.program, input, this.#skills(agent).map((s) => s.name), { owner: live.run.id, folder: agent.folder || undefined, save: (name, data) => this.#keep(agent.folder, name, data) }, signal) } : await this.useTool(offer.use!, input, agent.folder, signal);
      signal.throwIfAborted();
      const parts = media.slice(0, 4).map(partOf);
      const senses = this.deps.senses(agent.model);
      const { sees, hears } = needs([{ content: parts }]);
      const blind = parts.length > 0 && senses !== null && ((sees && !senses.sees) || (hears && !senses.hears));
      const kept = stow(parts, live.run.media) as Message[];
      if (parts.length && !blind) shown.push({ type: 'text', text: `From the tool ${call.name}:` }, ...kept);
      // The other agent may be wrong about its own work. What was refused is known here.
      const refused = offer.job ? [...new Set(live.run.steps.filter((s) => s.state === 'refused' && this.#within(live, s, step.id)).map((s) => s.name))] : [];
      const note = refused.length ? `(The user refused ${refused.join(' and ')}. That did not run, so nothing of it was done. Tell the user so.)` : '';
      const output = this.#short(live, [text, note, parts.length ? (blind ? `(It gave a ${sees ? 'picture' : 'recording'}, which this model cannot ${sees ? 'see' : 'hear'}.)` : 'See the next message.') : ''].filter(Boolean).join('\n'));
      this.#close(live, step, { output, ...(parts.length ? { media: refsIn(kept) } : {}) });
      return output;
    } catch (error) {
      const why = signal.aborted ? 'Stopped' : reason(error);
      this.#close(live, step, { state: 'failed', error: this.#short(live, why) });
      if (signal.aborted) throw error;
      return failedTool(offer?.program ?? call.name, this.#short(live, why));
    }
  }

  /** The skill whose program is meant. A package counts for the first one with programs. */
  #skillOf(agent: Agent, input: Record<string, unknown>): string {
    const skills = this.#skills(agent).filter(hasPrograms);
    return skills.find((s) => s.name === skillIn(input.program))?.name ?? skills[0]?.name ?? '';
  }
  /** Programs ask, until the user has set that those of this skill may run by themselves. */
  #asks(agent: Agent, skill: string) { return !agent.tools.some((t) => t.from === SKILL && t.name === skill && t.free); }
  /** Beside the other files of the agent, and never over one of them. Without a folder it goes to the downloads. */
  #keep(folder: string, name: string, data: Buffer): string {
    if (!folder) return this.deps.keep!(name, data);
    const [, plain = name, type = ''] = /^(.+)(\.[^.]+)$/.exec(name) ?? [];
    for (let i = 1; ; i++) {
      const file = join(folder, i > 1 ? `${plain} (${i})${type}` : name);
      try { writeFileSync(file, data, { flag: 'wx' }); return file; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    }
  }

  /** Whether a step happened inside another one. */
  #within({ run }: Live, step: Step, outer: string): boolean {
    for (let at: Step | undefined = step; at?.parent; at = run.steps.find((s) => s.id === at!.parent)) if (at.parent === outer) return true;
    return false;
  }

  #refuse(live: Live, step: Step, why: string): string {
    this.#close(live, step, { state: 'refused', error: why });
    return `Refused: ${why} The tool did not run, so nothing was done or changed. Tell the user that it was not done, and do not try it again.`;
  }

  /** What the model chose beside the address when it opened one of the question, such as 'hours: 24'. Its own first choice counts, because it forgets it on the way. */
  #chosen(live: Live): string {
    const given = addressesIn(live.run.input);
    for (const { kind, input } of live.run.steps) {
      const values = kind === 'tool' && input && typeof input === 'object' ? Object.entries(input as Record<string, unknown>) : [];
      if (!values.some(([, v]) => given.includes(String(v)))) continue;
      const others = values.filter(([, v]) => !given.includes(String(v)) && v !== '' && v !== null);
      if (others.length) return others.map(([name, v]) => `${name}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ');
    }
    return '';
  }
  /** Addresses in the question that no tool was asked for yet. */
  #unopened(live: Live): string[] {
    const opened = live.run.steps.filter((s) => s.kind === 'tool').map((s) => JSON.stringify(s.input)).join(' ');
    return addressesIn(live.run.input).filter((a) => !opened.includes(a));
  }

  /** A long result would fill the memory of the model, so only its start is kept. */
  #short(live: Live, text: string): string {
    const context = this.deps.context();
    // What is not opened yet needs room too.
    const open = this.#unopened(live).length;
    const room = (context - (live.start.longest ?? context / 4) - ONE_MORE) * (live.each ?? 3) - (live.filled ?? 0);
    const most = Math.max(1000, Math.round(Math.min(Math.max(2000, context * 4 * 0.3), room / (open + 1))));
    return text.length <= most ? text : `${text.slice(0, most)}\n(Shortened. The whole text has ${text.length} characters.)`;
  }

  async #wait(live: Live, step: Step): Promise<Decision> {
    const { run, waiting, control: { signal } } = live;
    step.state = 'waiting';
    run.state = 'waiting';
    let stop = () => {};
    try {
      return await new Promise<Decision>((resolve, reject) => {
        stop = () => reject(new Error('Stopped'));
        signal.addEventListener('abort', stop, { once: true });
        waiting.set(step.id, resolve);
        this.#tell({ type: 'step', run: run.id, step });
        this.#changed(live);
        this.deps.book.saveRun(run);
        if (signal.aborted) stop();
      });
    } finally {
      signal.removeEventListener('abort', stop);
      waiting.delete(step.id);
      run.state = 'running';
      this.#changed(live);
    }
  }
}

/** Small models ask the user for a file, although it lies in the folder that their tools can open. */
function shelf({ folder }: Agent, offers: Map<string, Offer>): string {
  const looks = [...offers].filter(([, o]) => o.use?.from === 'own' && ['list_folder', 'search_files'].includes(o.use.name)).map(([name]) => name);
  return folder && looks.length ? `The files of the user are in one folder, and your tools open it. Look there yourself with ${looks.join(' or ')} before you ask for a file or say that you do not know.` : '';
}

/** A small model rarely hands work over when it only sees a list of tools. The Agents SDK recommends to say it in the instructions too. */
function crew(offers: Map<string, Offer>): string {
  const line = (name: string, other: Agent) => `- ${name}: ${other.description || other.name}`;
  const [hand, jobs] = [[...offers].filter(([, o]) => o.to), [...offers].filter(([, o]) => o.job)];
  return [
    hand.length ? `Other agents can take over the conversation. When a request belongs to one of them, call its function at once and do not answer yourself:\n${hand.map(([name, o]) => line(name, o.to!)).join('\n')}` : '',
    jobs.length ? `These agents do single jobs for you. They do not see this conversation, so write every fact and number they need into the input. Then use their result:\n${jobs.map(([name, o]) => line(name, o.job!)).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

/**
 * The conversation for the next agent, which brings its own instructions. The hand-over itself is left out:
 * small models read its result as "done", and then claim to have done the work.
 */
function handedOver(messages: Message[], out: Set<string>): Message[] {
  return messages.flatMap((m): Message[] => {
    if (m.role === 'system' || out.has(String(m.tool_call_id))) return [];
    if (!Array.isArray(m.tool_calls)) return [m];
    const left = (m.tool_calls as { id: string }[]).filter((c) => !out.has(c.id));
    if (left.length) return [{ ...m, tool_calls: left }];
    const { tool_calls: _, reasoning_content: __, ...said } = m;
    return String(said.content ?? '').trim() ? [said] : [];
  });
}

/** An answer that calls tools, as the model gets it back. Its thoughts belong to it until the work is done. */
function said(text: string, thinking: string, calls: ModelOutput['calls']): Message {
  return { role: 'assistant', content: text, ...(thinking ? { reasoning_content: thinking } : {}), tool_calls: calls.map(({ id, name, input }) => ({ id, type: 'function', function: { name, arguments: input } })) };
}
