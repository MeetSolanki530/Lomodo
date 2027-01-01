<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { copyCode } from '../lib/code.ts';
  import { settle, toHtml } from '../lib/markdown.ts';

  /** Markdown of a model. 'live' is a text that is still growing. */
  let { source, live = false, onview }: { source: string; live?: boolean; /** Opens a page or drawing that stands in a block of code. */ onview?: ((text: string, ending: 'html' | 'svg') => void) | undefined } = $props();
  /**
   * The whole text is drawn anew with each look at it. A fast model writes more than a hundred words a second, and with a long answer
   * the window did nothing else any more and stood still (2027-01-01). So a growing text takes at most about a fifth of the time.
   */
  // svelte-ignore state_referenced_locally
  let drawn = $state.raw(toHtml(live ? settle(source) : source));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let [last, cost, seen] = [0, 0, untrack(() => `${live} ${source}`)];
  async function draw() {
    timer = undefined;
    const began = performance.now();
    drawn = toHtml(live ? settle(source) : source);
    // With what the page needs to take it in.
    await tick();
    last = performance.now();
    cost = last - began;
  }
  $effect.pre(() => {
    const now = `${live} ${source}`;
    if (now === seen) return;
    seen = now;
    // The end, and every text that does not grow, is there at once.
    if (!live) { clearTimeout(timer); timer = undefined; drawn = toHtml(source); } else timer ??= setTimeout(() => void draw(), Math.max(0, last + Math.min(600, cost * 4) - performance.now()));
  });
  onDestroy(() => clearTimeout(timer));

  function pressed(event: MouseEvent) {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-view]');
    if (!button) return void copyCode(event);
    onview?.(button.closest('.code')!.querySelector('code')!.textContent ?? '', button.dataset.view as 'html' | 'svg');
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (only the buttons inside react) -->
<div class={['body', { views: onview && !live }]} onclick={pressed}>{@html drawn}</div>

<style>
  .body { font-size: calc(var(--size, 16px) * var(--scale, 1)); line-height: 1.6; overflow-wrap: anywhere; }
  .body :global(> :first-child) { margin-top: 0; }
  .body :global(> :last-child:last-child) { margin-bottom: 0; }
  .body :global(:is(p, ul, ol)) { margin: 0 0 12px; }
  .body :global(:is(ul, ol)) { padding-left: 24px; }
  .body :global(:is(h1, h2, h3, h4, h5, h6)) { font-size: 1em; font-weight: 650; line-height: 1.35; margin: 20px 0 8px; }
  .body :global(h1) { font-size: 1.3125em; margin-top: 26px; }
  .body :global(h2) { font-size: 1.1875em; margin-top: 24px; }
  .body :global(h3) { font-size: 1.0625em; }
  .body :global(li + li) { margin-top: 4px; }
  .body :global(li > :is(p, ul, ol)) { margin-bottom: 6px; }
  .body :global(blockquote) { margin: 0 0 12px; padding: 2px 0 2px 14px; border-left: 2px solid var(--line-strong); color: var(--muted); }
  .body :global(blockquote > :last-child) { margin-bottom: 0; }
  .body :global(code) { font-size: calc(13px * var(--scale, 1)); background: var(--code); padding: 1px 4px; border-radius: 3px; }
  .body :global(.code) { margin: 0 0 14px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
  .body :global(.head) { display: flex; align-items: center; justify-content: space-between; min-height: 34px; padding: 0 4px 0 14px; border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted); }
  .body :global(.head button) { min-height: 28px; padding: 0 10px; }
  .body :global(.head [data-view]) { margin-left: auto; }
  .body:not(.views) :global([data-view]) { display: none; }
  .body :global(pre) { margin: 0; padding: 12px 14px; overflow-x: auto; line-height: 1.55; }
  .body :global(pre:focus-visible) { outline-offset: -2px; }
  .body :global(pre code) { background: none; padding: 0; }
  .body :global(a) { color: var(--action); text-underline-offset: 3px; }
  .body :global(.table) { overflow-x: auto; margin-bottom: 12px; }
  .body :global(table) { border-collapse: collapse; width: 100%; overflow-wrap: normal; }
  .body :global(:is(td, th)) { border-bottom: 1px solid var(--line); padding: 8px 12px; }
  .body :global(th) { font-weight: 650; }
  .body :global(:is(td, th):not([align])) { text-align: left; }
  /* A table already ends with a line. */
  .body :global(.table + hr) { display: none; }
  .body :global(hr) { border: 0; border-top: 1px solid var(--line); margin: 18px 0; }
  .body :global(math) { font-size: 1.1em; }
  .body :global(math[display='block']) { margin: 0 0 14px; padding: 2px 0; overflow-x: auto; overflow-y: hidden; }
</style>
