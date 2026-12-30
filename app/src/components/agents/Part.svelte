<script lang="ts">
  import { Handle, Position } from '@xyflow/svelte';
  import { type GraphNode, type Mark, AGENT, SQUARE, TOOL, iconOf, iconOfAgent } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon, { type IconName, toneOf } from '../Icon.svelte';

  /** The question, an agent or a tool: a square with its picture, its name below, and what one can do with it above. */
  let { data }: { data: { node: GraphNode; agent?: Agent; marks: Map<string, Mark>; studio: Studio; fixed: boolean; root: boolean; onpart: (id: string) => void; onopen: (id: string) => void } } = $props();
  const text = strings.agents;
  const studio = $derived(data.studio);
  const node = $derived(data.node);
  const use = $derived(node.use);
  const mark = $derived(data.marks.get(node.id));
  const name = $derived(node.kind === 'start' ? text.start : use?.name ?? data.agent?.name ?? '');
  const model = $derived(studio.app.models.find((m) => m.id === data.agent?.model)?.name ?? (data.agent?.model ? text.gone : text.loaded));
  const below = $derived(
    mark && mark.state !== 'done' && node.kind !== 'start' ? text.states[mark.state] : node.off ? text.isOff : use ? (use.from === 'skill' ? (data.agent?.tools.filter((t) => t.from === 'skill' && !t.off).length === 1 ? text.skillAlways : '') : use.pinned !== undefined ? text.pinned : use.ask ? text.asks : '')
    : node.kind === 'start' ? text.startFrom : data.agent?.kind === 'model' ? model : text.kinds[data.agent?.kind ?? 'model']);
  const icon = $derived<IconName>(use ? iconOf(use) : node.kind === 'start' ? 'chat' : iconOfAgent(data.agent!));
  const removable = $derived(!data.fixed && node.kind !== 'start' && !data.root);
  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.ctrlKey) return;
    event.preventDefault();
    data.onopen(node.id);
  }
</script>

<div class={['part', node.kind, mark?.state, { selected: studio.node === node.id, off: node.off }]} style:width="{use ? TOOL : AGENT}px" data-part={name}>
  {#if !data.fixed && node.kind !== 'start'}
    <div class="tools nodrag">
      <button class="plain icon" aria-label={text.openPart(name)} title={`${text.openPart(name)} (Enter)`} onclick={() => data.onopen(node.id)}><Icon name="edit" /></button>
      {#if removable}
        <button class="plain icon" aria-label={node.off ? text.turnOn(name) : text.turnOff(name)} title={`${node.off ? text.turnOn(name) : text.turnOff(name)} (D)`} onclick={() => studio.flip(node.id)}><Icon name="power" /></button>
        <button class="plain icon" aria-label={text.takeOff(name)} title={`${text.takeOff(name)} (Del)`} onclick={() => { studio.node = node.id; studio.removeChosen(); }}><Icon name="remove" /></button>
      {/if}
    </div>
  {/if}
  <button class="square" aria-label={name} title={use ? studio.infoOf(use)?.description : data.agent?.description} style:--size="{use ? 56 : SQUARE}px" style:--tone={toneOf(icon)} onclick={() => data.onpart(node.id)} ondblclick={() => data.onopen(node.id)} onkeydown={key}>
    <Icon name={icon} vivid />
    {#if mark && node.kind !== 'start'}<span class="count">{mark.state === 'waiting' ? '?' : mark.state === 'failed' || mark.state === 'refused' ? '!' : mark.count}</span>{/if}
  </button>
  <span class="name">{name}</span>
  {#if below}<span class="note">{below}</span>{/if}
</div>
{#if node.kind === 'tool'}<Handle type="target" position={Position.Top} isConnectable={false} style="top: 0" />
{:else}
  {#if node.kind === 'agent'}
    <Handle type="target" id="in" position={Position.Left} style="top: {SQUARE / 2}px; left: {(AGENT - SQUARE) / 2}px" isConnectable={!data.fixed} />
    {#if data.agent?.kind === 'model'}<Handle type="source" id="tools" position={Position.Bottom} isConnectable={false} style="top: 132px; bottom: auto" /><span class="has">{text.hasTools}</span>{/if}
  {/if}
  <Handle type="source" id="out" position={Position.Right} style="top: {SQUARE / 2}px; right: {(AGENT - SQUARE) / 2 + (node.kind === 'start' ? 5 : 0)}px" isConnectable={!data.fixed && node.kind === 'agent'} title={node.kind === 'agent' ? text.pull : undefined} />
{/if}
{#if node.next && !data.fixed}
  <span class="stub"></span>
  <button class="next icon nodrag" aria-label={text.addAfter(name)} title={text.addAfter(name)} onclick={() => (studio.adding = { agent: node.next!, agents: true })}><Icon name="plus" /></button>
{/if}

<style>
  .part { position: relative; display: grid; justify-items: center; text-align: center; color: var(--text); }
  .square { position: relative; display: grid; place-items: center; width: var(--size); height: var(--size); padding: 0; background: color-mix(in srgb, var(--tone) 14%, var(--panel)); border: 1px solid color-mix(in srgb, var(--tone) 60%, var(--panel)); border-radius: 6px; cursor: pointer; }
  .square > :global(svg) { width: 32px; height: 32px; }
  .tool .square > :global(svg) { width: 22px; height: 22px; }
  .selected .square { outline: 2px solid var(--text); outline-offset: 2px; }
  .name { max-width: 100%; margin-top: 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; font-weight: 650; line-height: 20px; }
  .tool .name { max-width: calc(100% - 4px); font-size: 13px; font-weight: 500; }
  .note { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; color: var(--muted); }
  .count { position: absolute; top: -10px; right: -10px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 4px; background: var(--gpu); color: var(--on-action); font-size: 12px; font-weight: 700; line-height: 20px; }
  .done .square { border: 2px solid var(--gpu); }
  .running .square { border: 2px solid var(--gpu); background: color-mix(in srgb, var(--gpu) 16%, var(--panel)); }
  .waiting .square { border: 2px solid var(--spill); }
  .waiting .count { background: var(--spill); color: #1a1c1a; }
  :is(.failed, .refused) .square { border: 2px solid var(--danger); }
  :is(.failed, .refused) .count { background: var(--danger); color: var(--surface); }
  .off .square { border-style: dashed; }
  .off :is(.square > :global(svg), .name) { opacity: 0.55; }
  .tools { position: absolute; z-index: 1; bottom: 100%; display: none; padding: 0 0 6px; }
  .part:is(:hover, :focus-within) .tools { display: flex; }
  .tools button { width: 28px; min-height: 28px; background: var(--panel); }
  .tools button :global(svg) { width: 18px; height: 18px; }
  .has { position: absolute; top: 140px; left: calc(50% + 8px); font-size: 12px; color: var(--muted); }
  .stub { position: absolute; top: 41px; left: 137px; width: 41px; height: 2px; pointer-events: none; background: var(--line-strong); }
  .next { position: absolute; top: 28px; left: 178px; width: 28px !important; min-height: 28px; background: var(--panel); }
  .next :global(svg) { width: 16px; height: 16px; }
</style>
