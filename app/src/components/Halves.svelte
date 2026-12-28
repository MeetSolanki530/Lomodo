<script lang="ts">
  import type { Snippet } from 'svelte';

  /** What the reader puts in on the left, and what comes back on the right. 'bar' says something about the result. */
  interface Props { input: Snippet; foot: Snippet; result: Snippet; bar?: Snippet; busy: boolean; onsubmit: () => void }
  let { input, foot, result, bar, busy, onsubmit }: Props = $props();
</script>

<div class="page"><div class="halves">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Ctrl+Enter sends from every field, as on the API page) -->
  <form onsubmit={(e) => { e.preventDefault(); onsubmit(); }} onkeydown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); onsubmit(); } }}>
    <div class="input">{@render input()}</div>
    <div class="foot">{@render foot()}</div>
  </form>
  <section>
    {#if bar}<div class="bar">{@render bar()}</div>{/if}
    <div class="result scroll" role="status" aria-busy={busy}>{@render result()}</div>
  </section>
</div></div>

<style>
  .page { flex: 1; min-width: 0; container-type: inline-size; }
  .halves { height: 100%; display: flex; }
  form, section { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  form { border-right: 1px solid var(--line); }
  .input { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .foot { flex: none; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 8px 20px; border-top: 1px solid var(--line); }
  .bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 40px; padding: 4px 12px 4px 20px; border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .result { flex: 1; padding: 20px; }
  .result[aria-busy='true'] { opacity: 0.6; }

  /* The parts of the input stand under each other, each with its name, and without a box. */
  .input > :global(*) { flex: none; border-bottom: 1px solid var(--line); }
  .input > :global(:last-child) { border-bottom: 0; }
  .input > :global(.grow) { flex: 1; min-height: 110px; display: flex; flex-direction: column; }
  .input :global(label.name) { display: block; padding: 12px 20px 0; font-size: 13px; color: var(--muted); }
  .input :global(textarea) { display: block; width: 100%; padding: 4px 20px 14px; border: 0; background: none; resize: none; field-sizing: content; max-height: 180px; line-height: 1.6; }
  .input :global(.grow textarea) { flex: 1; max-height: none; field-sizing: fixed; }
  .input :global(textarea:focus-visible) { outline: none; }
  .input > :global(:has(textarea:focus-visible)) { background: var(--ground); }

  /* Too narrow for two halves: one below the other, and the page scrolls. */
  @container (max-width: 640px) {
    .halves { flex-direction: column; overflow-y: auto; }
    form, section { flex: none; }
    form { border-right: 0; border-bottom: 1px solid var(--line); }
    .input > :global(.grow) { flex: none; height: 150px; }
    .result { overflow: visible; }
  }
</style>
