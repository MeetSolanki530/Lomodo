import type { IconName } from '../../components/Icon.svelte';
import type { Agent, ModelOutput, Note, Step, ToolUse, Use } from '../backend/agents.ts';

/** Agents stand in a row, joined by lines. The tools of each hang below it, with a place to add more. */
export interface GraphNode {
  id: string; kind: 'start' | 'agent' | 'tool' | 'more' | 'note'; agent: string; x: number; y: number;
  /** Tools stand relative to their agent and move with it. */
  parent?: string;
  use?: ToolUse; note?: Note;
  /** Nothing follows, so another agent can be added right here: to this one, or to the one that runs it as a step. */
  next?: string;
  off?: boolean;
}
export interface GraphEdge {
  id: string; from: string; to: string; how: Use | 'start' | 'again' | 'has';
  /** The agent that has this link, and its place in the list there. */
  owner: string; at: number; off?: boolean;
}

export const START = 'start';
export const agentNode = (id: string) => `agent:${id}`;
export const toolNode = (agent: string, { from, name }: Pick<ToolUse, 'from' | 'name'>) => `tool:${agent}:${from}/${name}`;
export const noteNode = (id: string) => `note:${id}`;
/** How far the canvas can be made smaller and larger. */
export const LEAST = 0.25;
export const MOST = 1.6;
/**
 * The next zoom for one step of two fingers that move apart or together. Windows sends them as small turns of a wheel with Ctrl held.
 * The library makes them stronger on a Mac only, so here the graph hardly moved. One notch of a real wheel with Ctrl must not jump.
 */
export const pinched = (zoom: number, turn: number) => Math.min(MOST, Math.max(LEAST, zoom * 2 ** Math.min(0.25, Math.max(-0.25, -turn * 0.015))));
/** Of a node with its name below. */
export const AGENT = 180;
export const TOOL = 112;
/** The square of an agent, and where its tools begin. */
export const SQUARE = 84;
const [TOOLS, BOTTOM, BARE] = [168, 262, 136];
const [ACROSS, DOWN] = [150, 40];

/** An agent with everything it can reach. Steps stand in a row, the others one below the other. What the reader has moved stays there. */
export function graphOf(root: Agent, all: Agent[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  /** Puts an agent and what follows it, and gives the lowest and the rightmost place it took. */
  const visit = (agent: Agent, x: number, top: number, off: boolean, next: string | undefined): { bottom: number; right: number } => {
    seen.add(agent.id);
    const has = agent.kind === 'model';
    const row = has ? (agent.tools.length + 1) * TOOL : 0;
    const width = Math.max(AGENT, row);
    const me = agentNode(agent.id);
    nodes.push({ id: me, kind: 'agent', agent: agent.id, x: x + (width - AGENT) / 2, y: top, next, off });
    if (has) {
      const left = (AGENT - row) / 2;
      agent.tools.forEach((use, i) => {
        const id = toolNode(agent.id, use);
        nodes.push({ id, kind: 'tool', agent: agent.id, parent: me, use, x: left + i * TOOL, y: TOOLS, off: use.off });
        edges.push({ id: `has:${id}`, from: me, to: id, how: 'has', owner: agent.id, at: i, off: use.off });
      });
      nodes.push({ id: `more:${agent.id}`, kind: 'more', agent: agent.id, parent: me, x: left + agent.tools.length * TOOL, y: TOOLS });
      edges.push({ id: `has:more:${agent.id}`, from: me, to: `more:${agent.id}`, how: 'has', owner: agent.id, at: -1 });
    }
    let bottom = top + (has ? BOTTOM : BARE);
    let right = x + width;
    let before = me;
    let line = top;
    agent.agents.forEach((link, at) => {
      const other = all.find((a) => a.id === link.id);
      if (!other) return;
      const isStep = link.how === 'step';
      edges.push({ id: `${agent.id}:${at}:${link.id}`, from: isStep ? before : me, to: agentNode(link.id), how: link.how, owner: agent.id, at, off: link.off });
      if (isStep) before = agentNode(link.id);
      if (seen.has(link.id)) return;
      const took = visit(other, isStep ? right + ACROSS : x + width + ACROSS, isStep ? top : line, link.off ?? false, isStep ? (at === agent.agents.length - 1 ? agent.id : undefined) : other.agents.length ? undefined : other.id);
      bottom = Math.max(bottom, took.bottom);
      right = Math.max(right, took.right);
      line = took.bottom + DOWN;
    });
    if (agent.kind === 'loop' && agent.agents.length > 1) edges.push({ id: `${agent.id}:again`, from: before, to: edges.find((e) => e.owner === agent.id && e.at === 0 && e.how === 'step')?.to ?? me, how: 'again', owner: agent.id, at: -1 });
    return { bottom, right };
  };
  visit(root, 0, 0, false, root.agents.length ? undefined : root.id);
  const start: GraphNode = { id: START, kind: 'start', agent: root.id, x: Math.min(...nodes.filter((n) => n.id.startsWith('agent:')).map((n) => n.x), (nodes.find((n) => n.kind === 'tool' || n.kind === 'more')?.x ?? 0) + nodes[0]!.x) - AGENT - 90, y: 0 };
  edges.unshift({ id: START, from: START, to: agentNode(root.id), how: 'start', owner: root.id, at: -1 });
  const notes = (root.notes ?? []).map((note): GraphNode => ({ id: noteNode(note.id), kind: 'note', agent: root.id, note, x: note.x, y: note.y }));
  return { nodes: [...notes, start, ...nodes].map((n) => ({ ...n, ...root.place[n.id] })), edges };
}

const looks: Record<string, IconName> = {
  list_folder: 'folder', read_file: 'file', open_media: 'image', search_files: 'find', write_file: 'write', calculate: 'sum', current_time: 'clock', read_web_page: 'globe', web_search: 'search', youtube_video: 'play', weather: 'sun', run_command: 'console', listen: 'microphone',
};
/** The picture of a tool. */
export const iconOf = ({ from, name }: { from?: string; name: string }): IconName => (from === 'skill' ? 'skills' : from === 'agent' ? 'bot' : from === 'http' ? 'api' : from === 'code' ? 'console' : from === 'own' ? looks[name] ?? 'tool' : 'plug');
export const iconOfAgent = ({ kind }: Pick<Agent, 'kind'>): IconName => (kind === 'loop' ? 'loop' : kind === 'sequence' ? 'list' : 'bot');
export const iconOfStep = (step: Step): IconName => (step.kind === 'tool' ? iconOf(step) : step.kind === 'model' ? 'models' : step.kind === 'handoff' ? 'right' : 'bot');

/** Where in the graph a step happened. */
export function nodeOf(step: Step): string {
  if (step.kind === 'tool' && step.from && step.from !== 'agent' && step.name !== 'listen') return toolNode(step.agent, { from: step.from, name: step.name });
  return agentNode(step.agent);
}
export interface Mark { state: 'running' | 'waiting' | 'done' | 'failed' | 'refused'; count: number }
const weight = { waiting: 4, running: 3, failed: 2, refused: 1, done: 0 };
/** What a run did so far, for each part of the graph. */
export function marksOf(steps: Step[]): Map<string, Mark> {
  const marks = new Map<string, Mark>();
  for (const step of steps) {
    if (step.kind === 'model' || step.kind === 'handoff' || step.from === 'agent' || step.name === 'listen') continue;
    const id = nodeOf(step);
    const known = marks.get(id);
    // The last visit counts, unless an earlier one still goes on.
    const state = known && weight[known.state] >= 3 && weight[step.state] < 3 ? known.state : step.state;
    marks.set(id, { state, count: (known?.count ?? 0) + 1 });
  }
  if (steps.length) marks.set(START, { state: 'done', count: 1 });
  return marks;
}

export const span = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const oneLine = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value) ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
/** A step in one line: what it got, and what came of it. For a model that calls something, the names of what it calls. */
export function saidIn(step: Step): { got: string; gave: { text: string; calls: boolean } | null } {
  const gave = (text: unknown, calls = false) => { const line = oneLine(text ?? ''); return line ? { text: line, calls } : null; };
  if (step.kind === 'model') {
    const { text = '', calls = [] } = (step.output ?? {}) as Partial<ModelOutput>;
    return { got: '', gave: calls.length ? gave(calls.map((c) => c.name).join(', '), true) : gave(text) };
  }
  if (step.kind === 'agent') return { got: '', gave: gave(step.input) };
  if (step.kind === 'handoff') return { got: '', gave: null };
  const input = typeof step.input === 'string' ? step.input : Object.values((step.input ?? {}) as Record<string, unknown>).map(oneLine).join(', ');
  return { got: oneLine(input).slice(0, 60), gave: gave(step.output) };
}

export interface Line { step: Step; depth: number; ms: number }
/** The steps as a tree. */
export function linesOf(steps: Step[], now: number): Line[] {
  const depths = new Map<string, number>();
  return steps.map((step) => {
    const depth = step.parent ? (depths.get(step.parent) ?? 0) + 1 : 0;
    depths.set(step.id, depth);
    const ms = Math.max(0, (step.ended ?? now) - step.began);
    return { step, depth, ms };
  });
}
