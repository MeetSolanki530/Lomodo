<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Notice from './Notice.svelte';
  import Progress from './Progress.svelte';

  /** A new version on its way, on every page. Settings shows the same by itself. */
  let { app, folded, onfold, onhide }: { app: App; folded: boolean; onfold: (now: boolean) => void; onhide: () => void } = $props();
  const text = strings.settings.updates;
  const update = $derived(app.update);
  const share = $derived(update.state === 'downloading' ? update.done! / Math.max(1, update.total!) : null);
  const name = $derived(update.state === 'ready' ? text.isReady(update.version!) : update.state === 'verifying' ? text.verifying : text.loading(update.version!));
</script>

{#if update.state === 'ready'}
  <Notice sign="check" label={text.name} onclose={onhide}>
    {#snippet words()}<span role="status">{name}</span>{/snippet}
    {#snippet actions()}<button class="primary" onclick={() => app.attempt(() => app.backend.installUpdate())}>{text.install}</button>{/snippet}
    {#snippet more()}<p class="muted">{text.closes}</p>{/snippet}
  </Notice>
{:else}
  <Notice {folded} {onfold} brief={share === null ? '' : `${Math.floor(share * 100)}%`} {share} sign="downloads" label={text.name}>
    {#snippet words()}<span role="status">{name}</span>{/snippet}
    {#snippet more()}<Progress value={update.state === 'downloading' ? update.done : null} max={update.total} label={name} high={4} />
      {#if update.state === 'downloading'}<div class="under"><p class="muted">{strings.engine.amount(update.done!, update.total!)}</p><button onclick={() => app.attempt(() => app.backend.stopUpdate())}>{text.stop}</button></div>{/if}{/snippet}
  </Notice>
{/if}

<style>
  .under { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .under button { flex: none; min-height: 28px; padding: 0 12px; font-size: 13px; }
</style>
