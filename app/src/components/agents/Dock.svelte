<script lang="ts">
  import { span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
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
  const widen = (percent: number) => { width = between(percent, 20, 80); localStorage.setItem('dock-chat', String(width)); };
  /** The line between the chat and the logs. */
  function dragAcross(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    const { left, width: all } = box!.getBoundingClientRect();
    handle.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => widen(((e.clientX - left) / all) * 100);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
  }
  function keyAcross(event: KeyboardEvent) {
    const by = { ArrowRight: 5, ArrowLeft: -5 }[event.key];
    if (by) { event.preventDefault(); widen((width || 36) + by); }
  }
  function usual() { width = 0; localStorage.removeItem('dock-chat'); }
  function drag(event: PointerEvent) {
    const handle = event.currentTarget as HTMLElement;
    const { bottom, height: all } = box!.parentElement!.getBoundingClientRect();
    handle.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => limit(((bottom - e.clientY) / all) * 100);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
  }
  function key(event: KeyboardEvent) {
    const by = { ArrowUp: 5, ArrowDown: -5 }[event.key];
    if (by) { event.preventDefault(); limit(height + by); }
  }
</script>

{#if studio.logs}
  <section class="dock" aria-label={text.logs} style:height="{height}%" bind:this={box}>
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
  .dock { position: relative; flex: none; min-height: 220px; display: flex; border-top: 1px solid var(--line); background: var(--surface); }
  .handle { position: absolute; z-index: 2; inset: -4px 0 auto; height: 8px; cursor: ns-resize; touch-action: none; }
  .handle:hover, .handle:focus-visible, .handle:active { background: var(--action); clip-path: inset(3px 0); outline: none; }
  .handle.across { inset: 0 -5px 0 auto; width: 9px; height: auto; cursor: ew-resize; }
  .handle.across:is(:hover, :focus-visible, :active) { clip-path: inset(0 3px); }
  .column { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .chat { flex: 0 0 36%; max-width: 560px; position: relative; border-right: 1px solid var(--line); }
  .chat.own { flex-basis: var(--wide); max-width: none; }
  .steps { flex: 1; }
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
  @media (max-width: 860px) { .dock { height: auto !important; flex-direction: column; } .chat, .chat.own { flex: none; height: 380px; max-width: none; border-right: 0; } .steps { border-top: 1px solid var(--line); } .handle { display: none; } }
</style>
