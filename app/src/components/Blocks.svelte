<script lang="ts">
  import type { Snippet } from 'svelte';
  import { blocksOf } from '../lib/markdown.ts';
  import type { Part } from '../lib/rewrite.ts';
  import Formatted from './Formatted.svelte';

  /** A document in parts, so that the marked ones can be changed. The bar for that stands above them. */
  let { source, marked = null, bar }: { source: string; marked?: Part | null; bar?: Snippet | undefined } = $props();
  const blocks = $derived(blocksOf(source));
  const on = (start: number, end: number) => marked !== null && start < marked.end && end > marked.start;
  const first = $derived(blocks.findIndex((b) => on(b.start, b.end)));
  /** Only some words of it are marked. They are tinted themselves (ArtifactPanel). */
  const whole = (start: number, end: number) => on(start, end) && marked!.start <= start && marked!.end >= end;
</script>

{#each blocks as { text, start, end }, i (start)}
  {#if i === first}{@render bar?.()}{/if}
  <div class={['block', { marked: whole(start, end), heading: /^#/.test(text) }]} data-start={start} data-end={end}><Formatted source={text} /></div>
{/each}

<style>
  .block + .block { margin-top: 12px; }
  .block + .heading { margin-top: 24px; }
  /* Reaches a little over the words, and closes the gap between two marked parts. */
  .marked { background: color-mix(in srgb, var(--action) 16%, transparent); box-shadow: 0 0 0 6px color-mix(in srgb, var(--action) 16%, transparent); border-radius: 2px; }
  .marked + .marked { margin-top: 0; padding-top: 12px; }
</style>
