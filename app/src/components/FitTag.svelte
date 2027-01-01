<script lang="ts">
  import { strings } from '../lib/strings.ts';

  /** In one word how fast a model runs on this PC. Green is the graphics card, amber the processor. The whole sentence is shown under the mouse. */
  let { fit }: { fit: 'gpu' | 'split' | 'none' } = $props();
</script>

<span class={['tag', fit]} title={strings.fit[fit][1]}>{strings.fit[fit][0]}</span>

<style>
  .tag { display: inline-block; flex: none; padding: 0 7px; border: 1px solid currentColor; border-radius: 4px; font-size: 12px; font-weight: 400; line-height: 18px; white-space: nowrap; vertical-align: 1px; }
  .gpu { color: var(--gpu-text); }
  .split { color: var(--spill-text); }
  .none { color: var(--danger); }
</style>
