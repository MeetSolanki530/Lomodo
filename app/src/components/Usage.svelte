<script lang="ts">
  import type { Status } from '../lib/backend/types.ts';
  import { memoryGb } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  // What the whole PC is doing right now. Green is the GPU, amber the CPU side.
  let { status }: { status: Status } = $props();
  const text = strings.usage;
  const items = $derived([
    ...(status.memoryTotal ? [
      { name: text.gpu, value: `${status.gpuLoad}%`, share: status.gpuLoad / 100, cpu: false },
      { name: text.gpuMemory, value: `${memoryGb(status.memoryUsed)} / ${memoryGb(status.memoryTotal)} GB`, share: status.memoryUsed / status.memoryTotal, cpu: false },
    ] : []),
    { name: text.cpu, value: `${status.cpuLoad}%`, share: status.cpuLoad / 100, cpu: true },
    { name: text.ram, value: `${memoryGb(status.ramUsed)} / ${memoryGb(status.ramTotal)} GB`, share: status.ramUsed / status.ramTotal, cpu: true },
  ]);
</script>

<dl aria-label={text.label}>
  {#each items as item (item.name)}
    <div>
      <dt>{item.name}</dt>
      <dd data-content>{item.value}</dd>
      <span class="bar" aria-hidden="true"><span class={{ cpu: item.cpu }} style:width={`${Math.min(100, item.share * 100)}%`}></span></span>
    </div>
  {/each}
</dl>

<style>
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 6px 24px; margin: 10px 2px 0; font-size: 13px; }
  div { display: grid; grid-template-columns: 1fr auto; gap: 3px 8px; white-space: nowrap; }
  dt { color: var(--muted); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  .bar { grid-column: 1 / -1; height: 4px; background: var(--hover); }
  .bar span { display: block; height: 100%; background: var(--gpu); transition: width 250ms ease-out; }
  .bar .cpu { background: var(--spill); }
</style>
