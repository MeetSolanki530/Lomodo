<script lang="ts">
  /** How loud a question was, as small bars. At most so many, however long it was. */
  let { loud, most = 40 }: { loud: number[]; most?: number } = $props();
  const bars = $derived(loud.length <= most ? loud : Array.from({ length: most }, (_, i) => Math.max(...loud.slice(Math.floor((i * loud.length) / most), Math.floor(((i + 1) * loud.length) / most)))));
</script>

<span aria-hidden="true">{#each bars as level}<i style:height="{Math.max(3, level * 26)}px"></i>{/each}</span>

<style>
  span { display: flex; align-items: center; gap: 2px; height: 26px; }
  i { width: 3px; border-radius: 2px; background: var(--action); }
</style>
