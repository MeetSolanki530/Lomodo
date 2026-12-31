<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { progressOf } from '../lib/coming.ts';
  import { gigabytes } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Notice from './Notice.svelte';
  import Progress from './Progress.svelte';

  /** Models on their way, on every page. The page of the downloads shows the same by itself. */
  let { app, folded, onfold }: { app: App; folded: boolean; onfold: (now: boolean) => void } = $props();
  const text = strings.downloads;
  /** Put away by the person. The download goes on. */
  let hidden = $state<string[]>([]);
  const percent = (d: { done: number; total: number }) => d.done / Math.max(1, d.total);
  const all = $derived(app.downloads.filter((d) => (d.state === 'downloading' || d.state === 'checking') && !hidden.includes(d.id)));
</script>

{#each all.slice(0, 2) as one (one.id)}
  <Notice {folded} {onfold} brief="{Math.floor(percent(one) * 100)}%" share={percent(one)} sign="downloads" label={text.card(one.name)} onclose={() => (hidden = [...hidden, one.id])}>
    {#snippet words()}<button class="plain name" title={text.show} onclick={() => (app.screen = 'history')} data-content>{one.name}</button>{/snippet}
    {#snippet more()}
      <Progress value={one.done} max={one.total} label={one.name} moves={one.speed > 0} high={4} />
      <div class="under"><p class="muted">{text.amount(gigabytes(one.done), gigabytes(one.total))}<br />{progressOf(one)}</p><button onclick={() => app.attempt(() => app.backend.cancelDownload(one.id))}>{text.cancel}</button></div>
    {/snippet}
  </Notice>
{/each}

<style>
  .name { max-width: 100%; min-height: 0; padding: 0; border: 0; overflow: hidden; text-overflow: ellipsis; text-align: left; }
  .under { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .under button { flex: none; min-height: 28px; padding: 0 12px; font-size: 13px; }
</style>
