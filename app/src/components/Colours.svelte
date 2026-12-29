<script lang="ts">
  import { accents } from '../lib/accent.ts';
  import type { Settings } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';

  let { value, onpick }: { value: Settings['accent']; onpick: (value: Settings['accent']) => void } = $props();
  const text = strings.settings;
</script>

<!-- Each one is painted with its own colour from base.css. -->
<span class="colours" role="radiogroup" aria-label={text.accent}>
  {#each accents as accent (accent)}
    <button type="button" class={accent} role="radio" aria-checked={value === accent} aria-label={text.accents[accent]} title={text.accents[accent]} onclick={() => onpick(accent)}></button>
  {/each}
</span>

<style>
  .colours { display: flex; gap: 10px; }
  button { width: 28px; height: 28px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: var(--own); }
  button:is(:hover, :active):not(:disabled) { background: var(--own); }
  button[aria-checked='true'] { box-shadow: 0 0 0 3px var(--surface), 0 0 0 5px var(--own); }
  .green { --own: light-dark(#1b6242, #64b78c); }
  .teal { --own: light-dark(#0f6470, #5bb5c2); }
  .blue { --own: light-dark(#1f5aa8, #7eb0ee); }
  .purple { --own: light-dark(#6b3fa0, #b79ae8); }
  .pink { --own: light-dark(#9c2f6c, #e394be); }
  .grey { --own: light-dark(#454b47, #c3c8c4); }
</style>
