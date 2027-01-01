<script lang="ts">
  import { tick } from 'svelte';
  import { type App, PLAY } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import Sign from './Sign.svelte';

  /** The tools of the Playground, side by side. After one is chosen they make room, and come back over the page when the mouse goes to the upper edge. */
  let { app }: { app: App } = $props();
  let row = $state<HTMLElement>();
  /** Always in sight, until somebody unpins them. */
  let keep = $state(localStorage.getItem('play-tabs') !== 'hide');
  const open = $derived(keep || app.tabsOpen);
  /** Just put away, so they do not come back and cover the page before the mouse has gone down from them. */
  let away = $state(false);
  const gone = (event: PointerEvent) => { if (away && event.clientY > row!.offsetHeight + 8) away = false; };
  function putAway(event: MouseEvent) {
    app.tabsOpen = false;
    if (keep) return;
    // After a choice with the keyboard the focus stays, and with it the tabs.
    if (!event.detail) return;
    away = true;
    (document.activeElement as HTMLElement | null)?.blur();
  }
  function pin(now: boolean) { keep = now; localStorage.setItem('play-tabs', keep ? 'keep' : 'hide'); }
  /** In a small window the row scrolls, and the open one is always seen. */
  $effect(() => { void app.screen; void tick().then(() => row?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); });
  /** Tabs that have no room to the right. Without a sign nobody would look for them. */
  let [less, more] = $state([false, false]);
  const look = () => { if (row) [less, more] = [row.scrollLeft > 8, row.scrollLeft + row.clientWidth < row.scrollWidth - 8]; };
  $effect(() => { const sizes = new ResizeObserver(look); sizes.observe(row!); return () => sizes.disconnect(); });
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    app.visit(PLAY[(PLAY.findIndex((one) => one === app.screen) + step + PLAY.length) % PLAY.length]!);
    void tick().then(() => row?.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
  }
</script>

<svelte:window onpointermove={gone} />
<svelte:document onpointerleave={() => (away = false)} />
<div class={['edge', { open, away: away && !open }]}>
<div class="handle" aria-hidden="true"></div>
<div class="play" bind:this={row} role="tablist" aria-label={strings.nav.play} tabindex="-1" onkeydown={move} onscroll={look}>
  {#each PLAY as one (one)}<button class="plain" role="tab" aria-selected={app.screen === one} tabindex={app.screen === one ? 0 : -1} onclick={(e) => { app.visit(one); putAway(e); }}><Sign of={one} />{strings.nav[one]}</button>{/each}
</div>
{#if less}<span class="turn first"><button class="plain icon flip" tabindex="-1" aria-label={strings.nav.lessTabs} title={strings.nav.lessTabs} onclick={() => row?.scrollBy({ left: row.clientWidth * -0.7 })}><Icon name="right" /></button></span>{/if}
<span class="turn">
  {#if more}<button class="plain icon" tabindex="-1" aria-label={strings.nav.moreTabs} title={strings.nav.moreTabs} onclick={() => row?.scrollBy({ left: row.clientWidth * 0.7 })}><Icon name="right" /></button>{/if}
  <button class="plain icon" aria-label={keep ? strings.nav.unpinTabs : strings.nav.pinTabs} title={keep ? strings.nav.unpinTabs : strings.nav.pinTabs} aria-pressed={keep} onclick={(e) => { pin(!keep); app.tabsOpen = false; if (e.detail) e.currentTarget.blur(); }}><Icon name={keep ? 'pinned' : 'pin'} /></button>
</span>
</div>

<style>
  .edge { container-type: inline-size; position: relative; z-index: 4; flex: none; display: grid; place-items: center; height: 14px; }
  .edge.open { height: 47px; }
  .handle { width: 56px; height: 4px; border-radius: 2px; background: var(--line-strong); opacity: 0.6; }
  .edge .play { position: absolute; inset: 0 0 auto; opacity: 0; transform: translateY(-100%); transition: transform 180ms ease-out, opacity 120ms; box-shadow: var(--shadow); }
  .edge:is(.open, :hover, :focus-within) .play { opacity: 1; transform: none; }
  .edge.open .play { box-shadow: none; }
  .edge.away .play, .edge.away .turn { opacity: 0 !important; transform: translateY(-100%) !important; pointer-events: none; }
  .edge .turn { position: absolute; top: 0; right: 0; height: 44px; padding: 0 10px 0 8px; display: flex; align-items: center; color: var(--muted); background: var(--ground); opacity: 0; transform: translateY(-140%); transition: transform 180ms ease-out, opacity 120ms; }
  .edge:is(.open, :hover, :focus-within) .turn { opacity: 1; transform: none; }
  .play:has(~ .turn:not(.first) > :nth-child(2)) { padding-right: 92px; scroll-padding-right: 92px; }
  .edge .turn.first { right: auto; left: 0; padding: 0 4px; }
  .play:has(~ .turn.first) { scroll-padding-left: 52px; }
  .turn [aria-pressed='true'] { color: var(--action); }
  .play { user-select: none; flex: none; display: flex; padding: 0 56px 0 10px; scroll-padding: 0 56px 0 10px; overflow-x: auto; scrollbar-width: none; background: var(--ground); border-bottom: 1px solid var(--line); }
  .play button { flex: none; display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 0 13px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; color: var(--muted); }
  /* Closer together, and then without their signs, before the row has to scroll. A sign has its own display in its style. */
  @container (max-width: 1240px) { .play button { gap: 6px; padding: 0 8px; } }
  @container (max-width: 1110px) { .play button > :global(:first-child) { display: none !important; } .play button { padding: 0 9px; } }
  .play button:focus-visible { outline-offset: -3px; }
  .play [aria-selected='true'], .play [aria-selected='true']:hover:not(:disabled) { color: var(--text); font-weight: 600; background: var(--selected); border-bottom-color: var(--action); }
</style>
