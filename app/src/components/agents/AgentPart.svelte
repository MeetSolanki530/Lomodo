<script lang="ts">
  import { span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, ModelInput, Run, Step } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import AgentSettings from './AgentSettings.svelte';
  import Json from './Json.svelte';
  import Panes from './Panes.svelte';
  import ToolCall from './ToolCall.svelte';

  /** An agent: the question it got, how it works, and its answer. It can run alone, without the agents before it. */
  let { studio, agent, step }: { studio: Studio; agent: Agent; /** Its last visit in the shown run. */ step: Step | null } = $props();
  const text = strings.agents;
  let json = $state<'text' | 'json'>('text');
  let part = $state<'main' | 'more'>('main');
  const trial = $derived(studio.trial?.agentId === agent.id ? studio.trial : null);
  const run = $derived<Run | null>(trial ?? (step ? studio.run : null));
  const own = $derived(trial ? trial.steps[0] ?? null : step);
  // svelte-ignore state_referenced_locally
  let question = $state(typeof step?.input === 'string' ? step.input : '');
  const busy = $derived(trial?.ended === null || studio.busy);
  const asked = $derived(run?.steps.findLast((s) => s.kind === 'model' && s.parent === own?.id)?.input as ModelInput | undefined);
  const did = $derived(run?.steps.filter((s) => s.parent === own?.id && s.kind !== 'model') ?? []);
  const answer = $derived(own?.output ?? (own?.state === 'running' ? (run?.steps.findLast((s) => s.kind === 'model' && s.parent === own.id)?.output as { text?: string } | undefined)?.text : null));
  const go = () => { if (question.trim() && !busy) void studio.tryAgent(agent.id, question); };
</script>

<Panes bind:json>
  {#snippet input()}
    {#if json === 'json'}{#if asked}<Json value={$state.snapshot(asked)} label={text.input} />{:else}<p class="muted">{text.notRun}</p>{/if}
    {:else}
      <label>{text.start}<textarea class="scroll" rows="4" placeholder={text.tryHint} bind:value={question} onkeydown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); go(); } }}></textarea></label>
      {#if run && Object.keys(run.values).length > 1}<div class="field"><span>{text.saved}</span><Json value={$state.snapshot(run.values)} label={text.saved} /></div>{/if}
    {/if}
  {/snippet}
  {#snippet tabs()}
    <span class="tabs" role="tablist" aria-label={text.settings}>{#each ['main', 'more'] as const as one}<button class="plain" role="tab" aria-selected={part === one} onclick={() => (part = one)}>{text.settingParts[one]}</button>{/each}</span>
    {#if busy && trial}<button onclick={() => studio.app.attempt(() => studio.app.backend.stopRun(trial.id))}>{text.stop}</button>
    {:else}<button class="primary opener" disabled={!question.trim() || busy} title={question.trim() ? 'Ctrl+Enter' : text.tryHint} onclick={go}><Icon name="play" />{text.runStep}</button>{/if}
  {/snippet}
  {#snippet settings()}{#key agent.id}<AgentSettings {studio} {agent} {part} />{/key}{/snippet}
  {#snippet output()}
    {#if json === 'json' && own}<Json value={$state.snapshot(own)} label={text.output} />
    {:else if run && own}
      <p class="muted facts" data-content>{text.states[own.state]}{own.ended ? `, ${span(own.ended - own.began)}` : ''}</p>
      {#if own.error}<p class="error" data-content>{own.error}</p>{/if}
      {#if answer}<div class="said" data-content><Formatted source={String(answer)} live={own.state === 'running'} /></div>{/if}
      {#if did.length}<div class="field"><span>{text.did}</span>{#each did as one (one.id)}<ToolCall {studio} {run} step={one} details={false} />{/each}</div>{/if}
    {:else}<p class="muted">{text.notRun}</p>{/if}
  {/snippet}
</Panes>

<style>
  .tabs { display: flex; align-self: stretch; }
  .tabs button { height: 48px; padding: 0 12px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; color: var(--muted); }
  .tabs [aria-selected='true'] { color: var(--text); font-weight: 600; border-bottom-color: var(--action); }
  .field { display: grid; gap: 6px; }
  .field > span { font-size: 13px; color: var(--muted); }
  .said { --size: 15px; }
  .facts { font-size: 13px; }
</style>
