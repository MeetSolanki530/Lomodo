<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Progress from './Progress.svelte';

  /** A model on its way into the memory: a bar and the time. 'line' lies above the message box, 'slim' in the bar at the bottom. */
  let { app, slim = false, line = false }: { app: App; slim?: boolean; line?: boolean } = $props();
  const text = strings.memory;
  const loading = $derived(app.loading);
  let now = $state(Date.now());
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 500);
    return () => clearInterval(timer);
  });
  const passed = $derived(loading ? Math.max(0, now - loading.began) : 0);
  /** From the last time on this PC. It never looks finished before it is. */
  const share = $derived(loading?.usual ? Math.min(0.95, passed / loading.usual) : null);
  const seconds = (ms: number) => Math.max(1, Math.round(ms / 1000));
</script>

{#if loading}
  {#snippet bar(high: number)}<Progress value={share} label={text.loading(loading.name)} {high} moves={false} />{/snippet}
  {#snippet facts()}<span>{text.passed(Math.floor(passed / 1000), loading.usual ? seconds(loading.usual) : 0)}</span><button type="button" class="plain" onclick={() => app.unload()}>{text.stop}</button>{/snippet}
  {#if slim}<div class="slim">{@render bar(3)}</div>
  {:else if line}<div class="line"><p class="muted"><span class="name" aria-live="polite">{text.isLoading(loading.name)}</span>{@render facts()}</p>{@render bar(3)}</div>
  {:else}
    <div class="loading">
      <h1 aria-live="polite">{text.isLoading(loading.name)}</h1>
      {@render bar(4)}
      <p class="muted">{@render facts()}</p>
    </div>
  {/if}
{/if}

<style>
  .loading { width: min(440px, 100%); margin: 0 auto; text-align: center; }
  h1 { margin: 0 0 18px; overflow-wrap: anywhere; }
  .slim { position: absolute; inset: auto 0 0; }
  /* Over the page, so that nothing moves when it comes and goes. */
  .line { position: absolute; inset: auto 24px calc(100% + 8px); padding: 0 14px; background: var(--surface); }
  p { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-top: 8px; font-variant-numeric: tabular-nums; }
  .line p { margin: 0; font-size: 13px; }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  p button { margin-right: -14px; }
</style>
