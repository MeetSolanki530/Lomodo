<script lang="ts">
  import { onMount } from 'svelte';
  import Tools from '../components/agents/Tools.svelte';
  import Icon from '../components/Icon.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';

  /** What agents and chats can use: tools of the app, requests of your own, and MCP servers. */
  let { app }: { app: App } = $props();
  const text = strings.agents;
  const studio = $derived(app.studio);
  onMount(() => { void studio.load(); return () => void app.findTools(); });
  /** What is open: a tool, a server, or one of the two forms. */
  let chosen = $state('');
  let menu = $state<HTMLElement>();
  const count = $derived((studio.toolbox?.own.length ?? 0) + (studio.toolbox?.http.length ?? 0) + (studio.toolbox?.servers.length ?? 0));
</script>

<div class="page">
  <header>
    <h1>{studio.toolbox ? text.toolsTitle(count) : strings.nav.tools}</h1>
    <button class="primary opener" popovertarget="new-tool"><Icon name="plus" />{text.createTool}</button>
    <div id="new-tool" class="menu" popover aria-label={text.createTool} bind:this={menu}>
      {#each ['mcp', 'http'] as const as kind (kind)}<button class="plain row" onclick={() => { menu?.hidePopover(); chosen = `new:${kind}`; }}><span class="two"><span class="name">{text.kindsOfTool[kind][0]}</span><span class="muted">{text.kindsOfTool[kind][1]}</span></span></button>{/each}
    </div>
  </header>
  <Tools {studio} bind:chosen />
</div>

<style>
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .menu .row { white-space: normal; padding: 6px 14px 6px 10px; }
  .two { display: grid; max-width: 320px; }
  .two .muted { font-size: 13px; }
</style>
