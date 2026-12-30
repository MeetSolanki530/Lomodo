<script lang="ts">
  import type { App, Screen } from '../lib/app.svelte.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import ChatList from './ChatList.svelte';
  import ProjectList from './ProjectList.svelte';
  import Icon from './Icon.svelte';
  import Logo from './Logo.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chats;
  /** For every day, the models, and what one needs to build apps. */
  const groups: Screen[][] = [['chat', 'talk', 'agents', 'transcribe'], ['models', 'downloads', 'skills'], ['embeddings', 'decisions', 'api']];
  const name = (screen: Screen) =>
    screen === 'downloads' && app.running ? strings.running(app.running)
    : screen === 'talk' && app.talking && app.screen !== 'talk' ? strings.talk.going(clock(app.call!.seconds))
    : strings.nav[screen];

  // As in other Windows apps: in a narrow window only the icons stay, and the panel opens over the page.
  /** In a project, the project is marked and not the page. */
  const at = $derived(app.screen === 'chat' && app.project ? null : app.screen);
  const query = matchMedia('(max-width: 860px)');
  let narrow = $state(query.matches);
  let over = $state(false);
  $effect(() => {
    const change = () => { narrow = query.matches; over = false; };
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  });
  /** The graph of an agent needs the room more than the names of the pages. */
  const graph = $derived(app.screen === 'agents' && app.studio.root !== null);
  const open = $derived(narrow ? over : app.settings?.sidebar !== false && !(graph && app.studio.wide));
  function toggle() {
    if (narrow) over = !over;
    else if (graph && app.settings?.sidebar !== false) app.studio.wide = !app.studio.wide;
    else void app.change({ sidebar: !open });
  }
  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') over = false;
    if (event.key !== 'b' || !event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    toggle();
  }
</script>

<svelte:window onkeydown={key} />
<div class={['side', { open, narrow }]}>
  <nav class="panel" aria-label={strings.nav.label}>
    <div class="top">
      {#if open}<Logo loads={app.loading !== null} />{/if}
      <button class="plain icon" aria-label={open ? text.hide : text.show} title={open ? text.hide : text.show} aria-expanded={open} onclick={toggle}><Icon name="side" /></button>
    </div>
    {#each groups as screens}<div class="group">{#each screens as screen (screen)}{@render page(screen)}{/each}</div>{/each}
    {#if open}<ProjectList {app} onopen={() => (over = false)} /><ChatList {app} onopen={() => (over = false)} />
    {:else}{#if app.projects.length}<button class="plain item new" aria-label={strings.projects.heading} title={strings.projects.heading} onclick={toggle}><Icon name="project" /></button>{/if}<button class={['plain', 'item', { new: !app.projects.length }]} aria-label={text.create} title={text.create} onclick={() => app.openChat(null)}><Icon name="plus" /></button>{/if}
    <div class="last">{@render page('settings')}</div>
  </nav>
</div>

{#snippet page(screen: Screen)}
  <button class="plain item" aria-label={name(screen)} title={open ? undefined : name(screen)} aria-current={at === screen ? 'page' : undefined} onclick={() => { if (screen === 'skills') app.skill = null; if (screen === 'chat' && app.screen === 'project') app.projectId = null; app.screen = screen; over = false; }}>
    <Icon name={screen === 'talk' ? 'phone' : screen} solid={at === screen} />{#if open}<span>{name(screen)}</span>{/if}
  </button>
{/snippet}

<style>
  .side { position: relative; flex: none; width: 48px; }
  .side.open:not(.narrow) { width: 240px; }
  .panel { user-select: none; height: 100%; display: flex; flex-direction: column; padding: 4px; background: var(--ground); border-right: 1px solid var(--line); }
  .open .panel { width: 240px; }
  .narrow.open .panel { position: absolute; z-index: 5; box-shadow: var(--shadow); }
  .top { display: flex; align-items: center; gap: 10px; height: 40px; flex: none; margin-bottom: 4px; padding: 0 4px 0 9px; }
  .side:not(.open) .top { padding: 0 3px; }
  .open .top { justify-content: space-between; }
  .item { position: relative; flex: none; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 0 10px; border: 0; text-align: left; }
  .group { flex: none; }
  .group + .group { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--line); }
  .new { margin-top: 8px; }
  .last { margin-top: auto; flex: none; }
  .open .last { padding-top: 4px; border-top: 1px solid var(--line); }
  .item[aria-current], .item[aria-current]:hover:not(:disabled) { background: var(--selected); }
  :focus-visible { outline-offset: -2px; }
  @media (max-height: 560px) { .item { min-height: 28px; } }
</style>
