<script lang="ts">
  /**
   * The sign of the app: an L, and a block in its corner, like a model in its place.
   * It only moves while something happens. The block is a layer of its own, so the graphics card moves it without drawing anything again.
   */
  interface Props { size?: number; does?: 'nothing' | 'thinks' }
  let { size = 24, does = 'nothing' }: Props = $props();
</script>

<span class={['mark', does]} style:--size={`${size}px`} aria-hidden="true">
  <svg width={size} height={size} viewBox="0 0 32 32"><rect width="32" height="32" rx="8" /><g fill="#fff"><rect x="7" y="6" width="5" height="20" rx="2.5" /><rect x="7" y="21" width="18" height="5" rx="2.5" /></g></svg>
  <i><b></b></i>
</span>

<style>
  .mark { position: relative; flex: none; display: inline-block; width: var(--size); height: var(--size); vertical-align: middle; }
  svg { display: block; }
  svg > rect { fill: var(--logo, var(--brand)); }
  i { position: absolute; left: 48.44%; top: 26.56%; width: 28.13%; height: 28.13%; border-radius: 28%; overflow: hidden; }
  b { display: block; width: 100%; height: 100%; border-radius: inherit; background: #f2ae2e; }
  /* In small steps with a pause: a moving sign must not take power from the model. */
  .thinks i { overflow: visible; }
  .thinks b { animation: turn 2s steps(5) infinite; }
  @keyframes turn { 0%, 25% { transform: none; } 50%, 75% { transform: rotate(90deg); } 100% { transform: rotate(180deg); } }
</style>
