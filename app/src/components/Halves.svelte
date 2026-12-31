<script lang="ts">
  import type { Snippet } from 'svelte';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';

  /** What the reader puts in on the left, and what comes back on the right. 'bar' says something about the result, and 'code' does the same as a program. */
  interface Props { input: Snippet; foot: Snippet; result: Snippet; bar?: Snippet; code?: Snippet; busy: boolean; onsubmit: () => void }
  let { input, foot, result, bar, code, busy, onsubmit }: Props = $props();
  let shows = $state<'result' | 'code'>('result');
</script>

<div class="page"><div class="halves">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Ctrl+Enter sends from every field, as on the API page) -->
  <form {@attach edge('halves', { share: true })} onsubmit={(e) => { e.preventDefault(); shows = 'result'; onsubmit(); }} onkeydown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); shows = 'result'; onsubmit(); } }}>
    <div class="input">{@render input()}</div>
    <div class="foot">{@render foot()}</div>
  </form>
  <section>
    {#if bar}<div class="bar"><span class="says">{#if shows === 'result'}{@render bar()}{/if}</span>{#if code}<span class="segments" role="radiogroup" aria-label={strings.tool.show}>{#each ['result', 'code'] as const as one}<button type="button" class="plain" role="radio" aria-checked={shows === one} onclick={() => (shows = one)}>{strings.tool.views[one]}</button>{/each}</span>{/if}</div>{/if}
    <div class="result scroll" role="status" aria-busy={busy}>{#if code && shows === 'code'}{@render code()}{:else}{@render result()}{/if}</div>
  </section>
</div></div>

<style>
  .page { flex: 1; min-width: 0; container-type: inline-size; }
  .halves { height: 100%; display: flex; }
  .says { flex: 1 1 auto; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  form, section { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  form { flex: 0 1 42%; border-right: 1px solid var(--line); }
  .input { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .foot { flex: none; display: flex; align-items: center; gap: 10px; min-height: 52px; padding: 8px 20px; border-top: 1px solid var(--line); }
  .bar { flex: none; display: flex; flex-wrap: wrap; white-space: nowrap; align-items: center; justify-content: space-between; gap: 16px; min-height: 40px; padding: 4px 12px 4px 20px; border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .result { flex: 1; padding: 20px; }
  .result[aria-busy='true'] { opacity: 0.6; }

  .result > :global(.some) { max-width: 920px; margin-top: 20px; }

  /* The parts of the input stand under each other, each with its name, and without a box. */
  .input > :global(*) { flex: none; border-bottom: 1px solid var(--line); }
  .input > :global(:last-child) { border-bottom: 0; }
  .input > :global(.grow) { flex: 1; min-height: 110px; display: flex; flex-direction: column; }
  .input :global(label.name) { display: block; padding: 12px 20px 0; font-size: 13px; color: var(--muted); }
  .input :global(textarea) { display: block; width: 100%; padding: 4px 20px 14px; border: 0; background: none; resize: none; field-sizing: content; max-height: 180px; line-height: 1.6; }
  .input :global(.grow textarea) { flex: 1; max-height: none; field-sizing: fixed; }
  .input :global(textarea:focus-visible) { outline: none; }
  .input > :global(:has(textarea:focus-visible)) { box-shadow: inset 2px 0 var(--action); }
  /* A long text that is scrolled stays clear of its name. */
  .input :global(.grow label.name) { padding-bottom: 6px; }
  .input :global(.grow textarea) { padding-top: 0; }

  /* Too narrow for two halves: one below the other, and the page scrolls. */
  @container (max-width: 640px) {
    .halves { flex-direction: column; overflow-y: auto; }
    form, section { flex: none; }
    form { border-right: 0; border-bottom: 1px solid var(--line); }
    .input > :global(.grow) { flex: none; height: 150px; }
    .result { overflow: visible; }
  }
</style>
