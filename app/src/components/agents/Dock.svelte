<script lang="ts">
  import { span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import { follow } from '../../lib/edge.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import StepDetails from './StepDetails.svelte';
  import Steps from './Steps.svelte';
  import Try from './Try.svelte';

  /** Below the canvas: the conversation, what happened in it step by step, and the chosen step. */
  let { studio }: { studio: Studio } = $props();
  const text = strings.agents;
  const run = $derived(studio.run);
  let now = $state(Date.now());
  $effect(() => {
    if (!studio.busy) return;
    const timer = setInterval(() => (now = Date.now()), 500);
    return () => clearInterval(timer);
  });
  const facts = $derived(run ? `${text.states[run.state]}, ${span((run.ended ?? now) - run.began)}, ${text.tokens(run.tokensIn, run.tokensOut)}` : '');
  const kept = (name: string) => Number(localStorage.getItem(name)) || 0;
  /** Of the whole column, in percent. */
  let height = $state(kept('dock-height') || 46);
  /** Of the chat, in percent. 0 is the usual one, which does not grow endlessly on a wide screen. */
  let width = $state(kept('dock-chat'));
  let box = $state<HTMLElement>();
  const between = (percent: number, least: number, most: number) => Math.round(Math.min(most, Math.max(least, percent)));
  const limit = (percent: number) => { height = between(percent, 25, 80); localStorage.setItem('dock-height', String(height)); };
  /** The head of the logs has a choice and a button, which must stay whole. */
  const LOGS = 360;
  const widen = (percent: number) => { width = between(percent, 20, Math.min(80, 100 - (LOGS / box!.clientWidth) * 100)); localStorage.setItem('dock-chat', String(width)); };
  /** The line between the chat and the logs. */
  function dragAcross(event: PointerEvent) {
    const { left, width: all } = box!.getBoundingClientRect();
    const off = event.clientX - (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect().right;
    follow(event, 'ew-resize', (e) => widen(((e.clientX - off - left) / all) * 100));
  }
  function keyAcross(event: KeyboardEvent) {
    const by = { ArrowRight: 5, ArrowLeft: -5 }[event.key];
    if (by) { event.preventDefault(); widen((width || 36) + by); }
  }
  function usual() { width = 0; localStorage.removeItem('dock-chat'); }
  function drag(event: PointerEvent) {
    // The bars with the headings can be taken too, but not what is pressed or chosen in them.
    if ((event.target as HTMLElement).closest('button, input, select, label, a')) return;
    const { bottom, height: all } = box!.parentElement!.getBoundingClientRect();
    const off = event.clientY - box!.getBoundingClientRect().top;
    follow(event, 'ns-resize', (e) => limit(((bottom - e.clientY + off) / all) * 100));
  }
  /** The bar above the chat belongs to another part, so it is found here. */
  function dragBar(event: PointerEvent) {
    const bar = (event.target as HTMLElement).closest('.column > header, .column > .bar');
    if (bar && box!.contains(bar)) drag(event);
  }
  function key(event: KeyboardEvent) {
    const by = { ArrowUp: 5, ArrowDown: -5 }[event.key];
    if (by) { event.preventDefault(); limit(height + by); }
  }
</script>

{#if studio.logs}
  <section class="dock" aria-label={text.logs} style:height="{height}%" bind:this={box} onpointerdown={dragBar}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex (a separator that moves is one of the controls of ARIA) -->
    <div class="handle" role="separator" tabindex="0" aria-orientation="horizontal" aria-label={text.size} aria-valuenow={height} aria-valuemin="25" aria-valuemax="80" onpointerdown={drag} onkeydown={key}></div>
    <div class={['column', 'chat', { own: width }]} style:--wide={width ? `${width}%` : undefined}><Try {studio} />
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex (as above) -->
      <div class="handle across" role="separator" tabindex="0" aria-orientation="vertical" aria-label={text.width} title={text.widthHelp} aria-valuenow={width || 36} aria-valuemin="20" aria-valuemax="80" onpointerdown={dragAcross} onkeydown={keyAcross} ondblclick={usual}></div>
    </div>
    <div class="column steps">
      <header>
        <h2>{text.logs}</h2><span class="muted" data-content>{facts}</span>
        <label title={text.stepwiseHelp}><input type="checkbox" bind:checked={studio.stepwise} disabled={studio.busy} />{text.stepwise}</label>
        <button class="plain icon" aria-label={text.fold} title={text.fold} onclick={() => (studio.logs = false)}><Icon name="down" /></button>
      </header>
      <div class="both">
        {#if run?.steps.length}<Steps {studio} {run} />{:else}<p class="muted empty">{text.noLogs}</p>{/if}
        {#if run && studio.shownStep}<div class="details">{#key studio.step}<StepDetails {studio} {run} step={studio.shownStep} />{/key}</div>{/if}
      </div>
    </div>
  </section>
{:else}
  <button class="plain closed" aria-expanded="false" onclick={() => (studio.logs = true)}><span class="title">{text.logs}</span><span class="muted" data-content>{facts || text.canvasHelp}</span><Icon name="rising" /></button>
{/if}

<style>
  /* The canvas above keeps enough room for a graph that can be read. */
  .dock { position: relative; flex: none; min-height: 220px; max-height: calc(100% - 210px); display: flex; border-top: 1px solid var(--line); background: var(--surface); }
  .dock :global(.column > :is(header, .bar)) { cursor: ns-resize; user-select: none; }
  .dock :global(.column > :is(header, .bar) :is(button, label, input, select)) { cursor: pointer; }
  .handle { position: absolute; z-index: 2; inset: -6px 0 auto; height: 12px; cursor: ns-resize; touch-action: none; }
  /* The line is drawn apart: cutting the handle itself also cuts where it can be taken. */
  .handle::after { content: ''; position: absolute; inset: 5px 0; background: var(--action); opacity: 0; }
  .handle:is(:hover, :focus-visible, :global(.held))::after { opacity: 1; }
  .handle:focus-visible { outline: none; }
  .handle.across { inset: 0 -11px 0 auto; width: 16px; height: auto; cursor: ew-resize; }
  .handle.across::after { inset: 0 10px 0 4px; }
  .column { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .chat { flex: 0 0 36%; max-width: 560px; position: relative; border-right: 1px solid var(--line); }
  .chat.own { flex: 0 1 var(--wide); max-width: none; }
  .steps { flex: 1; min-width: 360px; }
  header { flex: none; display: flex; align-items: center; gap: 14px; min-height: 44px; padding: 0 8px 0 20px; border-bottom: 1px solid var(--line); font-size: 13px; font-variant-numeric: tabular-nums; }
  header span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  header label { flex: none; margin-left: auto; }
  h2 { font-size: 14px; }
  .both { flex: 1; min-height: 0; display: flex; }
  .details { flex: 0 0 46%; min-width: 0; min-height: 0; display: flex; border-left: 1px solid var(--line); }
  .empty { margin: auto; padding: 20px; text-align: center; font-size: 14px; }
  .closed { flex: none; display: flex; align-items: center; gap: 14px; min-height: 40px; padding: 0 14px 0 20px; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: var(--surface); text-align: left; font-size: 13px; }
  .title { font-size: 14px; font-weight: 650; }
  .closed .muted { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  @media (max-width: 1180px) { .both { flex-direction: column; } .details { flex: 1 1 60%; border-left: 0; border-top: 1px solid var(--line); } }
  @media (max-width: 860px) { .dock { height: 58% !important; min-height: 0; max-height: 58%; flex-direction: column; overflow-y: auto; } .steps { flex: none; min-height: 320px; } .chat, .chat.own { flex: none; height: 100%; max-width: none; border-right: 0; } .steps { min-width: 0; border-top: 1px solid var(--line); } .handle { display: none; } }
</style>
