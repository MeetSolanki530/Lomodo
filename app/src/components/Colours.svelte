<script lang="ts">
  import { accents, isOwn, shadesOf } from '../lib/accent.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { label, value, same = false, onpick }: { label: string; value: string; /** Can also be the colour of the app, which is an empty value. */ same?: boolean; onpick: (value: string) => void } = $props();
  const text = strings.settings;
  const own = $derived(isOwn(value));
  const shades = $derived(own ? shadesOf(value) : null);
</script>

<!-- Each one is painted with its own colour from base.css. -->
<span class="colours" role="radiogroup" aria-label={label}>
  {#if same}<button type="button" class="same" role="radio" aria-checked={!value} aria-label={text.sameColour} title={text.sameColour} onclick={() => onpick('')}></button>{/if}
  {#each accents as accent (accent)}
    <button type="button" class={accent} role="radio" aria-checked={value === accent} aria-label={text.accents[accent]} title={text.accents[accent]} onclick={() => onpick(accent)}></button>
  {/each}
  <label class={['any', { own }]} title={text.anyColour} style:--own={shades ? `light-dark(${shades.light}, ${shades.dark})` : null}>
    <Icon name="plus" /><input type="color" aria-label={text.anyColour} value={own ? value : '#c2571a'} onchange={(e) => onpick(e.currentTarget.value)} />
  </label>
</span>

<style>
  .colours { display: flex; flex-wrap: wrap; gap: 10px; }
  button, .any { width: 28px; height: 28px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: var(--own); }
  button:is(:hover, :active):not(:disabled) { background: var(--own); }
  button[aria-checked='true'], .any.own { box-shadow: 0 0 0 3px var(--surface), 0 0 0 5px var(--own); }
  .any { position: relative; display: grid; place-items: center; border: 1px solid var(--line-strong); cursor: pointer; }
  .any.own { border: 0; color: light-dark(#ffffff, #0d0f0d); }
  .any input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .any:focus-within { outline: 2px solid var(--action); outline-offset: 7px; }
  /* Half and half: whatever the app has. */
  .same { --own: var(--action); border: 1px solid var(--line-strong); border-right: 14px solid var(--action); background: var(--surface) !important; }
  .green { --own: light-dark(#1b6242, #64b78c); }
  .olive { --own: light-dark(#596212, #b3bd5e); }
  .teal { --own: light-dark(#0f6470, #5bb5c2); }
  .blue { --own: light-dark(#1f5aa8, #7eb0ee); }
  .indigo { --own: light-dark(#4348b0, #a0a6f2); }
  .purple { --own: light-dark(#6b3fa0, #b79ae8); }
  .pink { --own: light-dark(#9c2f6c, #e394be); }
  .brown { --own: light-dark(#7c4a26, #d3a27c); }
  .grey { --own: light-dark(#454b47, #c3c8c4); }
</style>
