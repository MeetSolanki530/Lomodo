<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { thousands } from '../lib/format.ts';
  import { CONTEXTS, placeNow } from '../lib/room.ts';
  import { strings } from '../lib/strings.ts';
  import FitTag from './FitTag.svelte';
  import Icon from './Icon.svelte';

  /** How much of a chat the model in use can see, changed from the bar at the bottom. The model starts again with it at once. */
  let { app }: { app: App } = $props();
  const text = strings.usage;
  const model = $derived(app.model!);
  const now = $derived(app.status!.context);
  /** A longer one than the model knows makes no difference. */
  const lengths = $derived(CONTEXTS.filter((n) => n === now || !model.contextMax || n <= model.contextMax));
  /** Nothing is cut off in the middle. */
  const busy = $derived(app.answering !== null || app.talking || app.calling || app.planner.runs.some((r) => r.state === 'running'));
  let menu: HTMLElement;
  function pick(context: number) {
    menu.hidePopover();
    if (context !== now) void app.lengthen(context);
  }
</script>

<button type="button" class="plain opener" popovertarget="context-menu" aria-label={text.changeContext(thousands(now))} title={text.contextHelp}><span class="muted">{text.context}</span><span class="now">{text.tokens(thousands(now))}</span><Icon name="down" /></button>
<div id="context-menu" class="menu" popover aria-label={text.context} bind:this={menu}>
  <p class="muted">{busy ? text.contextBusy : text.contextHelp}</p>
  {#each lengths as n (n)}
    {const fit = $derived(n === now ? app.fitOf(model) : placeNow(model, app.status!, n, model, now))}
    <button type="button" class="plain row" aria-current={n === now ? 'true' : undefined} disabled={busy || (fit === 'none' && n !== now)} onclick={() => pick(n)}>
      <span class="icon">{#if n === now}<Icon name="check" />{/if}</span><span class="words">{text.tokens(thousands(n))}</span>{#if fit}<FitTag {fit} />{/if}
    </button>
  {/each}
</div>

<style>
  /* Its ground reaches a little over the words on both sides, so it must be wider than its place. */
  .opener { max-width: none; height: 26px; min-height: 0; gap: 8px; padding: 0 6px 0 8px; margin: 0 -6px 0 -8px; border: 0; font-size: 13px; font-variant-numeric: tabular-nums; }
  .opener :global(svg) { margin-left: -4px; }
  .opener .muted { font-weight: 400; }
  .now { font-weight: 500; color: var(--action); }
  .menu { width: 260px; }
  p { padding: 6px 10px 8px; font-size: 13px; line-height: 1.35; white-space: normal; }
  .icon { display: grid; place-items: center; width: 16px; height: 16px; color: var(--action); }
  .words { flex: 1; font-size: 14px; }
</style>
