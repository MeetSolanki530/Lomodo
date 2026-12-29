<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';

  /** A model on its way into the memory: its name, a bar that moves, and the time. */
  let { app, slim = false }: { app: App; slim?: boolean } = $props();
  const text = strings.memory;
  const loading = $derived(app.loading);
  let now = $state(Date.now());
  $effect(() => {
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 200);
    return () => clearInterval(timer);
  });
  const passed = $derived(loading ? Math.max(0, now - loading.began) : 0);
  /** From the last time on this PC. It never looks finished before it is. */
  const share = $derived(loading?.usual ? Math.min(95, (passed / loading.usual) * 100) : null);
  const seconds = (ms: number) => Math.max(1, Math.round(ms / 1000));
</script>

{#snippet bar()}<div class={['bar', { slim, open: share === null }]} role="progressbar" aria-label={text.loading(loading!.name)} aria-valuemin="0" aria-valuemax="100" aria-valuenow={share === null ? undefined : Math.round(share)}><span style:width={share === null ? undefined : `${share}%`}></span></div>{/snippet}

{#if loading}
  {#if slim}{@render bar()}
  {:else}
    <div class="loading">
      <h1 aria-live="polite">{text.isLoading(loading.name)}</h1>
      {@render bar()}
      <p class="muted"><span>{text.passed(Math.floor(passed / 1000), loading.usual ? seconds(loading.usual) : 0)}</span><button class="plain" onclick={() => app.unload()}>{text.stop}</button></p>
    </div>
  {/if}
{/if}

<style>
  .loading { width: min(440px, 100%); margin: 0 auto; text-align: center; }
  h1 { overflow-wrap: anywhere; }
  .bar { position: relative; height: 6px; margin-top: 18px; border-radius: 3px; overflow: hidden; background: var(--selected); }
  .bar span { display: block; height: 100%; border-radius: 3px; background: var(--action); transition: width 250ms linear; }
  /* How long it takes is not known yet. */
  .bar.open span { width: 32%; animation: pass 1.3s ease-in-out infinite alternate; }
  .bar.slim { position: absolute; inset: auto 0 0; height: 3px; margin: 0; border-radius: 0; background: none; }
  p { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin-top: 8px; font-variant-numeric: tabular-nums; }
  p button { margin-right: -14px; }
  @keyframes pass { from { transform: translateX(0); } to { transform: translateX(212%); } }
</style>
