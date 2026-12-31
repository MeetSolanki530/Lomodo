<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { memoryGb } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import ContextMenu from './ContextMenu.svelte';
  import DeviceMenu from './DeviceMenu.svelte';
  import ModelMenu from './ModelMenu.svelte';

  // What the whole PC is doing right now. Green is the GPU, amber the CPU side.
  let { app }: { app: App } = $props();
  const text = strings.usage;
  /** Whether other programs are answered, and where. */
  const api = $derived.by(() => {
    const s = app.status;
    if (!s) return null;
    const address = `${s.address.replace(/^https?:\/\//, '')}/v1`;
    return s.serves ? { state: 'live', says: address, help: text.apiOn(`${s.address}/v1`) } : s.paused ? { state: 'off', says: text.apiOff, help: text.apiIsOff } : s.engine ? { state: 'busy', says: text.apiBusy, help: text.apiTaken } : null;
  });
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
  const facts = $derived.by((): { name: string; value: string; help?: string }[] => {
    const s = app.status;
    if (!s) return [];
    const runs = s.state === 'running' && app.model;
    return [
      ...(runs && app.speed?.modelId === s.modelId ? [{ name: text.speed, value: text.rate(app.speed!.perSecond.toFixed(app.speed!.perSecond < 10 ? 1 : 0)) }] : []),
      ...(runs && app.model!.chats && s.context ? [{ name: text.context, value: '' }] : []),
      ...(runs && app.model!.quant ? [{ name: text.quant, value: app.model!.quant }] : []),
      { name: text.runs, value: '' },
      ...(app.reader ? [{ name: text.voice, value: app.reader.name, help: text.voiceHelp(s.voice!.place !== 'cpu') }] : []),
      ...(engine ? [{ name: text.engine, value: engine }] : []),
      ...(s.device ? [{ name: text.card, value: [s.device, ...(s.gpuHeat ? [text.heat(s.gpuHeat)] : [])].join(', ') }] : []),
    ];
  });
</script>

<footer>
  <div class="model"><ModelMenu {app} /></div>
  {#if api}<button class="plain api" aria-label={api.help} title={api.help} onclick={() => app.visit('api')}><i class={api.state} aria-hidden="true"></i><span class="muted">{text.api}</span><span class="says" data-content>{api.says}</span></button>{/if}
  <dl class="facts" aria-label={text.facts}>
    {#each facts as fact (fact.name)}<div title={fact.help}><dt class={{ 'hidden-label': fact.name === text.context || fact.name === text.runs }}>{fact.name}</dt><dd data-content>{#if fact.name === text.context}<ContextMenu {app} />{:else if fact.name === text.runs}<DeviceMenu {app} />{:else}<span class={{ [text.speed]: 'speed', [text.quant]: 'quant', [text.engine]: 'quant', [text.card]: 'gpu', [text.voice]: app.status?.voice?.place === 'cpu' ? 'spill' : 'gpu' }[fact.name]}>{fact.value}</span>{/if}</dd></div>{/each}
  </dl>
  <dl aria-label={text.label}>
    {#each items as item (item.name)}
      <div>
        <dt>{item.name}</dt>
        <span class="bar" aria-hidden="true"><span class={{ cpu: item.cpu }} style:width={`${Math.min(100, item.share * 100)}%`}></span></span>
        <dd class={item.cpu ? 'spill' : 'gpu'} data-content>{item.value}</dd>
      </div>
    {/each}
  </dl>
</footer>

<style>
  footer { user-select: none; flex: none; height: 32px; display: flex; align-items: center; gap: 16px; padding: 0 16px 0 6px; background: var(--ground); border-top: 1px solid var(--line); font-size: 13px; white-space: nowrap; }
  .model { position: relative; flex: none; align-self: stretch; display: flex; align-items: center; max-width: 40%; }
  .model > :global(.opener) { height: 28px; min-height: 0; min-width: 0; }
  .api { flex: none; display: flex; align-items: center; gap: 7px; min-height: 0; height: 26px; padding: 0 8px; border: 0; font-size: 13px; font-variant-numeric: tabular-nums; }
  /* A full dot is live, a ring is off. It breathes when the API comes on, and then rests: a movement without end would keep the PC busy. */
  .api i { position: relative; width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--muted); }
  .api .live { border-color: var(--gpu); background: var(--gpu); }
  .api .live::after { content: ''; position: absolute; inset: -1.5px; border-radius: 50%; background: var(--gpu); opacity: 0; animation: breathe 2s ease-out 3; }
  .api .busy { border-color: var(--danger); background: var(--danger); }
  @keyframes breathe { 60%, 100% { transform: scale(2.4); opacity: 0; } from { opacity: 0.55; } }
  @media (prefers-reduced-motion: reduce) { .api .live::after { display: none; } }
  dl { flex: none; display: flex; align-items: center; gap: 28px; margin: 0 0 0 auto; }
  /* What does not fit goes to a second line, which nobody sees. */
  .facts { flex: 1; min-width: 0; flex-wrap: wrap; align-content: flex-start; gap: 0 28px; height: 30px; margin: 0 0 0 12px; overflow: hidden; }
  .facts div { height: 30px; }
  /* Without this the first one would stay in the first line and be cut. */
  .facts::before { content: ''; width: 0; height: 30px; margin-right: -28px; }
  div { display: flex; align-items: center; gap: 8px; }
  dt { color: var(--muted); }
  dd { margin: 0; font-weight: 500; font-variant-numeric: tabular-nums; }
  /* Green is the graphics card and amber the processor, as in the bars beside. What can be clicked has the colour of the app. */
  .gpu { color: light-dark(#1b6b45, var(--gpu)); }
  .spill { color: light-dark(#8a5a00, var(--spill)); }
  .speed { color: light-dark(#04738c, #4fcbe6); }
  .quant { color: light-dark(#6246d6, #ada0ff); }
  .says { font-weight: 500; color: var(--action); }
  .model > :global(.opener .name) { font-weight: 600; }
  .bar { width: 44px; height: 4px; background: var(--line); }
  .bar span { display: block; height: 100%; background: var(--gpu); transition: width 250ms ease-out; }
  .bar .cpu { background: var(--spill); }
  @media (max-width: 860px) { .api .says { display: none; } }
  @media (max-width: 1000px) { dl { gap: 16px; } .bar { display: none; } }
  /* Here too, what has no room goes to a line below. */
  @media (max-width: 700px) { dl:last-child { flex: 0 1 auto; min-width: 0; flex-wrap: wrap; justify-content: flex-end; align-content: flex-start; gap: 0 16px; height: 30px; overflow: hidden; } dl:last-child div { height: 30px; } .facts { display: none; } }
</style>
