<script lang="ts">
  import { span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, RunSummary } from '../../lib/backend/agents.ts';
  import { date } from '../../lib/format.ts';
  import { edge } from '../../lib/edge.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import Graph from './Graph.svelte';
  import Media from './Media.svelte';
  import StepDetails from './StepDetails.svelte';
  import Steps from './Steps.svelte';

  /** Every run of this agent, also those of other apps: the list on the left, and the chosen one with its graph and steps. */
  let { studio, root }: { studio: Studio; root: Agent } = $props();
  const text = strings.agents;
  let wanted = $state<'all' | RunSummary['state']>('all');
  const mine = $derived(studio.runs.filter((r) => r.agentId === root.id));
  const shown = $derived(mine.filter((r) => wanted === 'all' || r.state === wanted));
  const run = $derived(studio.past);
  const step = $derived(run?.steps.find((s) => s.id === studio.step) ?? null);
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const when = (r: RunSummary) => `${date(r.began)}, ${time.format(r.began)}`;
  $effect(() => { if (!studio.past && mine[0]) void studio.openPast(mine[0]); });
</script>

<div class="work">
  <section class="list" aria-label={text.allRuns} {@attach edge('runs')}>
    <div class="top"><h2>{text.allRuns}</h2>
      <select aria-label={text.filter} bind:value={wanted}><option value="all">{text.everyResult}</option>{#each ['done', 'failed', 'stopped', 'waiting', 'running'] as const as state}<option value={state}>{text.states[state]}</option>{/each}</select></div>
    <div class="scroll rows" data-content>
      {#each shown as one (one.id)}
        <button class="plain run" aria-current={run?.id === one.id ? 'true' : undefined} onclick={() => studio.openPast(one)}>
          <span class="line"><strong>{when(one)}</strong><span class="muted">{one.by === 'api' ? text.byApi : text.byApp}</span></span>
          <span class="question">{one.input || one.output}</span>
          <span class="muted"><span class={one.state}>{text.states[one.state]}</span>{one.ended ? `, ${span(one.ended - one.began)}` : ''}</span>
        </button>
      {:else}<p class="muted">{mine.length ? strings.chats.nothing : text.noRuns}</p>{/each}
    </div>
    <p class="foot muted">{text.kept}</p>
  </section>
  {#if run}
    <div class="shown">
      <header>
        <strong data-content>{when(run)}</strong><span class="muted" data-content>{run.ended ? `${span(run.ended - run.began)}, ` : ''}{text.tokens(run.tokensIn, run.tokensOut)}</span>
        <span class="buttons">
          <button class="opener" disabled={studio.busy} title={text.repeatHelp} onclick={() => studio.repeat(run)}><Icon name="retry" />{text.repeat}</button>
          <button class="opener" title={text.toEditorHelp} onclick={() => studio.toEditor(run)}><Icon name="edit" />{text.toEditor}</button>
          <button class="plain icon" aria-label={text.removeRun} title={text.removeRun} disabled={!run.ended} onclick={async () => { await studio.forgetRun(run.id); }}><Icon name="remove" /></button>
        </span>
      </header>
      {#key run.id}<Graph {studio} {root} past={run} />{/key}
      <div class="below">
        <div class="talk scroll">
          <div class="asked">{#if run.given.length}<Media {run} refs={run.given} />{/if}<p data-content>{run.input}</p></div>
          {#if run.error}<p class="error" data-content>{run.error}</p>{/if}
          {#if run.output}<div class="said" data-content><Formatted source={run.output} /></div>{/if}
        </div>
        <Steps {studio} {run} />
        {#if step}<div class="details">{#key step.id}<StepDetails {studio} {run} {step} fixed />{/key}</div>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .work { flex: 1; min-height: 0; display: flex; }
  .list { flex: none; width: 310px; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  .top { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 56px; padding: 0 12px 0 18px; }
  .top select { font-size: 14px; }
  .rows { flex: 1; }
  .rows p { padding: 12px 18px; }
  .run { display: grid; gap: 1px; width: 100%; padding: 9px 14px 10px 18px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; text-align: left; font-size: 14px; }
  .run[aria-current], .run[aria-current]:hover { background: var(--selected); }
  .run:focus-visible { outline-offset: -2px; }
  .run .muted { font-size: 13px; }
  .line { display: flex; justify-content: space-between; gap: 8px; font-variant-numeric: tabular-nums; }
  .question { overflow: hidden; text-overflow: ellipsis; }
  .done { color: var(--gpu-text); }
  .waiting { color: var(--text); font-weight: 600; }
  .failed { color: var(--danger); }
  .foot { flex: none; padding: 10px 18px; border-top: 1px solid var(--line); font-size: 13px; }
  .shown { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 12px 8px 18px; border-bottom: 1px solid var(--line); font-size: 14px; font-variant-numeric: tabular-nums; }
  header .muted { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .buttons { display: flex; gap: 8px; margin-left: auto; }
  .below { flex: none; height: 42%; min-height: 200px; display: flex; border-top: 1px solid var(--line); }
  .talk { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; border-right: 1px solid var(--line); }
  .asked { align-self: flex-end; max-width: 88%; padding: 8px 12px; background: var(--hover); border-radius: 8px; font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .said { --size: 14px; }
  .details { flex: 1 1 0; min-width: 0; display: flex; border-left: 1px solid var(--line); }
  @media (max-width: 860px) { .work { display: block; overflow-y: auto; } .list { width: 100%; max-height: 260px; border-right: 0; border-bottom: 1px solid var(--line); } .shown { height: 800px; } header { flex-wrap: wrap; } }
</style>
