<script lang="ts">
  import { WORKING_ROOM } from '../lib/format.ts';

  // The length of a model against the memory of this GPU. What passes the line runs on the CPU.
  let { bytes, gpu, scale }: { bytes: number; gpu: number; scale: number } = $props();
  const share = (n: number) => `${Math.min(100, (n / scale) * 100)}%`;
  const room = $derived(Math.max(0, gpu - WORKING_ROOM));
</script>

<span class="track" aria-hidden="true">
  <span class="gpu" style:width={share(Math.min(bytes, room))}></span>
  {#if bytes > room}<span class="spill" style:left={share(room)} style:width={share(Math.min(bytes, scale) - room)}></span>{/if}
  <span class="line" style:left={share(room)}></span>
</span>

<style>
  .track { position: relative; display: block; height: 10px; background: var(--ground); }
  .track > span { position: absolute; top: 0; bottom: 0; transition: width 180ms ease-out, left 180ms ease-out; }
  .gpu { left: 0; background: var(--gpu); }
  .spill { background: var(--spill); }
  .line { width: 2px; top: -4px !important; bottom: -4px !important; background: var(--text); }
</style>
