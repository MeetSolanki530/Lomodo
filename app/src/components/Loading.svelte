<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Mark from './Mark.svelte';
  import Progress from './Progress.svelte';

  /** A model on its way into the memory: the sign fills, a bar, and the time. */
  let { app, slim = false }: { app: App; slim?: boolean } = $props();
  const text = strings.memory;
  const loading = $derived(app.loading);
  let now = $state(Date.now());
  // Twice a second is enough: the movement in between is done by the graphics card.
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
  {#if slim}<div class="slim"><Progress value={share} label={text.loading(loading.name)} high={3} moves={false} /></div>
  {:else}
    <div class="loading">
      <Mark size={72} does="loads" {share} />
      <h1 aria-live="polite">{text.isLoading(loading.name)}</h1>
      <Progress value={share} label={text.loading(loading.name)} />
      <p class="muted"><span>{text.passed(Math.floor(passed / 1000), loading.usual ? seconds(loading.usual) : 0)}</span><button class="plain" onclick={() => app.unload()}>{text.stop}</button></p>
    </div>
  {/if}
{/if}

<style>
  .loading { width: min(440px, 100%); margin: 0 auto; text-align: center; animation: appear 220ms ease-out; }
  h1 { margin: 22px 0 18px; overflow-wrap: anywhere; }
  .slim { position: absolute; inset: auto 0 0; }
  p { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin-top: 8px; font-variant-numeric: tabular-nums; }
  p button { margin-right: -14px; }
  @keyframes appear { from { opacity: 0; transform: translateY(6px); } }
</style>
