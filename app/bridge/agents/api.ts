import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Agent, Decision, Run, RunEvent, RunSummary, Step } from '../../src/lib/backend/agents.ts';
import { ApiError } from '../api/errors.ts';
import type { Say } from '../api/voiced.ts';
import { json, readJson } from '../api/http.ts';
import { newAgent } from './check.ts';
import { answerAs, inputOf } from './compat.ts';
import type { AgentDesk } from './desk.ts';

type Item = Record<string, unknown>;
interface History { history(id: string): Item[] | null; addResponse(input: Item[], response: { id: string; output: Item[]; previous_response_id?: string | null }): void }
const seconds = (ms: number | null) => (ms === null ? null : Math.floor(ms / 1000));
const STATES = { running: 'running', waiting: 'requires_approval', done: 'completed', failed: 'failed', stopped: 'cancelled', refused: 'refused' } as const;

/** Who sits at this PC. Tools can run commands here, so only they may change agents and say yes. */
export const isHere = (request: IncomingMessage) => /^(::1|(::ffff:)?127\.\d+\.\d+\.\d+)$/.test(request.socket.remoteAddress ?? '');

/** The agents for other apps: /v1/agents, /v1/runs, and "agent/<name>" as a model. */
export class AgentApi {
  constructor(readonly desk: AgentDesk, readonly log: History, readonly say: Say | null = null) {}

  /** For the list of models. */
  models(): Item[] {
    return this.desk.book.agents().map((a) => ({ id: `agent/${a.name}`, object: 'model', created: seconds(a.updated), owned_by: 'agent', type: 'model', display_name: a.name, created_at: new Date(a.updated).toISOString() }));
  }

  /** Answers a chat completion or a response with an agent. False when it asks for a usual model. */
  async asModel(request: IncomingMessage, response: ServerResponse, path: string): Promise<boolean> {
    const body = await readJson(request).catch(() => null);
    const [, name] = /^agent\/(.+)$/.exec(String(body?.model ?? '')) ?? [];
    if (!body || !name) return false;
    const form = ({ '/v1/chat/completions': 'chat', '/v1/responses': 'responses', '/v1/messages': 'messages' } as const)[path];
    if (!form) throw new ApiError(400, 'agent_not_supported', 'Agents answer at /v1/chat/completions, /v1/responses, /v1/messages and /v1/agents.', 'model');
    if (body.skills || (body.container as Item | undefined)?.skills) throw new ApiError(400, 'skill_not_supported', 'An agent has skills of its own. Give them to it on the Agents page of Lomodo.', form === 'messages' ? 'container.skills' : 'skills');
    await answerAs(form, this.#agent(name), body, this.desk.runner, this.log, this.say, response);
    return true;
  }

  #agent(name: string): Agent {
    const found = this.desk.find(decodeURIComponent(name));
    if (!found) throw new ApiError(404, 'agent_not_found', `There is no agent '${name}'.`, 'model');
    return found;
  }

  async handle(request: IncomingMessage, response: ServerResponse, path: string) {
    const { method = 'GET' } = request;
    const [, , what, name, part] = path.split('/');
    const needsPc = () => { if (!isHere(request)) throw new ApiError(403, 'only_on_this_pc', 'This is only possible from the PC that Lomodo runs on.'); };
    const refuse = () => { throw new ApiError(405, 'method_not_allowed', `${method} is not possible here.`); };
    const tried = <T>(work: () => T): T => { try { return work(); } catch (error) { throw error instanceof ApiError ? error : new ApiError(400, 'invalid_request', (error as Error).message); } };
    if (what === 'agents') {
      if (!name) {
        if (method === 'GET') return json(response, 200, { object: 'list', data: this.desk.book.agents().map((a) => this.#shown(a)) });
        if (method !== 'POST') return refuse();
        needsPc();
        const body = await readJson(request);
        const agent = tried(() => { const made = this.#read(newAgent(), body); this.desk.save(made); return made; });
        return json(response, 201, this.#shown(this.desk.find(agent.id)!));
      }
      const agent = this.#agent(name);
      if (part === 'runs') {
        if (method === 'GET') return json(response, 200, { object: 'list', data: this.desk.runner.runs(agent.id).map(shownRun) });
        if (method === 'POST') return await this.#start(agent, request, response);
        return refuse();
      }
      if (part) throw new ApiError(404, 'not_found', `There is nothing at ${path}.`);
      if (method === 'GET') return json(response, 200, this.#shown(agent));
      needsPc();
      if (method === 'DELETE') { tried(() => this.desk.remove(agent.id)); return json(response, 200, { id: agent.id, object: 'agent', deleted: true }); }
      if (method !== 'POST') return refuse();
      const body = await readJson(request);
      tried(() => this.desk.save(this.#read(agent, body)));
      return json(response, 200, this.#shown(this.desk.find(agent.id)!));
    }
    if (!name) return method === 'GET' ? json(response, 200, { object: 'list', data: this.desk.runner.runs().map(shownRun) }) : refuse();
    const run = this.desk.runner.run(name);
    if (!run) throw new ApiError(404, 'run_not_found', `There is no run '${name}'.`);
    if (!part && method === 'GET') return json(response, 200, wholeRun(run));
    if (!part && method === 'DELETE') { tried(() => this.desk.runner.remove(run.id)); return json(response, 200, { id: run.id, object: 'run', deleted: true }); }
    if (part === 'cancel' && method === 'POST') {
      this.desk.runner.stop(run.id);
      return json(response, 200, wholeRun(await this.desk.runner.done(run.id)));
    }
    if (part === 'approve' && method === 'POST') {
      needsPc();
      const body = await readJson(request);
      const step = body.step_id ?? run.steps.find((s) => s.state === 'waiting')?.id;
      if (typeof body.approve !== 'boolean') throw new ApiError(400, 'invalid_request', "'approve' must be true or false.", 'approve');
      const decision: Decision = { agree: body.approve, input: body.input, reason: typeof body.reason === 'string' ? body.reason : undefined, always: body.always === true };
      tried(() => this.desk.runner.decide(run.id, String(step), decision));
      return json(response, 200, wholeRun(this.desk.runner.run(run.id)!));
    }
    throw new ApiError(404, 'not_found', `There is nothing at ${path}.`);
  }

  async #start(agent: Agent, request: IncomingMessage, response: ServerResponse) {
    const body = await readJson(request);
    const asked = typeof body.input === 'string' ? { input: body.input, content: undefined } : inputOf(body.input);
    if (body.values !== undefined && (typeof body.values !== 'object' || body.values === null || Array.isArray(body.values))) throw new ApiError(400, 'invalid_request', "'values' must be an object.", 'values');
    const values = Object.fromEntries(Object.entries((body.values ?? {}) as Item).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
    const { runner } = this.desk;
    const send = (type: string, data: Item) => { if (!response.destroyed) response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`); };
    let id = '';
    const events: RunEvent[] = [];
    const off = body.stream === true ? runner.on((event) => {
      if (!id) return void events.push(event);
      if ((event.type === 'run' ? event.run.id : event.run) === id) tell(event);
    }) : () => {};
    const tell = (event: RunEvent) => {
      if (event.type === 'piece') return send('step.delta', { step_id: event.step, ...(event.thinking ? { thinking: event.thinking } : {}), ...(event.text ? { text: event.text } : {}) });
      if (event.type === 'run') return;
      const { step } = event;
      send(step.state === 'waiting' ? 'run.requires_approval' : step.state === 'running' ? 'step.started' : 'step.completed', { step: shownStep(step, runner.run(id)!) });
    };
    let run: Run;
    try { run = runner.start({ agentId: agent.id, input: asked.input, values, ...(typeof body.thread_id === 'string' ? { thread: body.thread_id } : {}) }, { by: 'api', content: asked.content }); } catch (error) { off(); throw new ApiError(400, 'invalid_request', (error as Error).message); }
    id = run.id;
    if (body.background === true) { off(); return json(response, 202, wholeRun(run)); }
    // Nobody waits for the answer any more.
    response.once('close', () => { if (!response.writableEnded) runner.stop(id); });
    if (body.stream !== true) return json(response, 200, wholeRun(await runner.done(id)));
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    send('run.created', { run: shownRun(run) });
    events.forEach((e) => { if ((e.type === 'run' ? e.run.id : e.run) === id) tell(e); });
    const ended = await runner.done(id);
    off();
    send(`run.${STATES[ended.state]}`, { run: wholeRun(ended) });
    response.end();
  }

  #shown(agent: Agent): Item {
    const all = this.desk.book.agents();
    const servers = this.desk.book.servers();
    return {
      id: agent.id, object: 'agent', name: agent.name, description: agent.description, kind: agent.kind, model: agent.model ? this.desk.runner.deps.modelName(agent.model) : null, instructions: agent.instructions,
      tools: agent.tools.map(({ from, name, ask, off }) => ({ from: from.startsWith('mcp:') ? `mcp:${servers.find((s) => `mcp:${s.id}` === from)?.name ?? ''}` : from, name, ask, ...(off ? { off } : {}) })),
      agents: agent.agents.map(({ id, how, off }) => ({ name: all.find((a) => a.id === id)?.name ?? null, how, ...(off ? { off } : {}) })), folder: agent.folder || null, thinking: agent.effort || null, temperature: agent.temperature, output_schema: agent.schema, save_as: agent.saveAs || null, must_use: agent.mustUse, max_turns: agent.maxTurns, rounds: agent.rounds, updated_at: seconds(agent.updated),
    };
  }

  /** Fields that are left out stay as they are. */
  #read(agent: Agent, body: Item): Agent {
    const next = { ...agent };
    const known = 'name description kind model instructions tools agents folder thinking temperature output_schema save_as must_use max_turns rounds'.split(' ');
    const strange = Object.keys(body).find((k) => !known.includes(k));
    if (strange) throw new ApiError(400, 'invalid_request', `'${strange}' is not a field of an agent. These are: ${known.join(', ')}.`, strange);
    const text = (field: string) => { const v = body[field]; if (v !== null && typeof v !== 'string') throw new ApiError(400, 'invalid_request', `'${field}' must be a text.`, field); return v ?? ''; };
    const list = (field: string) => { const v = body[field]; if (!Array.isArray(v) || v.some((i) => !i || typeof i !== 'object')) throw new ApiError(400, 'invalid_request', `'${field}' must be a list of objects.`, field); return v as Item[]; };
    if ('name' in body) next.name = text('name');
    if ('description' in body) next.description = text('description');
    if ('kind' in body) next.kind = text('kind') as Agent['kind'];
    if ('instructions' in body) next.instructions = text('instructions');
    if ('folder' in body) next.folder = text('folder');
    if ('thinking' in body) next.effort = text('thinking');
    if ('save_as' in body) next.saveAs = text('save_as');
    if ('temperature' in body) next.temperature = body.temperature === null ? null : Number(body.temperature);
    if ('must_use' in body) next.mustUse = body.must_use === true;
    if ('max_turns' in body) next.maxTurns = Number(body.max_turns);
    if ('rounds' in body) next.rounds = Number(body.rounds);
    if ('output_schema' in body) next.schema = body.output_schema as Agent['schema'];
    if ('model' in body) {
      const name = text('model');
      const id = name ? this.desk.modelId(name) : '';
      if (id === null) throw new ApiError(404, 'model_not_found', `There is no model '${name}' on this PC.`, 'model');
      next.model = id;
    }
    if ('tools' in body) next.tools = list('tools').map(({ from = 'own', name, ask, off }) => {
      const server = /^mcp:(.+)$/.exec(String(from))?.[1];
      const id = server && this.desk.book.servers().find((s) => s.name === server || s.id === server)?.id;
      if (server && !id) throw new ApiError(400, 'invalid_request', `There is no MCP server '${server}'. Add it in Lomodo first.`, 'tools');
      const use = { from: id ? `mcp:${id}` : String(from), name: String(name) };
      const risky = this.desk.isRisky(use);
      if (risky === null) throw new ApiError(400, 'invalid_request', `There is no tool '${use.name}'.`, 'tools');
      const pinned = agent.tools.find((t) => t.from === use.from && t.name === use.name)?.pinned;
      return { ...use, ask: typeof ask === 'boolean' ? ask : risky, ...(off === true ? { off } : {}), ...(pinned === undefined ? {} : { pinned }) };
    });
    if ('agents' in body) next.agents = list('agents').map(({ name, how, off }) => {
      const other = this.desk.find(String(name));
      if (!other) throw new ApiError(400, 'invalid_request', `There is no agent '${name}'.`, 'agents');
      if (!['handoff', 'tool', 'step'].includes(String(how))) throw new ApiError(400, 'invalid_request', "'how' must be handoff, tool or step.", 'agents');
      return { id: other.id, how: how as Agent['agents'][number]['how'], ...(off === true ? { off } : {}) };
    });
    return next;
  }
}

function shownRun(run: RunSummary): Item {
  return {
    id: run.id, object: 'run', agent: run.agentName, thread_id: run.thread, status: STATES[run.state], input: run.input, output: run.output || null, error: run.error ? { message: run.error } : null,
    created_at: seconds(run.began), ended_at: seconds(run.ended), usage: { input_tokens: run.tokensIn, output_tokens: run.tokensOut, total_tokens: run.tokensIn + run.tokensOut },
  };
}
const wholeRun = (run: Run): Item => ({ ...shownRun(run), values: run.values, steps: run.steps.map((s) => shownStep(s, run)) });
function shownStep(step: Step, run: Run): Item {
  return {
    id: step.id, object: 'run.step', type: step.kind, parent_id: step.parent, agent: run.design.find((a) => a.id === step.agent)?.name ?? null, name: step.name, status: STATES[step.state],
    started_at: new Date(step.began).toISOString(), ended_at: step.ended === null ? null : new Date(step.ended).toISOString(), input: step.input, output: step.output, error: step.error ? { message: step.error } : null,
    ...(step.kind === 'model' ? { usage: { input_tokens: step.tokensIn ?? 0, output_tokens: step.tokensOut ?? 0 } } : {}),
  };
}
