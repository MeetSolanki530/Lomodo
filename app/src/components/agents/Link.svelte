<script lang="ts">
  import { BaseEdge, EdgeLabel, type Position, getSmoothStepPath, getStraightPath } from '@xyflow/svelte';
  import type { GraphEdge } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, Use } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  /** The line between two agents, or from an agent to its tool. Between agents stands what the link means, where it can be changed. */
  interface Props { id: string; sourceX: number; sourceY: number; targetX: number; targetY: number; sourcePosition: Position; targetPosition: Position; markerEnd?: string; data?: { edge: GraphEdge; owner?: Agent; target: string; studio: Studio; fixed: boolean } }
  let { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, markerEnd, data }: Props = $props();
  const text = strings.agents;
  const edge = $derived(data!.edge);
  const line = $derived.by((): [string, number, number] => {
    if (edge.how === 'again') {
      // Back over the top of the agents.
      const over = Math.min(sourceY, targetY) - 96;
      return [`M ${sourceX} ${sourceY} h 24 Q ${sourceX + 40} ${sourceY} ${sourceX + 40} ${sourceY - 16} V ${over + 16} Q ${sourceX + 40} ${over} ${sourceX + 24} ${over} H ${targetX - 24} Q ${targetX - 40} ${over} ${targetX - 40} ${over + 16} V ${targetY - 16} Q ${targetX - 40} ${targetY} ${targetX - 24} ${targetY} H ${targetX}`, (sourceX + targetX) / 2, over];
    }
    if (Math.abs(sourceY - targetY) < 1) { const [path, x, y] = getStraightPath({ sourceX, sourceY, targetX, targetY }); return [path, x, y]; }
    // Lines to tools share their first bend, like the branches of a tree.
    if (edge.how === 'has') return [`M ${sourceX} ${sourceY} V ${sourceY + 18} H ${targetX} V ${targetY}`, sourceX, sourceY];
    const [path] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: 12, centerX: targetX - 130 });
    return [path, targetX - 66, targetY];
  });
  const set = (how: string) => {
    const { owner, studio } = data!;
    if (how === 'remove') studio.unlink(owner!, edge.at);
    else studio.change(owner!.id, { agents: owner!.agents.map((a, i) => (i === edge.at ? { ...a, how: how as Use } : a)) });
  };
</script>

<BaseEdge {id} path={line[0]} {markerEnd} />
{#if edge.how !== 'start' && edge.how !== 'has'}
  <EdgeLabel x={line[1]} y={line[2]} transparent selectEdgeOnClick={false}>
    {#if edge.how === 'again'}<span class="again">{text.againRounds(data!.owner?.rounds ?? 1)}</span>
    {:else if data!.fixed}{#if edge.how !== 'step'}<span class="again">{text.how[edge.how]}</span>{/if}
    {:else if edge.how === 'step'}<button class="icon nodrag nopan" aria-label={text.insertBefore(data!.target)} title={text.insertBefore(data!.target)} onclick={() => (data!.studio.adding = { agent: edge.owner, at: edge.at, agents: true })}><Icon name="plus" /></button>
    {:else}
      <select class="nodrag nopan" aria-label={text.linkTo(data!.target)} title={text.useHelp[edge.how]} value={edge.how} onchange={(e) => set(e.currentTarget.value)}>
        <option value="handoff">{text.how.handoff}</option><option value="tool">{text.how.tool}</option><option value="remove">{text.unlink}</option>
      </select>
    {/if}
  </EdgeLabel>
{/if}

<style>
  select { height: 28px; padding: 0 24px 0 10px; background-color: var(--panel); background-position: right 5px center; border-color: var(--line-strong); font-size: 13px; }
  button { width: 28px; min-height: 28px; background: var(--panel); }
  button :global(svg) { width: 16px; height: 16px; }
  .again { padding: 2px 8px; background: var(--ground); color: var(--muted); font-size: 13px; }
</style>
