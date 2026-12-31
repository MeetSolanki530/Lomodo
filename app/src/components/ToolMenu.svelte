<script lang="ts">
  import { iconOf } from '../lib/agents/graph.ts';
  import type { App } from '../lib/app.svelte.ts';
  import { aboutOf, labelOf, useOf } from '../lib/tools.ts';
  import Icon from './Icon.svelte';

  /** A button that opens the tools to choose one. */
  let { app, label, without, onpick }: { app: App; label: string; without: string[]; onpick: (key: string) => void } = $props();
  const id = $props.id();
  let menu: HTMLElement;
  const free = $derived(app.tools.filter((t) => !without.includes(t.key)));
</script>

<button type="button" class="plain opener" popovertarget={id} disabled={!free.length}><Icon name="plus" />{label}</button>
<div {id} class="menu scroll" popover aria-label={label} bind:this={menu} ontoggle={(e) => { if (e.newState === 'open') void app.findTools(true); }}>
  {#each free as tool (tool.key)}<button type="button" class="plain row" onclick={() => { menu.hidePopover(); onpick(tool.key); }}><Icon name={iconOf(useOf(tool.key))} vivid /><span data-content><span>{labelOf(tool.key)}</span><span class="muted">{aboutOf(tool)}</span></span></button>{/each}
</div>

<style>
  .menu[popover] { width: 340px; max-height: 50vh; overflow-y: auto; }
  .row { padding: 6px 10px; }
  .row :global(svg) { flex: none; }
  .row > span { display: grid; min-width: 0; }
  .row .muted { font-size: 13px; white-space: normal; }
</style>
