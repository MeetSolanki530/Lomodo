<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Download } from '../lib/backend/types.ts';
  import { gigabytes, timeLeft } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.downloads;

  function state(item: Download): string {
    if (item.state !== 'downloading') return text[item.state];
    if (!item.speed) return '';
    const left = timeLeft(item.total - item.done, item.speed)!;
    const time = left.hours ? text.hours(left.hours, left.minutes) : left.minutes > 1 ? text.minutes(left.minutes) : text.soon;
    return `${text.speed((item.speed / 1e6).toFixed(1))}, ${time[0]!.toLowerCase()}${time.slice(1)}`;
  }
</script>

<div class="scroll"><div class="page">
  {#if app.downloads.length}
    <ul data-content>
      {#each app.downloads as item (item.id)}
        <li>
          <div class="top"><h2>{item.name}</h2><span class="amount">{item.state === 'done' ? `${gigabytes(item.total)} GB` : text.amount(gigabytes(item.done), gigabytes(item.total))}</span></div>
          {#if item.state === 'downloading' || item.state === 'checking'}<progress value={item.done} max={item.total} aria-label={item.name}></progress>{/if}
          <div class="under">
            <p class={item.state === 'failed' ? 'error' : 'muted'}>{state(item)}{item.error ? `. ${item.error}` : ''}</p>
            {#if item.state === 'failed'}<button onclick={() => app.download(item.repo, item.file, item.withHelper)}>{text.again}</button>{/if}
            {#if item.state === 'done' && app.status?.modelId !== item.modelId && app.models.some((m) => m.id === item.modelId)}
              <button class="primary" disabled={app.status?.state === 'loading'} onclick={() => app.use(item.modelId)}>{text.load}</button>
            {/if}
            <button class="plain" onclick={() => app.attempt(() => app.backend.cancelDownload(item.id))}>{item.state === 'done' || item.state === 'failed' ? text.clear : text.cancel}</button>
          </div>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">{text.none}</p>
    <button onclick={() => (app.screen = 'models')}>{text.find}</button>
  {/if}
</div></div>

<style>
  .scroll { flex: 1; }
  .page { max-width: 780px; margin: 0 auto; padding: 32px; }
  .page > button { margin-top: 14px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 18px 0 14px; border-bottom: 1px solid var(--line); }
  li:first-child { padding-top: 0; }
  .top { display: flex; align-items: baseline; justify-content: space-between; gap: 24px; }
  h2 { min-width: 0; overflow-wrap: anywhere; }
  .amount { flex: none; font-variant-numeric: tabular-nums; }
  progress { display: block; width: 100%; margin: 12px 0 0; }
  .under { display: flex; align-items: center; gap: 8px; min-height: 32px; margin-top: 8px; }
  .under p { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; }
  @media (max-width: 760px) { .page { padding: 24px 20px; } }
</style>
