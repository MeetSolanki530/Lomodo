<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  /** One part of the settings, which can be folded away. */
  let { title, children, open = true, id }: { title: string; children: Snippet; open?: boolean; /** For a field that has no other name than this title. */ id?: string } = $props();
</script>

<details {open}>
  <summary><span class="title" {id}>{title}</span><Icon name="down" /></summary>
  <div class="inner">{@render children()}</div>
</details>

<style>
  details { border-bottom: 1px solid var(--line); }
  summary { display: flex; align-items: center; justify-content: space-between; min-height: 46px; padding: 0 18px 0 20px; list-style: none; cursor: pointer; }
  .title { font-size: 15px; font-weight: 650; }
  summary::-webkit-details-marker { display: none; }
  summary:focus-visible { outline-offset: -2px; }
  details:not([open]) summary :global(svg) { transform: rotate(-90deg); }
  .inner { display: grid; gap: 12px; padding: 2px 20px 18px; }
  .inner :global(textarea) { width: 100%; min-height: 84px; max-height: 40vh; field-sizing: content; padding: 9px 11px; resize: vertical; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; line-height: 1.5; }
  .inner :global(textarea.code) { font: 12px/1.5 var(--mono); }
  .inner :global(.line) { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 32px; }
  .inner :global(.line > :is(select, input:not([type='checkbox']))) { flex: none; width: 190px; min-width: 0; text-overflow: ellipsis; }
  .inner :global(.small) { font-size: 13px; }
</style>
