<script lang="ts">
  import { iconOfStep, linesOf, saidIn, span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Run } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  /** Everything a run did, in order: who, what was asked, and what came back. */
  let { studio, run }: { studio: Studio; run: Run } = $props();
  const text = strings.agents;
  const live = $derived(run.ended === null);
  let now = $state(Date.now());
  $effect(() => {
    if (!live) return;
    const timer = setInterval(() => (now = Date.now()), 200);
    return () => clearInterval(timer);
  });
  const lines = $derived(linesOf(run.steps, now));
  let list = $state<HTMLElement>();
  // The newest step stays in sight.
  $effect(() => { void run.steps.length; if (live && list) list.scrollTop = list.scrollHeight; });
</script>

<ol class="scroll" data-content bind:this={list}>
  {#each lines as { step, depth, ms } (step.id)}
    {const { got, gave } = $derived(saidIn(step))}
    <li><button class={['plain', 'line', step.state]} aria-current={studio.step === step.id ? 'true' : undefined} onclick={() => studio.pick(step.id)}>
      <span class="who" style:padding-left="{Math.min(depth, 4) * 14}px"><Icon name={iconOfStep(step)} /><span class="hidden-label">{text.stepKinds[step.kind]}</span> <span class="name">{step.name}</span></span>
      <span class="what">
        {#if got}<span class="got">{got}</span>{/if}
        {#if step.error}<span class="bad">{step.error}</span>
        {:else if step.kind === 'model' && !gave}<span class="muted">{step.state === 'running' ? text.thinks : ''}</span>
        {:else if gave}<span class={{ calls: step.kind === 'model' && gave.calls }}>{gave.calls ? text.calls(gave.text) : gave.text}</span>
        {:else if step.state === 'done' && step.kind === 'tool'}<span class="muted">{text.nothingBack}</span>{/if}
      </span>
      <span class="facts">
        {#if step.tokensOut !== undefined}<span title={text.tokens(step.tokensIn ?? 0, step.tokensOut)}>{text.tokensShort((step.tokensIn ?? 0) + step.tokensOut)}</span>{/if}
        <span class="ms">{step.pinned ? text.pinned : step.state === 'done' || step.state === 'running' ? span(ms) : text.states[step.state]}</span>
      </span>
    </button></li>
  {/each}
</ol>

<style>
  ol { flex: 1 1 0; min-width: 0; margin: 0; padding: 6px 8px 12px; list-style: none; container-type: inline-size; }
  .line { display: grid; grid-template-columns: minmax(120px, 24%) minmax(0, 1fr) auto; align-items: center; gap: 14px; width: 100%; min-height: 32px; padding: 0 12px; border: 0; text-align: left; font-size: 14px; }
  .line[aria-current], .line[aria-current]:hover { background: var(--selected); }
  .line:focus-visible { outline-offset: -2px; }
  .who { min-width: 0; display: flex; align-items: center; gap: 8px; }
  .who :global(svg) { flex: none; width: 16px; height: 16px; color: var(--muted); }
  .running .who :global(svg) { color: var(--gpu-text); }
  .waiting .who :global(svg) { color: var(--spill-text); }
  :is(.failed, .refused) .who :global(svg) { color: var(--danger); }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
  .what { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .got { margin-right: 10px; font: 12px var(--mono); color: var(--muted); }
  .calls { color: var(--muted); }
  .bad { color: var(--danger); }
  .facts { display: flex; gap: 14px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .ms { min-width: 48px; text-align: right; }
  .waiting .ms { color: var(--text); font-weight: 600; }
  :is(.failed, .refused) .ms { color: var(--danger); }
  /* Little room: what happened stands below the name. */
  @container (max-width: 460px) {
    .line { grid-template-columns: minmax(0, 1fr) auto; gap: 0 10px; padding: 4px 10px; }
    .what { grid-row: 2; grid-column: 1 / -1; padding-left: 24px; font-size: 13px; }
    .what:empty { display: none; }
  }
</style>
