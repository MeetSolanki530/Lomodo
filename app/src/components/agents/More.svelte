<script lang="ts">
  import { Handle, Position } from '@xyflow/svelte';
  import { type GraphNode, TOOL } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  /** The place below an agent where its next tool goes. */
  let { data }: { data: { node: GraphNode; agent?: Agent; studio: Studio } } = $props();
  const label = $derived(strings.agents.adding.tool(data.agent?.name ?? ''));
</script>

<Handle type="target" position={Position.Top} isConnectable={false} style="top: 0" />
<div style:width="{TOOL}px"><button class="nodrag" aria-label={label} title={label} onclick={() => { data.studio.node = `agent:${data.node.agent}`; data.studio.adding = { agent: data.node.agent }; }}><Icon name="plus" /></button></div>

<style>
  div { display: grid; justify-items: center; }
  button { display: grid; place-items: center; width: 56px; height: 56px; padding: 0; background: var(--ground); color: var(--text); border: 1px dashed var(--line-strong); border-radius: 6px; }
</style>
