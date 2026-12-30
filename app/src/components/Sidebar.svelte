<script lang="ts">
  import type { App, Screen } from '../lib/app.svelte.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import ChatList from './ChatList.svelte';
  import ProjectList from './ProjectList.svelte';
  import Icon, { type IconName } from './Icon.svelte';
  import Logo from './Logo.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chats;
  /** For every day, the models, and what one needs to build apps. */
  const FIRST: Screen[] = ['chat', 'talk', 'characters', 'agents', 'models'];
  const REST: Screen[] = ['skills', 'transcribe', 'downloads', 'embeddings', 'decisions', 'api'];
  const ALL = [...FIRST, ...REST];
  /** The usual ones, until somebody takes them out, and the others that somebody chose. */
  const pinned = $derived(ALL.filter((s) => (FIRST.includes(s) ? !app.settings?.unpinned?.includes(s) : app.settings?.pinned?.includes(s))));
  /** The open page is always there, and a download that runs too. */
  const shown = $derived(ALL.filter((s) => pinned.includes(s) || app.screen === s || (s === 'downloads' && app.running > 0) || (s === 'talk' && app.talking)));
  let more = $state<HTMLElement>();
  const iconOf = (screen: Screen) => (screen === 'talk' ? 'phone' : screen) as IconName;
  function pin(screen: Screen) {
    const which = FIRST.includes(screen) ? 'unpinned' : 'pinned';
    const now = app.settings?.[which] ?? [];
    return app.change({ [which]: now.includes(screen) ? now.filter((s) => s !== screen) : [...now, screen] });
  }
  /** The list of pages stays where it opened, also when its button moves because a page came or went. */
  function hold(event: ToggleEvent & { currentTarget: HTMLElement }) {
    const box = event.currentTarget;
    box.removeAttribute('style');
    if (event.newState !== 'open') return;
    const { top, left } = box.getBoundingClientRect();
    box.style.cssText = `position-area: none; position-try-fallbacks: none; inset: ${top}px auto auto ${left}px; margin: 0`;
  }
  function go(screen: Screen) {
    more?.hidePopover();
    if (screen === 'skills') app.skill = null;
    if (screen === 'characters') { app.persona = null; if (app.screen === 'characters') app.leaveCharacter(); }
    if (screen === 'chat' && app.screen === 'project') app.projectId = null;
    app.screen = screen;
    over = false;
  }
  const name = (screen: Screen) =>
    screen === 'downloads' && app.running ? strings.running(app.running)
    : screen === 'talk' && app.talking && app.screen !== 'talk' ? strings.talk.going(clock(app.call!.seconds))
    : strings.nav[screen] as string;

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
      {#if open}<Logo />{/if}
      <button class="plain icon" aria-label={open ? text.hide : text.show} title={open ? text.hide : text.show} aria-expanded={open} onclick={toggle}><Icon name="side" /></button>
    </div>
    <div class="group">{#each shown as screen (screen)}{@render page(screen)}{/each}
      <button class="plain item" aria-label={strings.nav.more} title={open ? undefined : strings.nav.more} popovertarget="more-pages"><Icon name="more" />{#if open}<span class="grow">{strings.nav.more}</span><Icon name="right" />{/if}</button></div>
    <div id="more-pages" class="menu" popover bind:this={more} ontoggle={hold} aria-label={strings.nav.morePages}>
      {#each ALL as screen (screen)}{const fixed = $derived(pinned.includes(screen))}<div class="line"><button class="plain row" aria-current={app.screen === screen ? 'page' : undefined} onclick={() => go(screen)}><Icon name={iconOf(screen)} /><span>{name(screen)}</span></button><button class="plain icon" aria-label={fixed ? strings.nav.unpin(strings.nav[screen] as string) : strings.nav.pin(strings.nav[screen] as string)} title={fixed ? strings.nav.unpin(strings.nav[screen] as string) : strings.nav.pin(strings.nav[screen] as string)} aria-pressed={fixed} onclick={() => pin(screen)}><Icon name={fixed ? 'pinned' : 'pin'} /></button></div>{/each}
    </div>
    {#if open}<ProjectList {app} onopen={() => (over = false)} /><ChatList {app} onopen={() => (over = false)} />
    {:else}{#if app.projects.length}<button class="plain item new" aria-label={strings.projects.heading} title={strings.projects.heading} onclick={toggle}><Icon name="project" /></button>{/if}<button class={['plain', 'item', { new: !app.projects.length }]} aria-label={text.create} title={text.create} onclick={() => app.openChat(null)}><Icon name="plus" /></button>{/if}
    <div class="last">{@render page('settings')}</div>
  </nav>
</div>

{#snippet page(screen: Screen)}
  <button class="plain item" aria-label={name(screen)} title={open ? undefined : name(screen)} aria-current={at === screen ? 'page' : undefined} onclick={() => go(screen)}>
    <Icon name={iconOf(screen)} solid={at === screen} />{#if open}<span>{name(screen)}</span>{/if}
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
  .new { margin-top: 8px; }
  .grow { flex: 1; }
  .menu[popover] { position-area: right span-bottom; position-try-fallbacks: bottom span-right, top span-right; margin: 0 6px; width: 250px; }
  .line { display: flex; }
  .line .row { flex: 1; }
  .line .icon { color: var(--muted); }
  .line .icon[aria-pressed='true'] { color: var(--action); }
  .last { margin-top: auto; flex: none; }
  .open .last { padding-top: 4px; border-top: 1px solid var(--line); }
  .item[aria-current], .item[aria-current]:hover:not(:disabled) { background: var(--selected); }
  :focus-visible { outline-offset: -2px; }
  @media (max-height: 560px) { .item { min-height: 28px; } }
</style>
