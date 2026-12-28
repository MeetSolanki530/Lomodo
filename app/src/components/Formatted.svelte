<script lang="ts">
  import { settle, toHtml } from '../lib/markdown.ts';

  /** Markdown of a model. 'live' is a text that is still growing. */
  let { source, live = false }: { source: string; live?: boolean } = $props();
</script>

<div class="body">{@html toHtml(live ? settle(source) : source)}</div>

<style>
  .body { font-size: var(--text, 16px); line-height: 1.6; overflow-wrap: anywhere; }
  .body :global(> :first-child) { margin-top: 0; }
  .body :global(> :last-child) { margin-bottom: 0; }
  .body :global(:is(p, ul, ol)) { margin: 0 0 12px; }
  .body :global(:is(ul, ol)) { padding-left: 24px; }
  .body :global(:is(h1, h2, h3, h4)) { font-size: 16px; font-weight: 650; margin: 20px 0 6px; }
  .body :global(code) { background: var(--code); padding: 1px 4px; border-radius: 3px; }
  .body :global(pre) { background: var(--code); border-radius: 5px; padding: 12px 14px; overflow-x: auto; margin: 0 0 12px; line-height: 1.5; }
  .body :global(pre code) { background: none; padding: 0; }
  .body :global(a) { color: var(--action); text-underline-offset: 3px; }
  .body :global(table) { border-collapse: collapse; margin-bottom: 12px; }
  .body :global(:is(td, th)) { border: 1px solid var(--line); padding: 5px 10px; text-align: left; }
  .body :global(math) { font-size: 1.1em; }
  .body :global(math[display='block']) { margin: 0 0 14px; padding: 2px 0; overflow-x: auto; overflow-y: hidden; }
</style>
