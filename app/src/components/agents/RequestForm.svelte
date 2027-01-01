<script lang="ts">
  import { pairsFrom, pairsText, valuesFor } from '../../lib/agents/config.ts';
  import type { HttpTool } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  let { tool, onsave }: { tool?: HttpTool; onsave: (tool: HttpTool) => Promise<void> } = $props();
  const text = strings.agents;
  // svelte-ignore state_referenced_locally
  let draft = $state<HttpTool>(tool ? $state.snapshot(tool) as HttpTool : { id: crypto.randomUUID(), name: '', description: '', method: 'GET', url: '', headers: {}, values: [] });
  let headers = $state(pairsText(draft.headers, ': '));
  let failure = $state('');
  async function save() {
    failure = '';
    try { await onsave({ ...$state.snapshot(draft) as HttpTool, name: draft.name.trim(), url: draft.url.trim(), headers: pairsFrom(headers) }); } catch (error) { failure = (error as Error).message; }
  }
</script>

<form id="tool-form" oninput={() => (failure = '')} onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <label>{text.requestName}<input class="mono" spellcheck="false" placeholder="find_parcel" bind:value={draft.name} /></label>
  <label>{text.requestAbout}<input placeholder={text.requestAboutHint} bind:value={draft.description} /></label>
  <div class="to">
    <label>{text.method}<select bind:value={draft.method}>{#each ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as method}<option>{method}</option>{/each}</select></label>
    <label>{text.address}<input class="mono" spellcheck="false" placeholder={text.addressHint} value={draft.url} oninput={(e) => { const url = e.currentTarget.value; draft.values = valuesFor(url, draft.values, draft.url); draft.url = url; }} /></label>
  </div>
  <div class="half" role="group" aria-labelledby="tool-values">
    <div class="bar"><span id="tool-values">{text.values}</span><button type="button" class="plain add" onclick={() => draft.values.push({ name: '', type: 'string', about: '', required: false })}>{text.addValue}</button></div>
    <div class="values scroll">
      {#each draft.values as value, i}
        <div class="value">
          <input class="mono" aria-label={text.valueName} placeholder={text.valueName} bind:value={value.name} />
          <select aria-label={text.valueType} bind:value={value.type}>{#each ['string', 'number', 'boolean'] as const as type}<option value={type}>{text.types[type]}</option>{/each}</select>
          <button type="button" class="plain icon" aria-label={text.removeValue(value.name)} title={text.removeValue(value.name)} onclick={() => draft.values.splice(i, 1)}><Icon name="close" /></button>
          <input class="about" aria-label={text.valueAbout} placeholder={text.valueAbout} bind:value={value.about} />
          <label class="check"><input type="checkbox" bind:checked={value.required} />{text.required}</label>
        </div>
      {:else}<p class="muted">{text.valuesHint}</p>{/each}
    </div>
  </div>
  <div class="half">
    <div class="bar"><label for="tool-headers">{text.headers}</label></div>
    <textarea id="tool-headers" class="scroll mono" spellcheck="false" placeholder={text.headersHint} bind:value={headers}></textarea>
  </div>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
</form>

<style>
  form { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: auto auto minmax(0, 1fr) auto; gap: 12px 20px; }
  .to { grid-column: 1 / -1; display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 10px; }
  .half { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 5px; }
  .bar { display: flex; align-items: center; justify-content: space-between; min-height: 32px; font-size: 13px; color: var(--muted); }
  .values { flex: 1; min-height: 0; padding: 4px 10px; border: 1px solid var(--line-strong); border-radius: 4px; }
  .values p { margin: 6px 0; font-size: 13px; }
  textarea { flex: 1; min-height: 0; max-height: none; field-sizing: fixed; resize: none; font-family: var(--mono); font-size: 13px !important; }
  .value { display: grid; grid-template-columns: minmax(0, 1fr) 104px 32px; align-items: center; gap: 6px; padding: 8px 0; }
  .value + .value { border-top: 1px solid var(--line); }
  .value input:not([type='checkbox']) { width: 100%; min-width: 0; }
  .value .about { grid-column: 1; }
  .value .check { grid-column: 2 / 4; }
  .add { margin-right: -10px; padding: 0 10px; border: 0; color: var(--action); }
  .error { grid-column: 1 / -1; margin: 0; }
  @media (max-width: 760px) { form { display: flex; flex-direction: column; } .half { min-height: 180px; } }
</style>
