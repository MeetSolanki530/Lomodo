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
  /** Of the whole column, in percent. */
  let height = $state(46);
  let box = $state<HTMLElement>();
  const limit = (percent: number) => (height = Math.round(Math.min(80, Math.max(25, percent))));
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
    <div class="column chat"><Try {studio} /></div>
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
  .handle:hover, .handle:focus-visible { background: var(--action); clip-path: inset(3px 0); outline: none; }
  .column { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .chat { flex: 0 0 36%; max-width: 560px; border-right: 1px solid var(--line); }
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
  @media (max-width: 860px) { .dock { height: auto !important; flex-direction: column; } .chat { flex: none; height: 380px; max-width: none; border-right: 0; } .steps { border-top: 1px solid var(--line); } .handle { display: none; } }
</style>
