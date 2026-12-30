<script lang="ts">
  import { iconOfStep } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Run, Step } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import Json from './Json.svelte';
  import Media from './Media.svelte';

  /** One call of a tool in the conversation: what it got, what came back, and the question whether it may run. */
  let { studio, run, step, details = true }: { studio: Studio; run: Run; step: Step; /** The step can be opened beside. */ details?: boolean } = $props();
  const text = strings.agents;
  const waits = $derived(step.state === 'waiting');
  let open = $state(false);
  let changed = $state<string | null>(null);
  let wrong = $state(false);
  const line = $derived(typeof step.input === 'string' ? step.input : Object.values((step.input ?? {}) as Record<string, unknown>).map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(', '));
  const given = $derived(JSON.stringify(step.input, null, 2));
  const time = $derived(step.ended === null ? '' : step.ended - step.began < 1000 ? `${step.ended - step.began} ms` : `${((step.ended - step.began) / 1000).toFixed(1)} s`);

  function decide(agree: boolean, always = false) {
    let input: unknown;
    if (agree && changed !== null && changed !== given) {
      try { input = JSON.parse(changed); wrong = false; } catch { wrong = true; return; }
    }
    void studio.decide(run.id, step.id, { agree, input, always });
  }
</script>

<div class={['call', step.state]}>
  <button class="plain head" aria-expanded={open || waits} onclick={() => (open = !open)}>
    <Icon name={iconOfStep(step)} />
    <span class="name">{step.kind === 'handoff' ? (waits ? text.handing(step.name) : text.handed(step.name)) : waits ? text.wants(step.name) : step.name}</span>
    {#if !open && !waits}<span class="line" data-content>{line}</span>{/if}
    <span class="state">{step.pinned ? text.pinned : step.state === 'done' ? time : text.states[step.state]}</span>
  </button>
  {#if waits}
    <div class="inside">
      {#if step.kind !== 'handoff'}
        <label for={`in-${step.id}`}>{text.arguments}</label>
        <textarea id={`in-${step.id}`} class="scroll" spellcheck="false" value={changed ?? given} oninput={(e) => { changed = e.currentTarget.value; wrong = false; }}></textarea>
        {#if wrong}<p class="error" role="alert">{text.badJson}</p>{/if}
      {/if}
      <div class="buttons">
        <button class="primary" onclick={() => decide(true)}>{text.allow}</button>
        <button onclick={() => decide(false)}>{text.refuse}</button>
        {#if step.kind !== 'handoff' && step.from !== 'agent' && !studio.stepwise}<button class="plain" onclick={() => decide(true, true)}>{text.always}</button>{/if}
      </div>
    </div>
  {:else if open}
    <div class="inside">
      {#if step.kind !== 'handoff'}
        <span class="label">{text.arguments}</span><Json value={step.input} label={text.arguments} />
        {#if step.error}<span class="label">{text.states[step.state]}</span><p class="error" data-content>{step.error}</p>
        {:else if step.state !== 'running' && step.from === 'agent'}<span class="label">{text.result}</span><div class="said" data-content><Formatted source={String(step.output ?? '')} /></div>
        {:else if step.state !== 'running'}<span class="label">{text.result}</span><Json value={step.output || text.nothingBack} label={text.result} />{/if}
      {/if}
      {#if details}<div><button class="plain more" onclick={() => studio.pick(step.id)}>{text.details}</button></div>{/if}
    </div>
  {/if}
  {#if step.media?.length}<div class="inside"><Media {run} refs={step.media} /></div>{/if}
</div>

<style>
  .call { border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
  .waiting { border-color: var(--spill); }
  .failed, .refused { border-color: var(--danger); }
  .head { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px; padding: 0 10px; border: 0; text-align: left; font-size: 14px; }
  .head :global(svg) { flex: none; }
  .name { flex: none; max-width: 70%; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
  .line { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); font-family: var(--mono); font-size: 12px; }
  .state { flex: none; margin-left: auto; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  :is(.failed, .refused) .state { color: var(--danger); }
  .inside { display: grid; gap: 6px; padding: 2px 10px 10px; }
  .inside :is(label, .label) { font-size: 13px; color: var(--muted); }
  .said { --size: 14px; }
  textarea { width: 100%; min-height: 60px; max-height: 260px; field-sizing: content; padding: 8px 10px; resize: vertical; background: var(--code); border: 1px solid var(--line-strong); border-radius: 4px; font: 12px/1.5 var(--mono); }
  .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
  .buttons .plain { padding: 4px 8px; }
  .more { min-height: 28px; margin-left: -8px; padding: 0 8px; border: 0; color: var(--action); font-size: 13px; }
</style>
