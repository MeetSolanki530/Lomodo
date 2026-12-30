<script lang="ts">
  import { onMount, tick } from 'svelte';
  import AddPart from '../components/agents/AddPart.svelte';
  import Dock from '../components/agents/Dock.svelte';
  import Graph from '../components/agents/Graph.svelte';
  import NodeDialog from '../components/agents/NodeDialog.svelte';
  import Runs from '../components/agents/Runs.svelte';
  import Tools from '../components/agents/Tools.svelte';
  import UseCode from '../components/agents/UseCode.svelte';
  import Choice from '../components/Choice.svelte';
  import Icon from '../components/Icon.svelte';
  import { starts } from '../lib/agents/starts.ts';
  import type { App } from '../lib/app.svelte.ts';
  import { date } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.agents;
  const studio = $derived(app.studio);
  let view = $state<'agents' | 'tools'>('agents');
  onMount(() => { void studio.load(); return () => void studio.flush(); });

  let asking = $state(false);
  const modelOf = (id: string) => (id ? app.models.find((m) => m.id === id)?.name ?? text.gone : text.loaded);
  const lastOf = (id: string) => studio.runs.find((r) => r.agentId === id);
  const begin = (kind: string) => studio.create(starts[kind]!((name) => studio.freeName(name)));
  /** What is open on the page of the tools. */
  let tool = $state('');
  let menu = $state<HTMLElement>();
  async function run() {
    studio.adding = null;
    studio.logs = true;
    await tick();
    document.querySelector<HTMLElement>('[data-ask]')?.focus();
  }
</script>

{#snippet option(name: string, about: string, pick: () => void)}
  <button class="plain row" onclick={() => { menu?.hidePopover(); pick(); }}><span class="two"><span class="name">{name}</span><span class="muted">{about}</span></span></button>
{/snippet}
{#snippet choices()}
  <div class="starts">
    {#each Object.entries(text.starts) as [kind, [name, about]] (kind)}<button class="plain start" onclick={() => begin(kind)}><span class="name">{name}</span><span class="muted">{about}</span></button>{/each}
  </div>
{/snippet}

{#if studio.open}
  {const root = $derived(studio.open)}
  <div class="page">
    <header class="top">
      <button class="plain crumb" aria-label={text.back} title={text.back} onclick={() => { studio.close(); void studio.load(); }}><Icon name="back" />{strings.nav.agents}</button>
      <span class="muted" aria-hidden="true">/</span>
      <h1 data-content>{root.name}</h1>
      <span class="modes"><Choice label={text.tabsLabel} options={['editor', 'runs']} names={text.tabs} value={studio.view} onpick={(v) => { studio.view = v; studio.step = null; studio.adding = null; studio.past = null; if (v === 'runs') void studio.load(); }} /></span>
      <span class={['state', studio.refused ? 'error' : 'muted']} title={studio.refused?.why}>{studio.refused ? text.notSaved : studio.pending ? text.saving : text.isSaved}</span>
      <button class="opener" aria-pressed={studio.code} onclick={() => { studio.code = !studio.code; studio.adding = null; studio.view = 'editor'; }}><Icon name="api" />{text.code}</button>
      <button class="plain icon" aria-label={text.menu} title={text.menu} popovertarget="agent-menu"><Icon name="more" /></button>
      <div id="agent-menu" class="menu" popover aria-label={text.menu} bind:this={menu}>
        <button class="plain row" onclick={() => { menu?.hidePopover(); void studio.duplicate(root.id); }}><Icon name="copy" />{text.duplicate}</button>
        <button class="plain row danger" onclick={() => { menu?.hidePopover(); asking = true; }}><Icon name="remove" />{text.remove}</button>
      </div>
    </header>
    {#if asking}<div class="ask" role="alertdialog" aria-label={text.sure}><span>{text.sure}</span><button class="danger" onclick={() => { asking = false; void studio.remove(root.id); }}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></div>{/if}
    {#if studio.view === 'runs'}<Runs {studio} {root} />
    {:else}
      <div class="work">
        <div class="left">
          <div class="canvas">
            <Graph {studio} {root} onrun={run} />
            {#if studio.busy}<button class="run opener stop" onclick={() => studio.stop()}><Icon name="square" />{text.stopRun}</button>
            {:else}<button class="run primary opener" title="Ctrl+Enter" onclick={run}><Icon name="play" />{text.run}</button>{/if}
          </div>
          <Dock {studio} />
        </div>
        {#if studio.adding}
          {const target = $derived(studio.agents.find((a) => a.id === studio.adding!.agent))}
          {#if target}{#key studio.adding}<AddPart {studio} agent={target} at={studio.adding.at} first={studio.adding.agents ? 'agents' : null} ontools={() => { studio.close(); view = 'tools'; tool = ''; }} />{/key}{/if}
        {:else if studio.code}
          {const chosen = $derived(studio.partOf(studio.node).agent ?? root)}
          <aside aria-label={text.codeFor(chosen.name)} {@attach edge('agent-code', { side: 'left', least: 300, most: 900 })}>
            <div class="asideTop"><h2>{text.codeFor(chosen.name)}</h2><button class="plain icon" aria-label={text.close} title={text.close} onclick={() => (studio.code = false)}><Icon name="close" /></button></div>
            <UseCode {studio} agent={chosen} />
          </aside>
        {/if}
      </div>
    {/if}
    {#if studio.opened}<NodeDialog {studio} id={studio.opened} />{/if}
  </div>
{:else}
  <div class="page">
    <header>
      <h1>{view === 'tools' ? text.toolsTitle((studio.toolbox?.own.length ?? 0) + (studio.toolbox?.http.length ?? 0) + (studio.toolbox?.servers.length ?? 0)) : studio.agents.length ? text.count(studio.agents.length) : text.intro}</h1>
      <Choice label={text.view} options={['agents', 'tools']} names={text.views} value={view} onpick={(v) => (view = v)} />
      {#if view === 'tools' || studio.agents.length}
        <button class="primary opener" popovertarget="new-thing"><Icon name="plus" />{view === 'tools' ? text.createTool : text.create}</button>
        <div id="new-thing" class="menu" popover aria-label={view === 'tools' ? text.createTool : text.create} bind:this={menu}>
          {#if view === 'agents'}{#each Object.entries(text.starts) as [kind, [name, about]] (kind)}{@render option(name, about, () => begin(kind))}{/each}
          {:else}{#each ['mcp', 'http'] as const as kind (kind)}{@render option(text.kindsOfTool[kind][0], text.kindsOfTool[kind][1], () => (tool = `new:${kind}`))}{/each}{/if}
        </div>
      {/if}
    </header>
    {#if view === 'tools'}<Tools {studio} bind:chosen={tool} />
    {:else if !studio.agents.length}<div class="centre"><p class="muted">{text.what}</p>{@render choices()}</div>
    {:else}
      <section class="scroll">
        <table class="entries">
          <thead><tr><th>{text.columns.name}</th><th class="about">{text.columns.about}</th><th class="side model">{text.columns.model}</th><th class="side">{text.columns.last}</th></tr></thead>
          <tbody data-content>
            {#each studio.agents as one (one.id)}
              {const last = $derived(lastOf(one.id))}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the button with the name does the same) -->
              <tr onclick={() => studio.show(one.id)}>
                <td><button class="plain" onclick={(e) => { e.stopPropagation(); studio.show(one.id); }}>{one.name}</button></td>
                <td class="about">{one.description}</td>
                <td class="side model">{one.kind === 'model' ? modelOf(one.model) : text.kinds[one.kind]}</td>
                <td class={['side', { error: last?.state === 'failed', wait: last?.state === 'waiting' }]}>{last ? (last.state === 'done' ? date(last.began) : text.states[last.state]) : text.never}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}
  </div>
{/if}

<style>
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  header:has(.crumb) { padding-left: 8px; }
  h1 { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
  .left { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .canvas { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .run { position: absolute; z-index: 1; left: 50%; bottom: 16px; transform: translateX(-50%); min-height: 40px; padding: 0 20px; }
  .stop { background: var(--panel); }
  .top { position: relative; z-index: 2; }
  .crumb { display: flex; align-items: center; gap: 8px; padding: 0 8px; color: var(--muted); }
  .top h1 { flex: 1; font-size: 16px; }
  /* Half on the edge, so the middle of the canvas stays free. */
  .modes { position: absolute; left: 50%; bottom: -18px; transform: translateX(-50%); }
  .modes > :global(.segments) { background: var(--panel); }
  .modes :global([aria-checked='true']), .modes :global([aria-checked='true']:hover:not(:disabled)) { background: var(--selected); }
  .modes :global(button) { min-height: 28px; padding: 0 14px; }
  .state { font-size: 13px; }
  .top [aria-pressed='true'] { background: var(--selected); }
  .ask { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 22px 16px 10px; border-bottom: 1px solid var(--line); }
  aside { flex: none; width: clamp(340px, 32%, 460px); min-height: 0; display: flex; flex-direction: column; border-left: 1px solid var(--line); }
  .asideTop { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 0 10px 0 18px; }
  .starts { display: grid; width: min(560px, 100%); text-align: left; }
  .start { display: grid; gap: 2px; padding: 10px 14px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; text-align: left; white-space: normal; }
  .start .name { font-weight: 600; }
  section { flex: 1; }
  .menu .row { white-space: normal; padding: 6px 14px 6px 10px; }
  .two { display: grid; max-width: 320px; }
  .two .muted { font-size: 13px; }
  .entries td.wait { color: var(--text); font-weight: 600; }
  .entries td.side.error { color: var(--danger); }
  @media (max-width: 860px) {
    .work { overflow-y: auto; }
    .left { overflow-y: auto; }
    .canvas { flex: 1 0 300px; }
    .modes { position: static; transform: none; }
    .top .state { display: none; }
    aside { position: absolute; z-index: 3; inset: 0; width: auto; border: 0; background: var(--surface); }
    .entries .model { display: none; }
  }
</style>
