<script lang="ts">
  import { START, agentNode, graphOf, iconOf, iconOfAgent, nodeOf } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import AgentPart from './AgentPart.svelte';
  import ToolPart from './ToolPart.svelte';

  /** One part of the graph, large: what it gets on the left, its settings in the middle, what came out on the right. */
  let { studio, id }: { studio: Studio; id: string } = $props();
  const text = strings.agents;
  const part = $derived(studio.partOf(id));
  const agent = $derived(part.agent);
  const use = $derived(part.use);
  const edges = $derived(studio.open ? graphOf(studio.open, studio.agents).edges : []);
  const before = $derived(edges.find((e) => e.to === id && e.from !== START)?.from);
  const after = $derived(edges.find((e) => e.from === id && e.how !== 'has' && e.how !== 'again')?.to);
  const labelOf = (node: string) => { const { agent: a, use: u } = studio.partOf(node); return u?.name ?? a?.name ?? ''; };
  const step = $derived(studio.run?.steps.findLast((s) => (s.kind === 'agent' || (s.kind === 'tool' && s.from !== 'agent')) && nodeOf(s) === id) ?? null);
  const open = (box: HTMLDialogElement) => box.showModal();
</script>

{#snippet neighbour(node: string, side: 'left' | 'right')}
  {const { agent: a, use: u } = $derived(studio.partOf(node))}
  {#if a}<button class={['neighbour', side]} aria-label={text.goTo(labelOf(node))} title={text.goTo(labelOf(node))} onclick={() => (studio.node = studio.opened = node)}><Icon name={u ? iconOf(u) : iconOfAgent(a)} /></button>{/if}
{/snippet}

{#if agent}
  <dialog aria-label={use?.name ?? agent.name} {@attach open} onclose={() => (studio.opened = null)} onclick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_autofocus (so that nothing is changed by the first key) -->
    <div class="window" tabindex="-1" autofocus>
      <header>
        <Icon name={use ? iconOf(use) : iconOfAgent(agent)} />
        {#if use}<h2 data-content>{use.name}</h2>
        {:else}<input class="title" aria-label={text.name} title={text.name} value={agent.name} maxlength="50" spellcheck="false" oninput={(e) => studio.change(agent.id, { name: e.currentTarget.value.trim() })} />{/if}
        {#if studio.refused?.agent === agent.id}<p class="error" role="alert">{studio.refused.why}</p>{/if}
        <button class="plain icon close" aria-label={text.toCanvas} title={`${text.toCanvas} (Esc)`} onclick={() => (studio.opened = null)}><Icon name="close" /></button>
      </header>
      {#if use}{#key id}<ToolPart {studio} {agent} {use} {step} />{/key}{:else}{#key agent.id}<AgentPart {studio} {agent} {step} />{/key}{/if}
    </div>
    {#if before}{@render neighbour(before, 'left')}{/if}
    {#if after && after !== agentNode(agent.id)}{@render neighbour(after, 'right')}{/if}
  </dialog>
{/if}

<style>
  dialog { width: 100vw; height: 100vh; max-width: none; max-height: none; margin: 0; padding: 24px 56px; border: 0; background: none; color: var(--text); }
  dialog::backdrop { background: rgb(0 0 0 / 0.5); }
  .window:focus { outline: none; }
  .window { height: 100%; display: flex; flex-direction: column; overflow: hidden; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); }
  header { flex: none; display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 10px 0 18px; border-bottom: 1px solid var(--line); }
  header > :global(svg) { flex: none; }
  h2 { font-size: 16px; }
  .title { flex: 0 1 340px; min-width: 0; font-size: 16px; font-weight: 650; border-color: transparent !important; }
  .title:is(:hover, :focus) { border-color: var(--line-strong) !important; }
  header p { font-size: 13px; }
  .close { margin-left: auto; }
  .neighbour { position: absolute; top: 50%; display: grid; place-items: center; width: 40px; height: 44px; padding: 0; background: var(--panel); }
  .left { left: 8px; }
  .right { right: 8px; }
  @media (max-width: 860px) { dialog { padding: 8px; } .neighbour { display: none; } }
</style>
