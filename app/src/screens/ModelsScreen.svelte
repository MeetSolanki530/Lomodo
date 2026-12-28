<script lang="ts">
  import FitBar from '../components/FitBar.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Repo, RepoFiles } from '../lib/backend/types.ts';
  import { count, fitOf, gigabytes } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.models;
  const kinds = ['chat', 'images', 'speech', 'omni', 'embeddings', 'decisions'] as const;
  const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));
  let repos = $state<Repo[]>([]);
  let searching = $state(true);
  let searchError = $state('');
  let repo = $state<Repo | null>(null);
  let details = $state<RepoFiles | null>(null);
  let detailsError = $state('');
  let path = $state('');
  let withHelper = $state(true);

  const status = $derived(app.status);
  const gpu = $derived(status?.memoryTotal ?? 0);
  const ram = $derived(status?.ramTotal ?? 0);
  const extra = $derived(withHelper || details?.transcribes ? (details?.helper?.bytes ?? 0) : 0);
  // Files far above this PC's memory would make every useful bar tiny.
  const scale = $derived(Math.max(gpu * 2, ...(details?.files ?? []).map((f) => f.bytes + extra).filter((b) => fitOf(b, gpu, ram) !== 'none')) || 1);
  const file = $derived(details?.files.find((f) => f.path === path));
  const fit = $derived(file ? fitOf(file.bytes + extra, gpu, ram) : null);
  const download = $derived(repo && app.downloads.find((d) => d.id === `${repo!.id}/${path}`));

  $effect(() => {
    const wanted = app.query;
    const kind = app.kind;
    let current = true;
    searching = true;
    const timer = setTimeout(async () => {
      try {
        const found = await app.backend.search(wanted, kind || undefined);
        if (current) { repos = found; searchError = ''; }
      } catch (error) {
        if (current) { repos = []; searchError = reason(error); }
      } finally {
        if (current) searching = false;
      }
    }, wanted ? 300 : 0);
    return () => { current = false; clearTimeout(timer); };
  });

  async function openRepo(chosen: Repo) {
    const { id } = chosen;
    repo = chosen;
    details = null;
    detailsError = '';
    try {
      const found = await app.backend.repoFiles(id);
      if (repo?.id !== id) return;
      details = found;
      // Start with the largest file that fits the GPU: the best answers at full speed.
      const visual = found.helper?.bytes ?? 0;
      // When none fits, very small files answer badly, so take the usual middle size.
      const runs = found.files.filter((f) => !gpu || fitOf(f.bytes + visual, gpu, ram) !== 'none');
      path = (runs.filter((f) => gpu && fitOf(f.bytes + visual, gpu, ram) === 'gpu').at(-1) ?? runs.find((f) => f.quant === 'Q4_K_M') ?? runs[0])?.path ?? '';
    } catch (error) {
      if (repo?.id === id) detailsError = reason(error);
    }
  }
</script>

<div class="list scroll">
  <div class="find">
    <input type="search" bind:value={app.query} aria-label={text.search} placeholder={text.search} />
    <select bind:value={app.kind} aria-label={text.kind}>
      <option value="">{text.kinds.all}</option>
      {#each kinds as name}<option value={name}>{text.kinds[name]}</option>{/each}
    </select>
  </div>
  <h2 class="second">{app.query.trim() ? text.results : text.online}</h2>
  {#if searchError}<p class="error note" role="alert">{searchError}</p>
  {:else if searching && !repos.length}<p class="muted note" role="status">{text.searching}</p>
  {:else if !repos.length}<p class="muted note">{text.none}</p>{/if}
  <ul data-content aria-busy={searching}>
    {#each repos as item (item.id)}
      <li><button class="plain row" aria-pressed={repo?.id === item.id} onclick={() => openRepo(item)}>
        <span class="name">{item.name}</span><span class="side">{item.publisher}</span>
      </button></li>
    {/each}
  </ul>
</div>

<section class="scroll"><div class="detail">
  {#if repo}
    <h1 data-content>{repo.name}</h1>
    <p class="muted" data-content>{repo.publisher}{repo.downloads ? `, ${text.downloads(count(repo.downloads))}` : ''}</p>
    {#if detailsError}<p class="error" role="alert">{detailsError}</p>
    {:else if details && !details.files.length}<p>{text.noFiles}</p>
    {:else if details}
      <fieldset>
        <legend>{text.versions}</legend>
        {#if gpu}
          <div class="key">
            <span><i class="gpu"></i>{text.onGpu}</span><span><i class="spill"></i>{text.onCpu}</span>
          </div>
        {/if}
        <div data-content style:--wide={`${Math.max(...details.files.map((f) => f.quant.length))}ch`}>
          {#each details.files as option (option.path)}
            <label class="option">
              <input type="radio" bind:group={path} value={option.path} disabled={gpu > 0 && fitOf(option.bytes + extra, gpu, ram) === 'none'} />
              <span class="quant">{option.quant}</span>
              <span class="bytes">{gigabytes(option.bytes)} GB</span>
              {#if gpu}<FitBar bytes={option.bytes + extra} {gpu} {scale} />{/if}
            </label>
          {/each}
        </div>
      </fieldset>
      {#if details.helper && !details.transcribes}<label class="vision"><input type="checkbox" bind:checked={withHelper} />{text.helper(details.helper, gigabytes(details.helper.bytes))}</label>{/if}
      {#if details.transcribes && !details.helper}<p class="muted hint">{text.whisper}</p>{/if}
      <div class="actions">
        {#if download?.state === 'downloading' || download?.state === 'checking'}<button onclick={() => (app.screen = 'downloads')}>{text.show}</button>
        {:else}<button class="primary" disabled={!file || (gpu > 0 && fit === 'none')} onclick={() => app.download(repo!.id, path, withHelper)}>{text.download}</button>{/if}
        {#if fit && gpu}<p class="muted">{text.fit[fit]}</p>{/if}
      </div>
    {:else}<p class="muted" role="status">{text.loading}</p>{/if}
  {:else}<p class="muted">{text.pick}</p>{/if}
</div></section>

<style>
  .list { width: 380px; flex: none; background: var(--ground); padding: 12px 10px 20px; }
  .second { padding: 14px 10px 6px; }
  .note { padding: 4px 10px; }
  .find { padding: 4px 0 0; display: flex; flex-wrap: wrap; gap: 8px; }
  .find input { flex: 1 1 180px; min-width: 0; }
  .find select { flex: 0 1 auto; }
  ul { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: baseline; gap: 12px; width: 100%; min-height: 34px; padding: 5px 10px; text-align: left; }
  .row[aria-pressed='true'], .row[aria-pressed='true']:hover:not(:disabled) { background: var(--selected); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .side { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  section { flex: 1; min-width: 0; padding: 24px 32px; }
  .detail { max-width: 720px; margin: 0 auto; }
  h1 { overflow-wrap: anywhere; }
  .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; margin-top: 18px; }
  .hint { margin-top: 12px; }
  fieldset { margin-top: 24px; }
  legend { font-weight: 650; padding: 0; float: left; }
  .key { display: flex; justify-content: flex-end; gap: 16px; font-size: 13px; color: var(--muted); margin-bottom: 10px; }
  .key + div { clear: both; }
  .key i { display: inline-block; width: 12px; height: 8px; margin-right: 6px; }
  i.gpu { background: var(--gpu); }
  i.spill { background: var(--spill); }
  .option { display: grid !important; grid-template-columns: 17px max(104px, var(--wide)) 72px minmax(60px, 1fr); gap: 12px; padding: 7px 8px; margin: 0 -8px; border-radius: 5px; }
  .option:hover { background: var(--ground); }
  .option:has(:checked) { background: var(--selected); }
  .option:has(:disabled) { opacity: 0.55; cursor: default; }
  .bytes { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .vision { margin-top: 14px; }
  @media (max-width: 900px) { .list { width: 270px; } section { padding: 20px; } }
</style>
