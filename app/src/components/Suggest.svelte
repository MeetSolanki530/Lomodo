<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { fitOf, size } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import { SUGGESTED, type Suggested, firstFile } from '../lib/suggested.ts';
  import FitTag from './FitTag.svelte';
  import Progress from './Progress.svelte';
  import VoiceTag from './VoiceTag.svelte';

  /** A few models that fit this page, each with its size and a button. The size is chosen for this PC. */
  let { app, ids, voices = false, onoffline }: { app: App; ids: readonly Suggested[]; /** Tells whose voice answers in a call. */ voices?: boolean; onoffline?: () => void } = $props();
  const text = strings.suggest;
  const wordsOf = (id: Suggested) => text.models[id]!;
  let found = $state.raw<Partial<Record<Suggested, { path: string; bytes: number }>>>({});
  let offline = $state(false);
  const gpu = $derived(app.status?.memoryTotal ?? 0);
  const ram = $derived(app.status?.ramTotal ?? 0);
  let asked = false;
  $effect(() => {
    // The size depends on the memory of this PC, so that must be known.
    if (asked || !ram) return;
    asked = true;
    for (const id of ids) {
      const { repo, file: name } = SUGGESTED[id] as { repo: string; file?: string };
      void app.backend.repoFiles(repo).then((all) => {
        const file = firstFile(all, gpu, ram, name);
        if (file) found = { ...found, [id]: { path: file.path, bytes: file.bytes + (all.helper?.bytes ?? 0) } };
      }, () => { offline = true; onoffline?.(); });
    }
  });
  const own = (repo: string, name?: string) => app.models.some((m) => (name ? m.id === `${repo.split('/')[1]}/${name.split('/').at(-1)}` : m.id.startsWith(`${repo.split('/')[1]}/`)));
  const coming = (repo: string, name?: string) => app.downloads.find((d) => d.repo === repo && (!name || d.file === name) && d.state !== 'done');
</script>

<ul>
  {#each ids as id (id)}
    {const one = $derived(SUGGESTED[id] as { repo: string; file?: string; speaks?: boolean })}
    {const file = $derived(found[id])}
    {const load = $derived(coming(one.repo, one.file))}
    <li data-content>
      <span class="what">{wordsOf(id)[0]}</span><span class="muted">{wordsOf(id)[1]}{#if wordsOf(id)[2]}<br />{wordsOf(id)[2]}{/if}</span>
      <span class="muted size" data-content>{#if file}<FitTag fit={fitOf(file.bytes, gpu, ram)} />{/if}{#if voices && one.speaks !== undefined}<VoiceTag own={one.speaks} />{/if}{#if file}{size(file.bytes)}{/if}</span>
      <div class="get">
        {#if own(one.repo, one.file)}<span>{text.here}</span>
        {:else if load?.state === 'failed'}<span class="error">{load.error}</span><button type="button" onclick={() => app.attempt(() => app.backend.download(one.repo, load.file, true))}>{text.again}</button>
        {:else if load}<Progress value={load.done} max={load.total} label={wordsOf(id)[0]} moves={load.speed > 0} high={4} /><span class="muted amount">{Math.floor((100 * load.done) / Math.max(1, load.total))}%</span>
        {:else}<button type="button" aria-label={text.getOne(wordsOf(id)[0])} disabled={!file} onclick={() => app.attempt(() => app.backend.download(one.repo, file!.path, true))}>{text.get}</button>{/if}
      </div>
    </li>
  {/each}
</ul>
{#if offline && !onoffline}<p class="muted off">{text.offline}</p>{/if}

<style>
  /* Side by side where there is room, below each other where there is not. */
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 390px), 1fr)); column-gap: 36px; list-style: none; width: 100%; margin: 0; padding: 0; text-align: left; }
  /* Cards side by side share their three lines, so that name, words, size and button stand at the same height. */
  li { display: grid; grid-row: span 3; grid-template-rows: subgrid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 20px; padding: 14px 0; border-top: 1px solid var(--line); }
  li > span { grid-column: 1; }
  .what { font-weight: 600; }
  .muted { font-size: 14px; }
  .size { display: flex; align-items: center; gap: 8px; min-height: 24px; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .get { grid-column: 2; grid-row: 1 / span 3; align-self: center; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; min-width: 110px; max-width: 220px; }
  .get > :global(.bar) { width: 130px; }
  .amount { font-variant-numeric: tabular-nums; }
  .off { margin-top: 12px; }
</style>
