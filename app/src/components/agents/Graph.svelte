<script lang="ts">
  import { Background, BackgroundVariant, type Edge, MarkerType, type Node, SvelteFlow } from '@xyflow/svelte';
  import '@xyflow/svelte/dist/style.css';
  import { LEAST, MOST, START, agentNode, graphOf, marksOf, nodeOf } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, Run } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Bar from './Bar.svelte';
  import Link from './Link.svelte';
  import More from './More.svelte';
  import NotePart from './NotePart.svelte';
  import Part from './Part.svelte';

  /** The canvas. With 'past' it shows an earlier run, with the agents as they were, and nothing can be changed. */
  let { studio, root, past = null, onrun }: { studio: Studio; root: Agent; past?: Run | null; onrun?: () => void } = $props();
  const text = strings.agents;
  const all = $derived(past?.design ?? studio.agents);
  const shown = $derived(past ? all.find((a) => a.id === root.id) ?? all[0] ?? root : root);
  const fixed = $derived(past !== null || studio.busy);
  const graph = $derived(graphOf(shown, all));
  const parts = $derived(past ? graph.nodes.filter((n) => n.kind !== 'more') : graph.nodes);
  const marks = $derived(marksOf((past ?? studio.run)?.steps ?? []));
  const nameOf = (id: string) => all.find((a) => agentNode(a.id) === id)?.name ?? '';

  let nodes = $state.raw<Node[]>([]);
  let edges = $state.raw<Edge[]>([]);
  $effect(() => {
    nodes = parts.map((n) => ({
      id: n.id, type: n.kind === 'note' ? 'note' : n.kind === 'more' ? 'more' : 'part', position: { x: n.x, y: n.y }, parentId: n.parent, deletable: false, selectable: false, focusable: false, draggable: !fixed && n.kind !== 'more',
      ...(n.note ? { width: n.note.width, height: n.note.height, zIndex: -1 } : {}),
      data: { node: n, agent: all.find((a) => a.id === n.agent), marks, studio, fixed, root: n.id === agentNode(shown.id), onpart: choose, onopen: open },
    }));
  });
  $effect(() => {
    edges = graph.edges.filter((e) => !past || !e.to.startsWith('more:')).map((e) => {
      const went = marks.has(e.to) && marks.has(e.from) && !e.off;
      const has = e.how === 'has';
      return {
        id: e.id, type: 'link', source: e.from, target: e.to, sourceHandle: has ? 'tools' : 'out', targetHandle: has ? null : 'in', deletable: false, selectable: false, focusable: false, animated: marks.get(e.to)?.state === 'running',
        markerEnd: has ? undefined : { type: MarkerType.ArrowClosed, width: 16, height: 16, color: went ? 'var(--gpu)' : 'var(--line-strong)' },
        class: `${went ? 'walked' : ''} ${has || e.off ? 'dashed' : ''}`, data: { edge: e, owner: all.find((a) => a.id === e.owner), target: nameOf(e.to), studio, fixed },
      };
    });
  });

  const agentOf = (id: string) => studio.agents.find((a) => agentNode(a.id) === id);
  function connect({ source, target }: { source: string; target: string }) {
    const [from, to] = [agentOf(source), agentOf(target)];
    if (from && to) studio.link(from, to.id, from.kind === 'model' ? 'handoff' : 'step');
  }
  /** A line that is dropped on nothing asks what should stand there. */
  function dropped(from: string | undefined, landed: boolean) {
    const agent = from && agentOf(from);
    if (agent && !landed) studio.adding = { agent: agent.id, agents: true };
  }
  function moved(node: Node | null) {
    if (!node) return;
    const { x, y } = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
    if (node.type === 'note') studio.changeNote(node.id.slice('note:'.length), { x, y });
    else studio.change(root.id, { place: { ...root.place, [node.id]: { x, y } } });
  }
  /** After a run a click also shows what this part did in it. */
  function choose(id: string) {
    if (id === START) { onrun?.(); return; }
    studio.node = id;
    if (studio.adding) studio.adding = null;
    const step = (past ?? studio.run)?.steps.findLast((s) => (s.kind === 'agent' || (s.kind === 'tool' && s.from !== 'agent')) && nodeOf(s) === id);
    if (step && (past || studio.logs)) studio.step = step.id;
  }
  function open(id: string) {
    if (id === START || fixed) return choose(id);
    studio.node = id;
    studio.opened = id;
  }
</script>

<div class="graph" role="region" aria-label={text.graph} data-content>
  <SvelteFlow bind:nodes bind:edges nodeTypes={{ part: Part, more: More, note: NotePart }} edgeTypes={{ link: Link }} minZoom={LEAST} maxZoom={MOST} zoomOnDoubleClick={false} disableKeyboardA11y proOptions={{ hideAttribution: true }}
    isValidConnection={({ source, target }) => source !== target && target.startsWith('agent:') && source.startsWith('agent:')}
    onconnect={connect} onconnectend={(_, state) => dropped(state.fromNode?.id, state.toNode !== null)} onnodedragstop={({ targetNode }) => moved(targetNode)}>
    <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} bgColor="var(--ground)" patternColor="var(--line)" />
    <Bar {studio} nodes={parts} {fixed} plain={past !== null} {onrun} />
  </SvelteFlow>
</div>

<style>
  .graph { position: relative; flex: 1; min-width: 0; min-height: 120px; user-select: none; }
  .graph :global(.svelte-flow) {
    --xy-edge-stroke: var(--line-strong); --xy-edge-stroke-width: 1.5; --xy-connectionline-stroke: var(--action); --xy-node-boxshadow-hover: none; --xy-node-boxshadow-selected: none;
    background: var(--ground);
  }
  .graph :global(.svelte-flow__edge-label) { background: none; padding: 0; }
  .graph :global(.dashed .svelte-flow__edge-path) { stroke-dasharray: 5 4; }
  .graph :global(.walked .svelte-flow__edge-path) { stroke: var(--gpu); stroke-width: 2; }
  .graph :global(.svelte-flow__handle) { width: 10px; height: 10px; min-width: 0; min-height: 0; background: var(--panel); border: 2px solid var(--line-strong); }
  .graph :global(.svelte-flow__handle:not(.connectable)) { opacity: 0; pointer-events: none; }
  .graph :global(.svelte-flow__handle.source.connectable:hover) { background: var(--action); border-color: var(--action); }
</style>
