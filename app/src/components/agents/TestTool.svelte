<script lang="ts">
  import { fieldsOf, inputFrom } from '../../lib/agents/config.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { ToolResult, ToolUse } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Json from './Json.svelte';

  /** What a tool takes, and a way to use it once without an agent. */
  let { studio, use, folder = '', schema, tries = true }: { studio: Studio; use: ToolUse; folder?: string; schema: Record<string, unknown>; /** False when it cannot run here. Then only what it takes is shown. */ tries?: boolean } = $props();
  const text = strings.agents;
  const values = $derived(fieldsOf(schema));
  let given = $state<Record<string, string>>({});
  let result = $state<ToolResult | null>(null);
  let failure = $state('');
  let busy = $state(false);

  async function test() {
    busy = true;
    failure = '';
    result = null;
    const input = inputFrom(values, given);
    try { result = await studio.app.backend.tryTool($state.snapshot(use) as ToolUse, input, folder); } catch (error) { failure = (error as Error).message; }
    busy = false;
  }
</script>

<form onsubmit={(e) => { e.preventDefault(); void test(); }}>
  <h3>{text.takes}</h3>
  {#each values as value (value.name)}
    <div class="field">
      {#snippet name()}<span><code data-content>{value.name}</code>{' '}{value.required ? text.required : text.optional}</span>{/snippet}
      {#if tries}<label>{@render name()}{#if value.type === 'boolean'}<select bind:value={given[value.name]}><option value={undefined}></option><option value="true">{text.yesNo[0]}</option><option value="false">{text.yesNo[1]}</option></select>
        {:else if value.type === 'number' || value.type === 'integer'}<input type="number" step="any" value={given[value.name] ?? ''} oninput={(e) => (given[value.name] = e.currentTarget.value)} />
        {:else}<input spellcheck="false" bind:value={given[value.name]} />{/if}</label>{:else}{@render name()}{/if}
      {#if value.about}<p class="muted" data-content>{value.about}</p>{/if}
    </div>
  {:else}<p class="muted">{text.nothing}</p>{/each}
  {#if tries}<div><button disabled={busy || values.some((v) => v.required && !given[v.name])}>{text.test}</button></div>{/if}
</form>
{#if failure}<p class="error" role="alert" data-content>{failure}</p>{/if}
{#if result}
  <h3>{text.tested}</h3>
  {#each result.media ?? [] as file}{#if file.startsWith('data:image/')}<img src={file} alt={text.tested} />{/if}{/each}
  {#if result.text}<Json value={result.text} label={text.tested} />{/if}
{/if}

<style>
  h3 { font-size: 14px; }
  code { color: var(--text); }
  .field { display: grid; gap: 4px; }
  .field p { margin: 0; font-size: 13px; }
  img { max-width: 100%; border-radius: 4px; }
</style>
