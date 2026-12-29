<script lang="ts">
  import { pairsFrom, pairsText, valuesFor } from '../../lib/agents/config.ts';
  import type { HttpTool } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  let { tool, onsave, oncancel }: { tool?: HttpTool; onsave: (tool: HttpTool) => Promise<void>; oncancel: () => void } = $props();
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

<form onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <label>{text.requestName}<input class="mono" spellcheck="false" placeholder="find_parcel" bind:value={draft.name} /></label>
  <label>{text.requestAbout}<input placeholder={text.requestAboutHint} bind:value={draft.description} /></label>
  <label>{text.method}<select bind:value={draft.method}>{#each ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as method}<option>{method}</option>{/each}</select></label>
  <label>{text.address}<input class="mono" spellcheck="false" placeholder={text.addressHint} value={draft.url} oninput={(e) => { const url = e.currentTarget.value; draft.values = valuesFor(url, draft.values, draft.url); draft.url = url; }} /></label>
  <fieldset><legend>{text.values}</legend>
    {#each draft.values as value, i}
      <div class="value">
        <input class="mono" aria-label={text.valueName} placeholder={text.valueName} bind:value={value.name} />
        <select aria-label={text.valueType} bind:value={value.type}>{#each ['string', 'number', 'boolean'] as const as type}<option value={type}>{text.types[type]}</option>{/each}</select>
        <button type="button" class="plain icon" aria-label={text.removeValue(value.name)} title={text.removeValue(value.name)} onclick={() => draft.values.splice(i, 1)}><Icon name="close" /></button>
        <input class="about" aria-label={text.valueAbout} placeholder={text.valueAbout} bind:value={value.about} />
        <label class="check"><input type="checkbox" bind:checked={value.required} />{text.required}</label>
      </div>
    {/each}
    <button type="button" class="plain add" onclick={() => draft.values.push({ name: '', type: 'string', about: '', required: false })}>{text.addValue}</button>
  </fieldset>
  <label>{text.headers}<textarea class="scroll mono" rows="2" spellcheck="false" placeholder={text.headersHint} bind:value={headers}></textarea></label>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
  <div class="buttons"><button class="primary">{text.save}</button><button type="button" onclick={oncancel}>{text.cancel}</button></div>
</form>

<style>
  .value { display: grid; grid-template-columns: 1fr 104px 32px; align-items: center; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .value input:not([type='checkbox']) { width: 100%; min-width: 0; }
  .value .about { grid-column: 1; }
  .value .check { grid-column: 2 / 4; }
  .add { margin: 4px 0 0 -10px; padding: 0 10px; border: 0; color: var(--action); }
</style>
