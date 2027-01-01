<script lang="ts">
  import { type App, type Screen, inPlay } from '../lib/app.svelte.ts';
  import { clock } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import ChatList from './ChatList.svelte';
  import ProjectList from './ProjectList.svelte';
  import Icon from './Icon.svelte';
  import Logo from './Logo.svelte';
  import Sign from './Sign.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chats;
  const PAGES: Screen[] = ['chat', 'talk', 'library', 'tasks', 'downloads', 'models'];
  /** Settings begins with all its topics. */
  function go(screen: Screen) { if (screen === 'settings') app.part = ''; if (screen === 'library') app.shelf++; if (screen === 'tasks' && app.screen === 'tasks') { app.planner.opened = null; app.planner.day = ''; } if (screen === 'chat') app.newChat(); else if (screen === 'talk') app.newCall(); else app.visit(screen); over = false; }
  /** The tab that was open last. */
  function play() { const last = localStorage.getItem('play') as Screen | null; go(last && inPlay(last) ? last : 'api'); app.tabsOpen = true; }
  $effect(() => { if (inPlay(app.screen)) localStorage.setItem('play', app.screen); });
  const name = (screen: Screen) =>
    screen === 'talk' && app.talking && app.screen !== 'talk' ? strings.talk.going(clock(app.call!.seconds))
    : strings.nav[screen] as string;

  // As in other Windows apps: in a narrow window only the icons stay, and the panel opens over the page.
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
  /** An open chat or call is marked in the list, and in a project the project. Without the list, the icon stands for both. */
  const at = $derived((app.screen === 'chat' && (app.project || (app.chat && open))) || (app.screen === 'talk' && app.openedCall && !app.talking && open) ? null : app.screen);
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
<div class={['side', { open, narrow }]} {@attach open && !narrow && edge('menu', { most: 420 })}>
  <nav class="panel" aria-label={strings.nav.label}>
    <div class="top">
      {#if open}<Logo />{/if}
      <button class="plain icon" aria-label={open ? text.hide : text.show} title={open ? text.hide : text.show} aria-expanded={open} onclick={toggle}><Icon name="side" /></button>
    </div>
    <div class="group">{#each PAGES as screen, i (screen)}{@render page(screen, i)}{/each}
      <button class="plain item" aria-label={strings.nav.play} title={open ? undefined : strings.nav.play} aria-current={inPlay(app.screen) ? 'page' : undefined} onclick={play}><Sign of="play" />{#if open}<span>{strings.nav.play}</span>{/if}</button></div>
    {#if open}<ProjectList {app} onopen={() => (over = false)} /><ChatList {app} onopen={() => (over = false)} />
    {:else}{#if app.projects.length}<button class="plain item new" aria-label={strings.projects.heading} title={strings.projects.heading} onclick={toggle}><Icon name="project" /></button>{/if}{/if}
    <div class="last">{@render page('history', PAGES.length + 1)}{@render page('settings', PAGES.length + 2)}</div>
  </nav>
</div>

{#snippet page(screen: Screen, place: number)}
  <button class="plain item" aria-label={name(screen)} title={open ? undefined : name(screen)} aria-current={at === screen ? 'page' : undefined} onclick={() => go(screen)}>
    <Sign of={screen} />{#if open}<span>{name(screen)}</span>{/if}
  </button>
{/snippet}

<style>
  .side { position: relative; flex: none; width: 48px; }
  .side.open:not(.narrow) { width: 240px; }
  .panel { user-select: none; height: 100%; display: flex; flex-direction: column; padding: 4px; background: var(--ground); border-right: 1px solid var(--line); }
  .narrow.open .panel { width: 240px; }
  .narrow.open .panel { position: absolute; z-index: 5; box-shadow: var(--shadow); }
  .top { display: flex; align-items: center; gap: 10px; height: 40px; flex: none; margin-bottom: 4px; padding: 0 4px 0 9px; }
  .side:not(.open) .top { padding: 0 3px; }
  .open .top { justify-content: space-between; }
  .item { position: relative; flex: none; display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 0 10px; border: 0; text-align: left; }
  .group { flex: none; }
  .new { margin-top: 8px; }
  .last { margin-top: auto; flex: none; }
  .open .last { padding-top: 4px; border-top: 1px solid var(--line); }
  .item[aria-current], .item[aria-current]:hover:not(:disabled) { background: var(--selected); }
  /* The fill alone is too faint to tell which page is open (WCAG 1.4.11), so its name is bold too. */
  .item[aria-current] { font-weight: 650; }
  :focus-visible { outline-offset: -2px; }
  @media (max-height: 560px) { .item { min-height: 28px; } }
</style>
