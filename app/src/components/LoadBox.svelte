<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Notice from './Notice.svelte';
  import Progress from './Progress.svelte';

  /** A model on its way into the memory, on every page: a bar and the time. */
  let { app, folded, onfold }: { app: App; folded: boolean; onfold: (now: boolean) => void } = $props();
  const text = strings.memory;
  const loading = $derived(app.loading);
  let now = $state(Date.now());
  $effect(() => {
    if (!loading) return;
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
  <Notice {folded} {onfold} brief={share === null ? `${Math.floor(passed / 1000)} s` : `${Math.floor(share * 100)}%`} {share} sign="flash" label={text.loading(loading.name)}>
    {#snippet words()}<span aria-live="polite">{text.isLoading(loading.name)}</span>{/snippet}
    {#snippet more()}
      <Progress value={share} label={text.loading(loading.name)} high={4} moves={false} />
      <div class="under"><p class="muted">{text.passed(Math.floor(passed / 1000), loading.usual ? seconds(loading.usual) : 0)}</p><button type="button" onclick={() => app.unload()}>{text.stop}</button></div>
    {/snippet}
  </Notice>
{/if}

<style>
  .under { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .under button { flex: none; min-height: 28px; padding: 0 12px; font-size: 13px; }
</style>
