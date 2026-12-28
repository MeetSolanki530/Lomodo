<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { memoryGb } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import ModelMenu from './ModelMenu.svelte';

  // What the whole PC is doing right now. Green is the GPU, amber the CPU side.
  let { app }: { app: App } = $props();
  const text = strings.usage;
  const items = $derived.by(() => {
    const s = app.status;
    if (!s) return [];
    return [
      ...(s.memoryTotal ? [
        { name: text.gpu, value: `${s.gpuLoad}%`, share: s.gpuLoad / 100, cpu: false },
        { name: text.gpuMemory, value: `${memoryGb(s.memoryUsed)} / ${memoryGb(s.memoryTotal)} GB`, share: s.memoryUsed / s.memoryTotal, cpu: false },
      ] : []),
      { name: text.cpu, value: `${s.cpuLoad}%`, share: s.cpuLoad / 100, cpu: true },
      { name: text.ram, value: `${memoryGb(s.ramUsed)} / ${memoryGb(s.ramTotal)} GB`, share: s.ramUsed / s.ramTotal, cpu: true },
    ];
  });
</script>

<footer>
  <!-- In the chat, the model is chosen where the message is written. -->
  {#if app.screen !== 'chat'}<ModelMenu {app} />{/if}
  <dl aria-label={text.label}>
    {#each items as item (item.name)}
      <div>
        <dt>{item.name}</dt>
        <span class="bar" aria-hidden="true"><span class={{ cpu: item.cpu }} style:width={`${Math.min(100, item.share * 100)}%`}></span></span>
        <dd data-content>{item.value}</dd>
      </div>
    {/each}
  </dl>
</footer>

<style>
  footer { user-select: none; flex: none; height: 32px; display: flex; align-items: center; gap: 16px; padding: 0 16px 0 6px; background: var(--ground); border-top: 1px solid var(--line); font-size: 13px; white-space: nowrap; }
  footer > :global(.opener) { height: 28px; min-height: 0; min-width: 0; }
  dl { display: flex; align-items: center; gap: 28px; margin: 0 0 0 auto; }
  div { display: flex; align-items: center; gap: 8px; }
  dt { color: var(--muted); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  .bar { width: 44px; height: 4px; background: var(--line); }
  .bar span { display: block; height: 100%; background: var(--gpu); transition: width 250ms ease-out; }
  .bar .cpu { background: var(--spill); }
  @media (max-width: 1000px) { dl { gap: 16px; } .bar { display: none; } }
</style>
