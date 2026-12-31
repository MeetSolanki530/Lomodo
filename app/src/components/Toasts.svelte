<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Notice from './Notice.svelte';

  /** What has just happened, in the lower right corner of every page. Errors stay longer, and offer to load the model again. */
  let { app }: { app: App } = $props();
  const { toasts } = $derived(app);
  const failed = $derived(app.status?.state === 'failed');
  /** Why a model failed was read, or stood there long enough. */
  let done = $state(false);
  $effect(() => { if (!failed) done = false; });
  const problem = $derived(app.problem || (failed && !done ? app.status!.error : ''));
  const last = $derived(failed ? app.models.find((m) => m.id === app.lastModel) : undefined);
  function dismiss() { if (app.problem) app.problem = ''; else done = true; }
  let held = $state(false);
  const some = $derived(Boolean(problem) || toasts.list.length > 0);
  $effect(() => { if (!some) held = false; });
  $effect(() => toasts.hold(held));
  $effect(() => { if (!problem || held) return; const timer = setTimeout(dismiss, 8000); return () => clearTimeout(timer); });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (moving over them only keeps them there) -->
<div class="toasts" onpointermove={() => (held = true)} onpointerleave={() => (held = false)} onfocusin={() => (held = true)} onfocusout={() => (held = false)}>
  <div class="list" aria-live="polite">
    {#each toasts.list as { id, text, tone } (id)}
      <Notice {tone} sign={tone === 'error' ? 'warning' : tone === 'plain' ? 'check' : 'flash'} onclose={() => toasts.drop(id)}>{#snippet words()}<span data-content>{text}</span>{/snippet}</Notice>
    {/each}
  </div>
  {#if problem}
    <Notice tone="error" sign="warning" onclose={dismiss}>
      {#snippet words()}{problem}{/snippet}
      {#snippet actions()}{#if last && !app.loading}<button onclick={() => { app.problem = ''; done = true; void app.load(last.id); }}>{strings.memory.again}</button>{/if}{/snippet}
    </Notice>
  {/if}
</div>

<style>
  .toasts { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; width: 100%; pointer-events: none; }
  .toasts:not(:has(:global(.toast))) { display: none; }
  .list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .list:empty { display: none; }
</style>
