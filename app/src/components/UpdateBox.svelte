<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import Progress from './Progress.svelte';

  /** A new version on its way, on every page. Settings shows the same by itself. */
  let { app, onhide }: { app: App; onhide: () => void } = $props();
  const text = strings.settings.updates;
  const update = $derived(app.update);
  const name = $derived(update.state === 'ready' ? text.isReady(update.version!) : update.state === 'verifying' ? text.verifying : text.loading(update.version!));
</script>

<section aria-label={text.name}>
  <p role="status">{name}</p>
  {#if update.state === 'ready'}
    <button class="plain icon" aria-label={strings.dismiss} title={strings.dismiss} onclick={onhide}><Icon name="close" /></button>
    <p class="muted">{text.closes}</p>
    <button class="primary" onclick={() => app.attempt(() => app.backend.installUpdate())}>{text.install}</button>
  {:else}
    {#if update.state === 'downloading'}<button class="plain" onclick={() => app.attempt(() => app.backend.stopUpdate())}>{text.stop}</button>{/if}
    <div class="whole"><Progress value={update.state === 'downloading' ? update.done : null} max={update.total} label={name} /></div>
    {#if update.state === 'downloading'}<p class="muted">{strings.engine.amount(update.done!, update.total!)}</p>{/if}
  {/if}
</section>

<style>
  section { position: fixed; z-index: 4; right: 16px; bottom: 48px; width: 340px; max-width: calc(100vw - 32px); display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 12px 14px 16px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 8px; box-shadow: var(--shadow); animation: arrive 200ms ease-out; }
  [role='status'] { flex: 1; min-width: 0; font-weight: 600; }
  .muted { flex: 1; font-size: 13px; font-variant-numeric: tabular-nums; }
  .whole { width: 100%; }
  @keyframes arrive { from { opacity: 0; transform: translateY(8px); } }
</style>
