<script lang="ts">
  import { colour } from '../../lib/code.ts';

  /** A value as JSON with colours, or a text as it is. */
  let { value, label }: { value: unknown; label?: string } = $props();
  const plain = $derived(typeof value === 'string');
  const written = $derived.by(() => {
    if (typeof value !== 'string') return JSON.stringify(value, null, 2) ?? '';
    // The result of many tools is JSON in one long line.
    try { const read = JSON.parse(value); return read && typeof read === 'object' ? JSON.stringify(read, null, 2) : value; } catch { return value; }
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<pre class="scroll" aria-label={label} tabindex="0" data-content>{#if plain && written === value}{written}{:else if written.length > 40_000}{written}{:else}{@html colour(written, 'json')}{/if}</pre>

<style>
  pre { margin: 0; padding: 8px 10px; max-height: 320px; overflow: auto; background: var(--code); border: 1px solid var(--line); border-radius: 4px; font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
