<script lang="ts">
  /**
   * The sign of the app: an L, and a block in its corner, like a model in its place.
   * It only moves while something happens. The block is a layer of its own, so the graphics card moves it without drawing anything again.
   */
  interface Props { size?: number; does?: 'nothing' | 'thinks' | 'loads'; /** How much is loaded, from 0 to 1. Without it, the block comes in again and again. */ share?: number | null }
  let { size = 24, does = 'nothing', share = null }: Props = $props();
</script>

<span class={['mark', does, { part: share !== null }]} style:--size={`${size}px`} style:--share={share ?? 0} aria-hidden="true">
  <svg width={size} height={size} viewBox="0 0 32 32"><rect width="32" height="32" rx="8" /><g fill="#fff"><rect x="7" y="6" width="5" height="20" rx="2.5" /><rect x="7" y="21" width="18" height="5" rx="2.5" /></g></svg>
  <i><b></b></i>
</span>

<style>
  .mark { position: relative; flex: none; display: inline-block; width: var(--size); height: var(--size); vertical-align: middle; }
  svg { display: block; }
  svg > rect { fill: var(--logo, var(--brand)); }
  i { position: absolute; left: 48.44%; top: 26.56%; width: 28.13%; height: 28.13%; border-radius: 28%; overflow: hidden; }
  b { display: block; width: 100%; height: 100%; border-radius: inherit; background: #f2ae2e; }
  .loads.part i { background: rgb(255 255 255 / 0.22); }
  .loads.part b { border-radius: 0; transform: translateY(calc((1 - var(--share)) * 100%)); transition: transform 500ms steps(4); }
  .loads:not(.part) i { overflow: visible; }
  /* In small steps with a pause, about ten pictures a second: a moving sign must not take power from the model. */
  .loads:not(.part) b { animation: arrive 1.8s steps(6) infinite; }
  .thinks i { overflow: visible; }
  .thinks b { animation: turn 2s steps(5) infinite; }
  @keyframes arrive { 0% { transform: translate(60%, -70%); opacity: 0; } 30%, 80% { transform: none; opacity: 1; } 100% { transform: none; opacity: 0; } }
  @keyframes turn { 0%, 25% { transform: none; } 50%, 75% { transform: rotate(90deg); } 100% { transform: rotate(180deg); } }
</style>
