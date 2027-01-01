<script lang="ts">
  import type { Entry } from '../../lib/planner.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon, { type IconName } from '../Icon.svelte';

  /** How a run went, as a small sign. Red is an error, and the others are told apart by their shape. */
  let { state }: { state: Entry['state'] } = $props();
  const SIGNS: Record<Entry['state'], IconName> = { planned: 'clock', waiting: 'clock', running: 'play', asks: 'warning', done: 'check', failed: 'close', stopped: 'square', missed: 'pause' };
</script>

<span class={['mark', state]} title={strings.tasks.states[state]}><Icon name={SIGNS[state]} /></span>

<style>
  .mark { flex: none; display: grid; place-items: center; width: 14px; color: var(--muted); }
  .mark :global(svg) { width: 13px; height: 13px; }
  .done, .running { color: var(--action); }
  .asks { color: var(--spill-text); }
  .failed { color: var(--danger); }
</style>
