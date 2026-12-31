<script lang="ts">
  import { onMount } from 'svelte';
  import cap from '../lib/season/pictures/cap.png';
  import { wears } from '../lib/season/now.svelte.ts';

  /**
   * The logo puts itself together once when the window opens: the ground, the two strokes of the L, then the block that settles in its corner.
   * Only movement and fading, which the graphics card does without drawing anything again. Then it is gone from the page.
   * It lies over the page and catches no click, so nobody waits for it.
   * When the window closes, the same runs backwards and faster. The window waits half a second for it (core/src/farewell.rs).
   */
  let { ready, closing = false, ondone }: { /** The colour of the logo is known. */ ready: boolean; closing?: boolean; ondone: () => void } = $props();
  onMount(() => {
    // Should the service be slow, or the window stay open after all, the page comes without it.
    const late = setTimeout(ondone, 2500);
    return () => clearTimeout(late);
  });
</script>

<div class={['opening', { ready: ready && !closing, closing }]} aria-hidden="true" onanimationend={(e) => { if (e.target === e.currentTarget && !closing) ondone(); }}>
  {#if ready}<div class="logo"><i class="ground"></i><i class="down"></i><i class="along"></i><i class="block"></i>{#if wears.cap}<img class="cap" src={cap} alt="" />{/if}</div>{/if}
</div>

<style>
  .opening { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; pointer-events: none; background: var(--surface); }
  .opening.ready { animation: leave 180ms 820ms ease-in forwards; }
  .logo { position: relative; width: min(160px, 34vmin); aspect-ratio: 1; }
  i { position: absolute; }
  .ground { inset: 0; border-radius: 25%; background: var(--logo, var(--brand)); animation: grow 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2) backwards; }
  /* The same places as in Mark.svelte, in parts of 32. */
  .down { left: 21.9%; top: 18.75%; width: 15.6%; height: 62.5%; border-radius: 99px; background: #fff; transform-origin: top; animation: down 200ms 180ms ease-out backwards; }
  .along { left: 21.9%; top: 65.6%; width: 56.25%; height: 15.6%; border-radius: 99px; background: #fff; transform-origin: left; animation: along 180ms 340ms ease-out backwards; }
  .block { left: 48.44%; top: 26.56%; width: 28.13%; height: 28.13%; border-radius: 28%; background: #f2ae2e; animation: settle 320ms 460ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
  /* On some days of the year. It has the same place as in Mark.svelte. */
  .cap { position: absolute; left: -14.29%; top: -14.29%; width: 114.29%; height: 114.29%; max-width: none; animation: cap 260ms 560ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
  .closing { pointer-events: auto; animation: leave 110ms ease-out reverse; }
  .closing .cap { animation: cap 150ms 60ms ease-out reverse both; }
  .closing .block { animation: settle 170ms 130ms ease-out reverse both; }
  .closing .along { animation: along 110ms 240ms ease-out reverse both; }
  .closing .down { animation: down 110ms 300ms ease-out reverse both; }
  .closing .ground { animation: grow 130ms 370ms ease-out reverse both; }
  @keyframes grow { from { transform: scale(0.5); opacity: 0; } }
  @keyframes down { from { transform: scaleY(0.15); opacity: 0; } }
  @keyframes along { from { transform: scaleX(0.2); opacity: 0; } }
  @keyframes settle { from { transform: translateY(-22%) scale(0.82); opacity: 0; } }
  @keyframes cap { from { transform: translate(-6%, -60%) rotate(-14deg); opacity: 0; } }
  @keyframes leave { to { opacity: 0; } }
</style>
