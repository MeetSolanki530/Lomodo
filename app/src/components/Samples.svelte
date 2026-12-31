<script lang="ts">
  import type { Snippet } from 'svelte';
  import { strings } from '../lib/strings.ts';

  /** Things that are ready to try, each with one button. */
  let { heading, items, go, label = strings.samples.go, ontry, sign }: { heading: string; /** On each button. */ label?: string; items: { name: string; about: string }[]; go: (name: string) => string; ontry: (at: number) => void | Promise<void>; sign?: Snippet<[number]> } = $props();
  let busy = $state(false);
  async function begin(at: number) { busy = true; try { await ontry(at); } finally { busy = false; } }
</script>

<div class="samples">
  <h2>{heading}</h2>
  <ul>
    {#each items as { name, about }, i (name)}
      <li data-content style:--wait="{i * 160 + 200}ms">{#if sign}<span class="sign move{i % 3}" aria-hidden="true">{@render sign(i)}</span>{/if}<span class="words"><span class="what">{name}</span><span class="muted">{about}</span></span><button type="button" aria-label={go(name)} disabled={busy} onclick={() => begin(i)}>{label}</button></li>
    {/each}
  </ul>
</div>

<style>
  .samples { width: min(920px, 100%); text-align: left; }
  h2 { margin-bottom: 8px; font-size: 14px; font-weight: 400; color: var(--muted); }
  /* Side by side where there is room, below each other where there is not. */
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 390px), 1fr)); column-gap: 36px; list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; align-self: stretch; gap: 14px; min-height: 64px; padding: 10px 0; border-top: 1px solid var(--line); }
  /* It moves once when the page opens, and when the mouse or the keyboard comes to it. */
  .sign { flex: none; display: grid; place-items: center; width: 44px; height: 44px; }
  .sign > :global(svg) { width: 28px; height: 28px; }
  .move0 { transform-origin: 50% 10%; animation: swing 900ms ease-in-out var(--wait) 1; }
  .move1 { transform-origin: 20% 90%; animation: tilt 800ms ease-in-out var(--wait) 1; }
  .move2 { transform-origin: 50% 100%; animation: hop 800ms ease-out var(--wait) 1; }
  li:is(:hover, :focus-within) .move0 { animation: swing-again 900ms ease-in-out 1; }
  li:is(:hover, :focus-within) .move1 { animation: tilt-again 800ms ease-in-out 1; }
  li:is(:hover, :focus-within) .move2 { animation: hop-again 800ms ease-out 1; }
  @keyframes swing { 20% { transform: rotate(16deg); } 45% { transform: rotate(-12deg); } 70% { transform: rotate(7deg); } 88% { transform: rotate(-3deg); } }
  @keyframes swing-again { 20% { transform: rotate(16deg); } 45% { transform: rotate(-12deg); } 70% { transform: rotate(7deg); } 88% { transform: rotate(-3deg); } }
  @keyframes tilt { 25% { transform: rotate(-18deg); } 55% { transform: rotate(9deg); } 80% { transform: rotate(-3deg); } }
  @keyframes tilt-again { 25% { transform: rotate(-18deg); } 55% { transform: rotate(9deg); } 80% { transform: rotate(-3deg); } }
  @keyframes hop { 25% { transform: translateY(-9px) scaleY(1.04); } 50% { transform: none; } 68% { transform: translateY(-4px); } 85% { transform: none; } }
  @keyframes hop-again { 25% { transform: translateY(-9px) scaleY(1.04); } 50% { transform: none; } 68% { transform: translateY(-4px); } 85% { transform: none; } }
  .words { flex: 1; min-width: 0; display: grid; }
  .what { font-weight: 600; }
  .muted { font-size: 14px; }
  button { flex: none; }
</style>
