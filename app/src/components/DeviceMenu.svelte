<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { RUN_ON } from '../lib/room.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** What models run on, changed from the bar at the bottom. The model in use starts again there at once. */
  let { app }: { app: App } = $props();
  const text = strings.usage;
  const now = $derived(app.settings?.runOn ?? 'auto');
  /** What the model in use really has. Without one, what was chosen. */
  const runs = $derived(app.status?.state === 'running' ? app.status.runs : undefined);
  const says = $derived(runs ? text.runsOn[runs.on] : strings.runOn[now][0]);
  const busy = $derived(app.answering !== null || app.talking || app.calling);
  let menu: HTMLElement;
  function pick(one: (typeof RUN_ON)[number]) {
    menu.hidePopover();
    // Chosen in Settings already, but the model still runs in the old place.
    if (one !== now || app.status?.stale) void app.moveTo(one);
  }
</script>

<button type="button" class="plain opener" popovertarget="device-menu" aria-label={text.changeDevice(says)} title={runs?.layers ? text.layers(...runs.layers) : strings.runOn[now][1]}><span class="muted">{text.runs}</span><span class="now">{#each says.split(/(CUDA|CPU)/) as part}<span class={{ CUDA: 'gpu', CPU: 'spill' }[part]}>{part}</span>{/each}</span><Icon name="down" /></button>
<div id="device-menu" class="menu" popover aria-label={text.runs} bind:this={menu}>
  {#if busy}<p class="muted">{text.contextBusy}</p>{/if}
  {#each RUN_ON as one (one)}
    <button type="button" class="plain row" aria-current={one === now ? 'true' : undefined} disabled={busy || (one === 'gpu' && !app.status?.memoryTotal)} onclick={() => pick(one)}>
      <span class="icon">{#if one === now}<Icon name="check" />{/if}</span><span class="words"><span>{strings.runOn[one][0]}</span><span class="muted">{one === 'gpu' && !app.status?.memoryTotal ? text.noCard : strings.runOn[one][1]}</span></span>
    </button>
  {/each}
</div>

<style>
  /* Its ground reaches a little over the words on both sides, so it must be wider than its place. */
  .opener { max-width: none; height: 26px; min-height: 0; gap: 8px; padding: 0 6px 0 8px; margin: 0 -6px 0 -8px; border: 0; font-size: 13px; }
  .opener :global(svg) { margin-left: -4px; }
  .opener .muted { font-weight: 400; }
  .now { font-weight: 500; color: var(--action); white-space: pre; }
  .now:has(.gpu, .spill) { color: var(--text); }
  .gpu { color: var(--gpu-text); }
  .spill { color: var(--spill-text); }
  .menu { width: min(360px, calc(100vw - 20px)); }
  p { padding: 6px 10px; font-size: 13px; }
  .row { padding-block: 6px; }
  .icon { display: grid; place-items: center; flex: none; width: 16px; height: 16px; color: var(--action); }
  .words { display: grid; gap: 1px; white-space: normal; font-size: 14px; }
  .words .muted { font-size: 13px; line-height: 1.35; }
</style>
