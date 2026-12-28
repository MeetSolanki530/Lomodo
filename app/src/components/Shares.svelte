<script lang="ts">
  /** A list with a value for each line, and a bar that shows it. The best one stands out. */
  let { rows, best }: { rows: { name: string; value: string; share: number }[]; best: string } = $props();
</script>

<ol data-content>
  {#each rows as { name, value, share } (name)}
    <li class={{ best: name === best }}>
      <p>{name}</p><span class="value">{value}</span>
      <span class="bar" aria-hidden="true"><span style:width={`${Math.max(0, Math.min(1, share)) * 100}%`}></span></span>
    </li>
  {/each}
</ol>

<style>
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 1fr auto; gap: 6px 20px; padding: 10px 0; }
  p { min-width: 0; overflow-wrap: anywhere; }
  .best p { font-weight: 600; }
  .value { font-variant-numeric: tabular-nums; }
  .bar { grid-column: 1 / -1; height: 4px; background: var(--hover); }
  .bar span { display: block; height: 100%; background: var(--line-strong); }
  .best .bar span { background: var(--action); }
</style>
