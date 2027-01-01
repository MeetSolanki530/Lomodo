<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import ImageDetails from '../components/ImageDetails.svelte';
  import ModelDetails from '../components/ModelDetails.svelte';
  import Sign from '../components/Sign.svelte';
  import Suggest from '../components/Suggest.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { ImageModel, Model } from '../lib/backend/types.ts';
  import { size } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import { SUGGESTED } from '../lib/suggested.ts';

  let { app }: { app: App } = $props();
  const text = strings.downloads;
  type Column = 'name' | 'use' | 'quant' | 'bytes';
  const columns: Column[] = ['name', 'use', 'quant', 'bytes'];

  /** What is on its way stands on the page Downloads, and only a finished one is a model. */
  const unfinished = $derived(app.downloads.filter((d) => d.state !== 'done'));
  const fresh = $derived(app.downloads.filter((d) => d.state === 'done').map((d) => d.modelId));
  const loaded = $derived(app.status?.modelId ?? null);

  const useOf = (m: Model) => {
    const { uses } = text;
    if (m.embeds) return uses.embed;
    if (m.transcribes) return uses.transcribe;
    if (m.reads) return uses.read;
    return [m.decides ? uses.decide : uses.chat, ...(m.vision ? [uses.images] : []), ...(m.audioIn ? [uses.sound] : []), ...(m.audioOut ? [uses.voice] : [])].join(', ');
  };
  /** Until a column is chosen, what was just downloaded comes first. */
  let sorted = $state<{ by: Column; down: boolean } | null>(null);
  /** Image models stand in the same list. They are not loaded by hand, but opened on their page. */
  interface Row { id: string; name: string; use: string; quant: string; bytes: number; model?: Model; image?: ImageModel }
  const rows = $derived([...app.models.map((m): Row => ({ id: m.id, name: m.name, use: useOf(m), quant: m.quant, bytes: m.bytes, model: m })), ...app.imageModels.map((m): Row => ({ id: m.id, name: m.name, use: text.uses.draw, quant: m.family, bytes: m.bytes, image: m }))]);
  const models = $derived([...rows].sort((a, b) => {
    if (!sorted) return Number(fresh.includes(b.id)) - Number(fresh.includes(a.id));
    const { by, down } = sorted;
    const order = by === 'bytes' ? a.bytes - b.bytes : a[by] === b[by] ? 0 : a[by].localeCompare(b[by]);
    return (down ? -order : order) || a.name.localeCompare(b.name);
  }));
  /** The biggest first is what helps when the disk is full. */
  const sort = (by: Column) => (sorted = { by, down: sorted?.by === by ? !sorted.down : by === 'bytes' });

  let chosen = $state('');
  const selected = $derived(rows.find((m) => m.id === chosen));
  const choose = (id: string) => (chosen = chosen === id ? '' : id);

  /** Good ones to begin with, without those that are on their way. */
  const first = $derived((['small', 'qwen', 'omni'] as const).filter((id) => !unfinished.some((d) => d.repo === SUGGESTED[id].repo)));
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) chosen = ''; }} />
<div class="page">
  <header>
    <h1>{rows.length ? text.local(rows.length, size(rows.reduce((sum, m) => sum + m.bytes, 0))) : text.none}</h1>
    <button class="plain" onclick={() => app.attempt(() => app.backend.openFolder())}>{text.folder}</button>
    <button class={{ primary: !rows.length }} onclick={() => (app.screen = 'models')}>{text.find}</button>
  </header>
  <div class="work">
    <section class="scroll">
      {#if models.length}
        <table>
          <thead><tr>
            {#each columns as column (column)}
              <th class={column} aria-sort={sorted?.by === column ? (sorted.down ? 'descending' : 'ascending') : undefined}>
                <button class="plain" onclick={() => sort(column)}>{text.columns[column]}{#if sorted?.by === column}<Icon name={sorted.down ? 'falling' : 'rising'} />{/if}</button>
              </th>
            {/each}
            <td></td>
          </tr></thead>
          <tbody data-content>
            {#each models as row (row.id)}
              {const model = $derived(row.model ?? { id: row.id, name: row.name, reads: false })}
              {const used = $derived(loaded === model.id)}
              {const draws = $derived(row.image !== undefined && app.drawing.loaded?.id === model.id)}
              {const reads = $derived(app.reader?.id === model.id)}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the button with the name does the same) -->
              <tr class={{ selected: selected?.id === model.id }} onclick={() => choose(model.id)}>
                <td class="name"><button class="plain" aria-expanded={selected?.id === model.id} onclick={(e) => { e.stopPropagation(); choose(model.id); }}>{model.name}</button>{#if used || reads || draws}<span class="used">{used && app.status?.state === 'loading' ? text.loading : text.inUse}</span>{/if}{#if app.settings?.startModel === model.id}<span class="muted starts">{text.starts}</span>{/if}</td>
                <td class="use">{row.use}{row.image?.missing ? `, ${strings.images.part}` : ''}</td>
                <td class="quant">{row.quant}</td>
                <td class="bytes">{size(row.bytes)}</td>
                <td class="action">
                  {#if draws}<button class="plain" aria-label={`${text.unload}: ${model.name}`} disabled={app.drawing.making !== null} onclick={(e) => { e.stopPropagation(); app.drawing.unload(); }}>{text.unload}</button>{/if}
                  {#if row.image}<button class="plain" aria-label={`${text.open}: ${model.name}`} disabled={row.image.missing > 0} onclick={(e) => { e.stopPropagation(); app.drawWith(model.id); }}>{text.open}</button>
                  {:else if used}<button class="plain" aria-label={`${text.unload}: ${model.name}`} onclick={(e) => { e.stopPropagation(); app.unload(); }}>{text.unload}</button>
                  {:else if reads}<button class="plain" aria-label={`${text.unload}: ${model.name}`} onclick={(e) => { e.stopPropagation(); void app.stopVoice(); }}>{text.unload}</button>
                  {:else if model.reads}<button class="plain" aria-label={`${text.load}: ${model.name}`} onclick={(e) => { e.stopPropagation(); void app.loadVoice(model.id); }}>{text.load}</button>
                  {:else}<button class="plain" aria-label={`${text.load}: ${model.name}`} disabled={app.status?.state === 'loading'} onclick={(e) => { e.stopPropagation(); app.use(model.id); }}>{text.load}</button>{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      {:else if app.status && first.length}
        <div class="centre begin"><Sign of="downloads" size={44} /><h2>{text.begin}</h2>{#key first.length}<div class="some"><Suggest {app} ids={first} /></div>{/key}</div>
      {/if}
    </section>
    {#if selected}{#key selected.id}{#if selected.model}<ModelDetails {app} model={selected.model} onclose={() => (chosen = '')} />{:else if selected.image}<ImageDetails {app} model={selected.image} onclose={() => (chosen = '')} />{/if}{/key}{/if}
  </div>
</div>

<style>
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; }
  .work { flex: 1; min-height: 0; display: flex; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .begin h2 { font-size: 24px; font-weight: 600; }
  .some { width: min(920px, 100%); }


  table { width: 100%; border-collapse: collapse; }
  th { position: sticky; top: 0; z-index: 1; padding: 4px 0; background: var(--surface); box-shadow: inset 0 -1px var(--line); text-align: left; font-weight: 400; }
  thead td { position: sticky; top: 0; background: var(--surface); box-shadow: inset 0 -1px var(--line); }
  th button { display: inline-flex; align-items: center; gap: 4px; min-height: 28px; padding: 0 10px; border: 0; font-size: 13px; color: var(--muted); }
  :is(th, td).name { padding-left: 10px; }
  tbody td { height: 40px; padding: 0 10px; border-bottom: 1px solid var(--line); }
  tbody tr { cursor: default; }
  tbody tr:hover { background: var(--ground); }
  tbody tr.selected { background: var(--selected); }
  td.name button { max-width: 100%; padding: 0 10px; border: 0; font-weight: 600; text-align: left; white-space: normal; overflow-wrap: anywhere; }
  td.name button:hover:not(:disabled) { background: none; }
  .starts { margin-left: 8px; font-size: 13px; white-space: nowrap; }
  .used { color: var(--action); font-size: 13px; white-space: nowrap; }
  .use, .quant, .bytes { white-space: nowrap; }
  td:is(.use, .quant) { color: var(--muted); }
  .bytes { text-align: right; font-variant-numeric: tabular-nums; }
  .action { width: 1px; text-align: right; }
  .action button { min-height: 28px; padding: 0 10px; border: 0; color: var(--action); }
  tr.selected .action button:hover:not(:disabled) { background: var(--panel); }

  @container (max-width: 860px) { .quant { display: none; } }
  @container (max-width: 700px) {
    .work { flex-direction: column; }
    .work > :global(aside) { width: 100%; max-height: 48%; border-left: 0; border-top: 1px solid var(--line); }
  }
</style>
