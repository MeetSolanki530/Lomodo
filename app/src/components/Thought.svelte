<script lang="ts">
  import { untrack } from 'svelte';
  import { seconds } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';

  /** One thought of an answer. While the model thinks it passes by in a low panel, until a person opens it. */
  let { thinking, took, thinks = false, live = false }: { thinking: string; /** In ms. Not known for older chats and while it goes on. */ took?: number | undefined; thinks?: boolean; live?: boolean } = $props();
  const text = strings.chat;
  let whole = $state(false);
  /** While it passes by, one flowing text, because lists and headings would tear a low panel apart. */
  const flowing = $derived(thinking.replace(/[*`#]+|^\s*[-+]\s+/gm, '').replace(/\s+/g, ' ').trim());
  /** The panel follows the newest words, unless a person scrolled up to read. */
  let panel = $state<HTMLElement>();
  let follows = true;
  $effect(() => {
    void thinking;
    void whole;
    if (thinks && panel && follows) panel.scrollTop = panel.scrollHeight;
  });
  let reached = 0;
  function scrolled() {
    const { scrollTop: at, scrollHeight, clientHeight } = panel!;
    // The first small step up is still near the end.
    if (at < reached - 1) follows = false; else if (scrollHeight - at - clientHeight < 24) follows = true;
    reached = at;
  }
  let passed = $state(0);
  $effect(() => {
    if (!thinks) return;
    const began = Date.now() - untrack(() => passed) * 1000;
    const timer = setInterval(() => (passed = Math.floor((Date.now() - began) / 1000)), 1000);
    return () => clearInterval(timer);
  });
  function unfold(event: Event) {
    if (!thinks) return;
    event.preventDefault();
    whole = !whole;
    follows = true;
  }
</script>

<details open={thinks || whole} class={{ thinks, passes: thinks && !whole }}>
  <summary onclick={unfold}>{#if thinks}<Mark size={20} does="thinks" />{:else}<Icon name="right" />{/if}<span>{thinks ? text.thinking : took === undefined ? strings.agents.thought : text.thought(seconds(took))}</span>{#if thinks && passed}<span class="time">{text.thinkingFor(passed)}</span>{/if}{#if thinks}<span class="all">{whole ? text.thinkingLess : text.thinkingAll}<Icon name="down" /></span>{/if}</summary>
  <div class="thought scroll" bind:this={panel} onwheel={(e) => { if (e.deltaY < 0) follows = false; }} onscroll={scrolled}>{#if thinks && !whole}<p>{flowing}</p>{:else}<Formatted source={thinking} {live} />{/if}</div>
</details>

<style>
  details { margin-bottom: 12px; color: var(--muted); }
  summary { display: flex; align-items: center; gap: 8px; width: fit-content; padding: 4px 0; list-style: none; cursor: pointer; }
  summary :global(svg) { transition: transform 120ms; }
  details[open]:not(.thinks) summary :global(svg) { transform: rotate(90deg); }
  .time { font-variant-numeric: tabular-nums; }
  details { interpolate-size: allow-keywords; }
  details::details-content { height: 0; overflow: clip; transition: height 260ms ease, content-visibility 260ms allow-discrete; }
  details[open]::details-content { height: auto; }
  .passes .thought { max-height: 104px; mask-image: linear-gradient(transparent, #000 34px); }
  .passes .thought p { margin: 0; padding-top: 14px; }
  .all { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; color: var(--action); }
  summary .all :global(svg) { transition: none; }
  details:not(.passes) .all :global(svg) { transform: rotate(180deg); }
  .thought { max-height: min(420px, 50vh); --size: 15px; padding: 2px 0 4px 24px; }
</style>
