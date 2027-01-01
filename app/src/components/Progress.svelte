<script lang="ts">
  /** A bar that fills. A light stripe passes over it while something arrives, so that a slow one does not look stuck. */
  interface Props { value?: number | null; max?: number; label: string; moves?: boolean; high?: number }
  let { value = null, max = 1, label, moves = true, high = 6 }: Props = $props();
  const share = $derived(value === null ? null : Math.max(0, Math.min(1, max ? value / max : 0)));
</script>

<div class={['bar', { open: share === null }]} style:height={`${high}px`} role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={share === null ? undefined : Math.round(share * 100)}>
  <span style:transform={share === null ? undefined : `translateX(${(share - 1) * 100}%)`}>{#if moves && share !== null}<i></i>{/if}</span>
</div>

<style>
  .bar { position: relative; width: 100%; border-radius: 3px; overflow: hidden; background: var(--selected); }
  /* Moved, not made wider, so that nothing is laid out or painted again. */
  /* The stripe ends where the filled part ends. */
  span { position: absolute; inset: 0; overflow: hidden; border-radius: 3px; background: var(--action); transition: transform 500ms linear; }
  i { position: absolute; inset: 0; animation: pass 2.4s steps(36) infinite; }
  i::after { content: ''; position: absolute; inset: 0 0 0 auto; width: 48px; background: var(--on-action); opacity: 0.3; transform: skewX(-24deg); }
  /* Nobody knows how long: it breathes in its place, and does not run to and fro. */
  .open span { animation: breathe 1.8s ease-in-out infinite alternate; }
  @keyframes pass { from { transform: translateX(-100%); } to { transform: translateX(60px); } }
  @keyframes breathe { from { opacity: 0.25; } to { opacity: 0.8; } }
</style>
