<script lang="ts">
  import ImageFinder from '../components/ImageFinder.svelte';
  import ModelSizes from '../components/ModelSizes.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Repo } from '../lib/backend/types.ts';
  import { count, date, fitOf, roughBytes } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.models;
  const kinds = ['chat', 'images', 'speech', 'voices', 'omni', 'embeddings', 'decisions', 'draw'] as const;
  let repos = $state<Repo[]>([]);
  let searching = $state(true);
  let problem = $state('');
  let sort = $state<'downloads' | 'updated'>('downloads');
  const fits = $derived(app.onlyFits);
  let chosen = $state('');
  const selected = $derived(repos.find((r) => r.id === chosen));
  const choose = (id: string) => (chosen = chosen === id ? '' : id);

  const gpu = $derived(app.status?.memoryTotal ?? 0);
  function runs({ parameters }: Repo) {
    if (!parameters || !app.status) return '';
    const fit = fitOf(roughBytes(parameters), gpu, app.status.ramTotal);
    return text.runs[fit === 'split' && !gpu ? 'cpu' : fit];
  }

  $effect(() => {
    const wanted = app.query;
    const kind = app.kind;
    const how = { sort, fits };
    // Image models have a search of their own.
    if (kind === 'draw') return;
    let current = true;
    searching = true;
    const timer = setTimeout(async () => {
      try {
        const found = await app.backend.search(wanted, kind || undefined, how);
        if (current) { repos = found; problem = ''; }
      } catch (error) {
        if (current) { repos = []; problem = error instanceof Error ? error.message : String(error); }
      } finally {
        if (current) searching = false;
      }
    }, wanted ? 300 : 0);
    return () => { current = false; clearTimeout(timer); };
  });
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) chosen = ''; }} />
<div class="page">
  <header>
    <input type="search" bind:value={app.query} aria-label={text.search} placeholder={text.search} />
    <select bind:value={app.kind} aria-label={text.kind}>
      <option value="">{text.kinds.all}</option>
      {#each kinds as name}<option value={name}>{text.kinds[name]}</option>{/each}
    </select>
    {#if app.kind !== 'draw'}<select bind:value={sort} aria-label={text.order}>
      {#each ['downloads', 'updated'] as const as name}<option value={name}>{text.orders[name]}</option>{/each}
    </select>
    <label><input type="checkbox" bind:checked={app.onlyFits} />{text.fits}</label>{/if}
  </header>
  <div class="work">
    <section class="scroll">
      {#if app.kind === 'draw'}<div class="drawers"><ImageFinder {app} query={app.query} /></div>
      {:else if problem}<p class="error note" role="alert">{problem}</p>
      {:else if searching && !repos.length}<p class="muted note" role="status">{text.searching}</p>
      {:else if !repos.length}<div class="note"><p class="muted">{fits ? text.noneFits : text.none}</p>{#if fits}<button onclick={() => (app.onlyFits = false)}>{text.larger}</button>{/if}</div>
      {:else}
        <table aria-busy={searching}>
          <thead><tr>
            {#each ['name', 'use', 'runs', 'downloads', 'updated'] as const as column (column)}<th class={column}>{text.columns[column]}</th>{/each}
          </tr></thead>
          <tbody data-content>
            {#each repos as item (item.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the button with the name does the same) -->
              <tr class={{ selected: chosen === item.id }} onclick={() => choose(item.id)}>
                <td class="name"><span class="both"><button class="plain" aria-expanded={chosen === item.id} onclick={(e) => { e.stopPropagation(); choose(item.id); }}>{item.name}</button><span class="publisher">{item.publisher}</span></span></td>
                <td class="use">{item.kind ? text.kinds[item.kind] : ''}</td>
                <td class="runs">{runs(item)}</td>
                <td class="downloads">{item.downloads ? count(item.downloads) : ''}</td>
                <td class="updated">{item.updated ? date(item.updated) : ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}
    </section>
    {#if selected}{#key selected.id}<ModelSizes {app} repo={selected} onclose={() => (chosen = '')} />{/key}{/if}
  </div>
</div>

<style>
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; }
  header { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; min-height: 56px; padding: 10px 20px; border-bottom: 1px solid var(--line); }
  header input[type='search'] { flex: 1 1 220px; min-width: 0; }
  header label:not(:first-child) { margin-left: 6px; }
  :is(th, td):last-child { padding-right: 20px; }
  .work { flex: 1; min-height: 0; display: flex; }
  section { flex: 1; min-width: 0; }
  .note { padding: 20px; }
  .drawers { padding: 8px 20px 20px 12px; }
  .note button { margin-top: 12px; }

  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  [aria-busy='true'] tbody { opacity: 0.6; }
  th { position: sticky; top: 0; z-index: 1; height: 36px; padding: 0 10px; background: var(--surface); box-shadow: inset 0 -1px var(--line); text-align: left; font-size: 13px; font-weight: 400; color: var(--muted); white-space: nowrap; }
  th.use { width: 150px; }
  th.runs { width: 124px; }
  th.downloads { width: 116px; }
  th.updated { width: 122px; }
  :is(th, td).downloads { text-align: right; font-variant-numeric: tabular-nums; }
  :is(th, td).name { padding-left: 20px; }
  td { height: 40px; padding: 0 10px; border-bottom: 1px solid var(--line); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  tr:hover td { background: var(--ground); }
  tr.selected td { background: var(--selected); }
  td.name button { max-width: 100%; margin-left: -10px; padding: 0 10px; border: 0; font-weight: 600; text-align: left; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
  td.name button:hover:not(:disabled), td.name button:active:not(:disabled) { background: none; }
  .publisher, td:not(.name) { color: var(--muted); }
  /* Only the name of the model is shortened. */
  .both { display: flex; align-items: center; }
  .both button { flex: 0 1 auto; min-width: 60px; }
  .publisher { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }

  /* The details take room from the table, so it shows less. */
  @container (max-width: 1100px) { .work:has(> :global(aside)) :is(.use, .updated) { display: none; } }
  @container (max-width: 860px) { .updated { display: none; } }
  @container (max-width: 700px) {
    .use, .updated { display: none; }
    .work { flex-direction: column; }
    .work > :global(aside) { width: 100%; height: 62%; border-left: 0; border-top: 1px solid var(--line); }
  }
</style>
