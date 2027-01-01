<script lang="ts">
  import { onMount } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { EngineFacts, EngineProgram } from '../lib/backend/types.ts';
  import { memoryGb, size } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** What is installed, what runs now and where, and what this PC has. Everything is read from Windows and the driver. */
  let { app }: { app: App } = $props();
  const text = strings.engineInfo;
  let facts = $state.raw<EngineFacts | null>(null);
  let programs = $state.raw<EngineProgram[] | null>(null);
  let copied = $state(false);
  const read = () => app.attempt(async () => { facts = await app.backend.engineFacts(); });
  onMount(() => { void read(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void app.backend.engineFacts().then((now) => (facts = now), () => {}); }, 5000); return () => clearInterval(timer); });
  // Counted again when a model comes or goes.
  const what = $derived(`${app.status?.state} ${app.status?.modelId} ${app.status?.voice?.state} ${app.status?.voice?.place} ${app.drawing.making === null}`);
  $effect(() => {
    void what;
    let current = true;
    programs = null;
    const timer = setTimeout(() => void app.backend.enginePrograms().then((now) => { if (current) programs = now; }, () => { if (current) programs = []; }), 400);
    return () => { current = false; clearTimeout(timer); };
  });
  const amount = $derived(facts ? facts.packages.python.length + facts.packages.node.length : 0);
  let sure = $state(false);
  async function clear() { sure = false; await app.attempt(() => app.backend.clearPackages()); await read(); }
  let dropping = $state('');
  async function drop(kind: 'python' | 'node', name: string) { dropping = name; await app.attempt(() => app.backend.removePackage(kind, name)); await read(); dropping = ''; }
  const MUCH = 100 * 1024 ** 2;
  /** Only a program that really has its model there counts as one on the card. */
  const onCard = (one: EngineProgram) => (one.card ?? 0) > MUCH;
  const share = (one: EngineProgram) => [...(onCard(one) ? [text.card(memoryGb(one.card!))] : []), ...(one.ram ? [text.ram(memoryGb(one.ram))] : [])].join(', ');

  const rows = $derived.by((): [string, string][] => {
    if (!facts) return [];
    const { card, processor, ram, windows, app: version } = facts;
    const now = card ? [card.load === null ? '' : text.busy(card.load), card.heat === null ? '' : `${Math.round(card.heat)} °C`, card.power === null ? '' : `${Math.round(card.power)} W`].filter(Boolean).join(', ') : '';
    return [
      [text.names.card, card ? card.name : text.noCard],
      ...(card ? [[text.names.memory, text.of(memoryGb(card.used), memoryGb(card.total))], [text.names.driver, card.cuda ? text.driver(card.driver, card.cuda) : card.driver], ...(now ? [[text.names.now, now]] : [])] as [string, string][] : []),
      [text.names.processor, text.threads(processor.name, processor.threads)], [text.names.ram, text.of(memoryGb(ram.total - ram.free), memoryGb(ram.total))], [text.names.windows, windows], ['Lomodo', version],
    ];
  });
  /** Everything as text, for a question to somebody who helps. The folder is left out, because it holds the name of the person. */
  const all = $derived(facts ? [
    ...rows.map(([name, value]) => `${name}: ${value}`), ...facts.parts.map((p) => `${text.parts[p.id][0]}: ${p.version}`), `${text.usesPython}: ${facts.python ? text.pythonOf(facts.python.version, facts.python.own) : text.unused}`, ...(amount ? [`${text.packages}: ${[...facts.packages.python, ...facts.packages.node].join(', ')}`] : []), `${text.built}: ${facts.cuda ? `CUDA ${facts.cuda}` : text.onlyCpu}`,
    ...(programs ?? []).map((p) => `${text.running}: ${p.name} (${text.parts[p.program][0]}), ${share(p)}`),
  ].join('\n') : '');
  async function copy() { await navigator.clipboard.writeText(all); copied = true; setTimeout(() => (copied = false), 1500); }
</script>

{#if facts}
  <section>
    <h1>{text.running}</h1>
    {#if programs === null}<p class="muted">{text.counting}</p>
    {:else}
      {#each programs as one (one.pid)}
        <!-- The engine itself says when a part of the model had no room on the card. -->
        {const both = $derived(one.use === 'model' && app.status?.runs?.on === 'both')}
        <div class="row"><span class="about"><span data-content>{one.name}</span><span class="muted">{text.uses[one.use]}, {text.parts[one.program][0]}</span></span>
          <span class="value"><span class={onCard(one) ? 'gpu' : 'cpu'}>{both ? text.byBoth : onCard(one) ? (one.program === 'pictures' ? text.byVulkan : text.byCard) : text.byCpu}</span><span class="muted">{share(one)}{both && app.status!.runs!.layers ? `, ${text.layers(...app.status!.runs!.layers)}` : ''}</span></span></div>
      {:else}<p class="muted">{text.nothing}</p>{/each}
    {/if}
  </section>
  <section>
    <h1>{text.installed}</h1>
    {#each facts.parts as part (part.id)}
      <div class="row"><span class="about"><span>{text.parts[part.id][0]} <span data-content>{part.version}</span></span><span class="muted">{text.parts[part.id][1]}</span></span><span class="value"><span>{size(part.bytes)}</span></span></div>
    {/each}
    <div class="row"><span class="about"><span>{text.usesPython}</span></span><span class="value">{facts.python ? text.pythonOf(facts.python.version, facts.python.own) : text.unused}</span></div>
    {#if amount}
      <div class="row packages">
        <details>
          <summary><Icon name="right" /><span class="about"><span>{text.packages}</span><span class="muted">{text.amount(amount, size(facts.packages.bytes))}</span></span></summary>
          {#each ['python', 'node'] as const as kind (kind)}{#if facts.packages[kind].length}<h2>{text.kinds[kind]}</h2><ul class="scroll" data-content>{#each facts.packages[kind] as one (one)}{const name = $derived(one.split(' ')[0]!)}<li><span>{one}</span><button class="plain" aria-label={text.drop(name)} disabled={dropping !== ''} onclick={() => drop(kind, name)}>{dropping === name ? text.dropping : text.dropOne}</button></li>{/each}</ul>{/if}{/each}
        </details>
        {#if sure}<span class="sure" role="group" aria-label={text.sure}><span>{text.sure}</span><button class="danger" onclick={clear}>{text.clear}</button><button onclick={() => (sure = false)}>{text.keep}</button></span>
        {:else}<button class="all" onclick={() => (sure = true)}>{text.clearAll}</button>{/if}
      </div>
    {/if}
    {#if !facts.cuda}<p class="muted">{text.whyCpu}</p>{/if}
    {#if facts.parts.some((p) => p.id === 'pictures')}<p class="muted">{facts.parts.some((p) => p.id === 'cudaPictures') ? text.imagesFast : text.imagesPlain}</p>{/if}
  </section>
  <section>
    <h1>{text.pc}</h1>
    {#each rows as [name, value] (name)}<div class="row"><span class="about">{name}</span><span class="value" data-content>{value}</span></div>{/each}
    <div class="buttons"><button class="opener" onclick={() => app.attempt(() => app.backend.openEngine())}><Icon name="folder" />{text.open}</button><button class="opener" onclick={copy}><Icon name={copied ? 'check' : 'copy'} />{copied ? strings.api.copied : text.copy}</button></div>
  </section>
{/if}

<style>
  section + section { margin-top: 36px; }
  h1 { margin-bottom: 8px; font-size: 20px; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 6px 32px; min-height: 48px; padding: 9px 0; border-top: 1px solid var(--line); }
  .about, .value { display: grid; min-width: 0; overflow-wrap: anywhere; }
  /* A label keeps its room. With a wide font the value then goes to a line of its own. */
  .row { flex-wrap: wrap; }
  .about { flex: 1 1 18ch; }
  .value { margin-left: auto; text-align: right; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .muted { font-size: 13px; }
  .packages { position: relative; flex-wrap: wrap; }
  .packages details, .sure { flex: 1 1 100%; min-width: 0; }
  /* Beside the first line, so that the list below has the whole width. */
  .all { position: absolute; top: 12px; right: 0; }
  summary { display: flex; align-items: center; gap: 8px; padding-right: 120px; list-style: none; cursor: pointer; }
  summary > :global(svg) { flex: none; transition: transform 120ms; }
  details[open] summary > :global(svg) { transform: rotate(90deg); }
  h2 { margin: 14px 0 6px 26px; font-size: 13px; font-weight: 600; }
  ul { max-height: 260px; margin: 0 0 6px 26px; padding: 0; overflow-y: auto; list-style: none; font-size: 13px; }
  li { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; }
  li + li { border-top: 1px solid var(--line); }
  li > span { min-width: 0; overflow-wrap: anywhere; }
  li > button { min-height: 28px; font-size: 13px; }
  .sure { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
  .gpu { color: var(--gpu-text); font-weight: 600; }
  .cpu { color: var(--spill-text); font-weight: 600; }
  section > .muted { padding: 12px 0; border-top: 1px solid var(--line); }
  .buttons { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 16px; border-top: 1px solid var(--line); }
</style>
