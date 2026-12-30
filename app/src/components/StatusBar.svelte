<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { memoryGb, thousands } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Loading from './Loading.svelte';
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
  /** 'llama.cpp 9.9.9 (b999), whisper.cpp 1.9.6' is too long here. */
  const engine = $derived(/^(llama\.cpp) .*?\((b\d+)\)/.exec(app.status?.engine ?? '')?.slice(1).join(' ') ?? '');
  /** Most useful first: in a narrow window the last ones have no room. */
  const facts = $derived.by(() => {
    const s = app.status;
    if (!s) return [];
    const runs = s.state === 'running' && app.model;
    return [
      ...(runs && app.speed?.modelId === s.modelId ? [{ name: text.speed, value: text.rate(app.speed!.perSecond.toFixed(app.speed!.perSecond < 10 ? 1 : 0)) }] : []),
      ...(runs && app.model!.chats && s.context ? [{ name: text.context, value: text.tokens(thousands(s.context)) }] : []),
      ...(runs && app.model!.quant ? [{ name: text.quant, value: app.model!.quant }] : []),
      ...(app.models.length ? [{ name: text.here, value: text.models(app.models.length) }] : []),
      ...(engine ? [{ name: text.engine, value: engine }] : []),
      ...(s.device ? [{ name: text.card, value: [s.device, ...(s.gpuHeat ? [text.heat(s.gpuHeat)] : [])].join(', ') }] : []),
    ];
  });
</script>

<footer>
  <div class="model"><ModelMenu {app} />{#if app.loading && !['chat', 'characters'].includes(app.screen)}<Loading {app} slim />{/if}</div>
  <dl class="facts" aria-label={text.facts}>
    {#each facts as fact (fact.name)}<div><dt>{fact.name}</dt><dd data-content>{fact.value}</dd></div>{/each}
  </dl>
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
  .model { position: relative; flex: none; align-self: stretch; display: flex; align-items: center; max-width: 40%; }
  .model > :global(.opener) { height: 28px; min-height: 0; min-width: 0; }
  dl { flex: none; display: flex; align-items: center; gap: 28px; margin: 0 0 0 auto; }
  /* What does not fit goes to a second line, which nobody sees. */
  .facts { flex: 1; min-width: 0; flex-wrap: wrap; align-content: flex-start; gap: 0 28px; height: 30px; margin: 0 0 0 12px; overflow: hidden; }
  .facts div { height: 30px; }
  /* Without this the first one would stay in the first line and be cut. */
  .facts::before { content: ''; width: 0; height: 30px; margin-right: -28px; }
  div { display: flex; align-items: center; gap: 8px; }
  dt { color: var(--muted); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  .bar { width: 44px; height: 4px; background: var(--line); }
  .bar span { display: block; height: 100%; background: var(--gpu); transition: width 250ms ease-out; }
  .bar .cpu { background: var(--spill); }
  @media (max-width: 1000px) { dl { gap: 16px; } .bar { display: none; } }
  /* Here too, what has no room goes to a line below. */
  @media (max-width: 700px) { dl:last-child { flex: 0 1 auto; min-width: 0; flex-wrap: wrap; justify-content: flex-end; align-content: flex-start; gap: 0 16px; height: 30px; overflow: hidden; } dl:last-child div { height: 30px; } .facts { display: none; } }
</style>
