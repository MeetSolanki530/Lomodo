<script lang="ts">
  import { fieldsOf, inputFrom } from '../../lib/agents/config.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { ToolResult, ToolUse } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Json from './Json.svelte';

  /** What a tool takes, and a way to use it once without an agent. */
  let { studio, use, folder = '', schema }: { studio: Studio; use: ToolUse; folder?: string; schema: Record<string, unknown> } = $props();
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
    <label><span><code data-content>{value.name}</code>{#if value.required}{' '}{text.required}{/if}</span><input spellcheck="false" title={value.about} placeholder={value.about} bind:value={given[value.name]} /></label>
  {:else}<p class="muted">{text.nothing}</p>{/each}
  <div><button disabled={busy || values.some((v) => v.required && !given[v.name])}>{text.test}</button></div>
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
  img { max-width: 100%; border-radius: 4px; }
</style>
