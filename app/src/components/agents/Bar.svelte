<script lang="ts">
  import { Panel, useSvelteFlow } from '@xyflow/svelte';
  import { tick } from 'svelte';
  import { type GraphNode, AGENT, TOOL, iconOf, iconOfAgent, pinched } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  /** The buttons on the canvas, their keys, and showing the whole graph when it gets new parts or another size. */
  let { studio, nodes, fixed, plain = false, onrun }: { studio: Studio; nodes: GraphNode[]; fixed: boolean; /** Only to look at. */ plain?: boolean; onrun?: () => void } = $props();
  const text = strings.agents;
  const flow = useSvelteFlow();
  const slow = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160;
  let here = $state<HTMLElement>();
  let finding = $state<HTMLElement>();
  let wanted = $state('');
  const count = $derived(nodes.filter((n) => n.kind !== 'note').length);
  /** In a low canvas the buttons stand in the corners. */
  const LOW = 360;
  function fit(duration = 0) {
    const low = !plain && (here?.closest('.svelte-flow')?.clientHeight ?? LOW) < LOW;
    void flow.fitView({ padding: low ? { top: '28px', right: '150px', bottom: '8px', left: '150px' } : { top: '52px', right: '64px', bottom: plain ? '40px' : '76px', left: '36px' }, maxZoom: 1, duration });
  }
  $effect(() => { void count; const timer = setTimeout(fit, 60); return () => clearTimeout(timer); });
  $effect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const watch = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(fit, 80); });
    watch.observe(here!.closest('.svelte-flow')!);
    return () => { watch.disconnect(); clearTimeout(timer); };
  });
  $effect(() => {
    const canvas = here!.closest<HTMLElement>('.svelte-flow')!;
    function pinch(event: WheelEvent) {
      if (!event.ctrlKey) return;
      // Or the whole page would become larger, and the library would add its own small step.
      event.preventDefault();
      event.stopPropagation();
      const { x, y, zoom } = flow.getViewport();
      const next = pinched(zoom, event.deltaY * (event.deltaMode === 1 ? 16 : 1));
      const { left, top } = canvas.getBoundingClientRect();
      // The place between the fingers stays where it is.
      const [px, py] = [event.clientX - left, event.clientY - top];
      void flow.setViewport({ x: px - ((px - x) * next) / zoom, y: py - ((py - y) * next) / zoom, zoom: next });
    }
    canvas.addEventListener('wheel', pinch, { capture: true, passive: false });
    return () => canvas.removeEventListener('wheel', pinch, { capture: true });
  });
  const places = $derived(nodes.filter((n) => n.kind === 'agent' || n.kind === 'tool').map((n) => {
    const agent = studio.agents.find((a) => a.id === n.agent);
    return { node: n, name: n.use?.name ?? agent?.name ?? '', owner: n.use ? agent?.name ?? '' : '', icon: n.use ? iconOf(n.use) : iconOfAgent(agent ?? { kind: 'model' }) };
  }).filter((p) => `${p.name} ${p.owner}`.toLowerCase().includes(wanted.trim().toLowerCase())));
  function go({ node }: { node: GraphNode }) {
    finding?.hidePopover();
    const base = nodes.find((n) => n.id === node.parent);
    void flow.setCenter((base?.x ?? 0) + node.x + (node.use ? TOOL : AGENT) / 2, (base?.y ?? 0) + node.y + 60, { zoom: 1, duration: slow });
    studio.node = node.id;
  }
  async function note() {
    const box = here!.closest('.svelte-flow')!.getBoundingClientRect();
    studio.addNote(flow.screenToFlowPosition({ x: box.left + 60, y: box.top + 60 }));
    await tick();
  }
  const add = () => { const { agent } = studio.partOf(studio.node); studio.adding = { agent: agent?.id ?? studio.root! }; };
  function tidy() { studio.change(studio.root!, { place: {} }); setTimeout(() => fit(slow), 60); }
  function key(event: KeyboardEvent) {
    if (studio.opened || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as HTMLElement).tagName)) return;
    const letter = event.key.toLowerCase();
    const run = (work: () => void) => { event.preventDefault(); work(); };
    if (event.altKey || event.metaKey) return;
    if (event.ctrlKey) {
      if (letter === 'f') return run(() => finding?.showPopover());
      if (letter === 'enter' && onrun) return run(onrun);
      if (fixed) return;
      if (letter === 'z') run(() => (event.shiftKey ? studio.redo() : studio.undo()));
      else if (letter === 'y') run(() => studio.redo());
      else if (letter === 'd') run(() => { const { agent, use } = studio.partOf(studio.node); if (agent && !use) void studio.duplicate(agent.id); });
      return;
    }
    if (letter === '1') run(() => fit(slow));
    else if (letter === '0') run(() => void flow.setZoom(1, { duration: slow }));
    else if (letter === '+') run(() => void flow.zoomIn({ duration: slow }));
    else if (letter === '-') run(() => void flow.zoomOut({ duration: slow }));
    else if (fixed) return;
    else if (event.shiftKey && letter === 's') run(() => void note());
    else if (letter === 'n') run(add);
    else if (letter === 'd') run(() => studio.flip(studio.node));
    else if (letter === 'p') run(() => studio.flipPin(studio.node));
    else if (letter === 'f2') run(() => (studio.opened = studio.partOf(studio.node).agent ? studio.node : null));
    else if (letter === 'delete') run(() => studio.removeChosen());
  }
</script>

<svelte:window onkeydown={key} />
<span hidden bind:this={here}></span>
{#snippet tool(icon: 'fit' | 'zoomin' | 'zoomout' | 'undo' | 'redo' | 'tidy' | 'plus' | 'note', label: string, keys: string, work: () => void, disabled = false)}
  <button class="icon" aria-label={label} title={`${label} (${keys})`} {disabled} onclick={work}><Icon name={icon} /></button>
{/snippet}
<Panel position="bottom-left">
  <div class="bar">
    {@render tool('fit', text.fit, '1', () => fit(slow))}
    {@render tool('zoomin', text.zoomIn, '+', () => void flow.zoomIn({ duration: slow }))}
    {@render tool('zoomout', text.zoomOut, '-', () => void flow.zoomOut({ duration: slow }))}
    {#if !plain}
      {@render tool('undo', text.undo, 'Ctrl+Z', () => studio.undo(), !studio.canUndo)}
      {@render tool('redo', text.redo, 'Ctrl+Y', () => studio.redo(), !studio.canRedo)}
      {@render tool('tidy', text.tidy, text.tidyHelp, tidy, fixed || !Object.keys(studio.open?.place ?? {}).length)}
    {/if}
  </div>
</Panel>
{#if !plain}
  <Panel position="top-right">
    <div class="bar down">
      {@render tool('plus', text.add, 'N', add, fixed)}
      <button class="icon" aria-label={text.find} title={`${text.find} (Ctrl+F)`} popovertarget="find-part"><Icon name="search" /></button>
      <div id="find-part" class="menu" popover aria-label={text.find} bind:this={finding} ontoggle={(e) => { if (e.newState === 'open') { wanted = ''; finding!.querySelector('input')!.focus(); } }}>
        <input type="search" aria-label={text.findHint} placeholder={text.findHint} bind:value={wanted} onkeydown={(e) => { if (e.key === 'Enter' && places[0]) go(places[0]); }} />
        <div class="scroll all">{#each places as place (place.node.id)}<button class="plain row" onclick={() => go(place)}><Icon name={place.icon} /><span>{place.name}</span><span class="muted">{place.owner}</span></button>{:else}<p class="muted">{strings.chats.nothing}</p>{/each}</div>
      </div>
      {@render tool('note', text.note, 'Shift+S', () => void note(), fixed)}
    </div>
  </Panel>
{/if}

<style>
  .bar { display: flex; gap: 8px; }
  .down { flex-direction: column; }
  @container canvas (max-height: 360px) { .down { flex-direction: row; } }
  .bar > button { width: 36px; min-height: 36px; background: var(--panel); color: var(--text); border-color: var(--line); }
  .bar > button:hover:not(:disabled) { background: var(--hover); }
  .bar > button:disabled { opacity: 1; color: var(--muted); }
  .bar > button:disabled :global(svg) { opacity: 0.5; }
  .menu[popover] { width: 300px; margin: 0 8px; position-area: left span-bottom; }
  input { width: 100%; }
  .all { max-height: 320px; margin-top: 4px; }
  .row .muted { margin-left: auto; font-size: 13px; }
  p { padding: 8px 10px; }
</style>
