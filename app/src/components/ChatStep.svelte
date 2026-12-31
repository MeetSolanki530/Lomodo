<script lang="ts">
  import { iconOf } from '../lib/agents/graph.ts';
  import type { Step } from '../lib/backend/types.ts';
  import { seconds } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import { labelOf, ofSkills, useOf } from '../lib/tools.ts';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';

  /** One tool in an answer: the question whether it may run, what it was asked, and what came back. */
  let { step, partly = null, onallow }: { step: Step; /** A long result is being read. */ partly?: { part: number; of: number } | null; onallow?: (yes: boolean, key?: string) => void } = $props();
  const text = strings.tools;
  const name = $derived(labelOf(step.tool));
  const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
  const about = $derived(step.input.split('\n').map((line) => line.replace(/^\w+: /, '')).join(', '));
</script>

{#if step.state === 'asks'}
  <div class="asks" role="group" aria-label={text.may(name)}>
    <p><Icon name={iconOf(useOf(step.tool))} vivid /><span>{text.may(name)}</span></p>
    <pre class="scroll">{step.input || text.nothing}</pre>
    <div><button class="primary" onclick={() => onallow?.(true)}>{text.allow}</button><button onclick={() => onallow?.(false)}>{text.refuse}</button>{#if !ofSkills(useOf(step.tool).name)}<button class="plain" onclick={() => onallow?.(true, step.tool)}>{text.always}</button>{/if}</div>
  </div>
{:else if step.state === 'runs' || partly}
  <p class="muted runs" role="status"><Mark size={20} does="thinks" /><span class="what">{partly ? text.reading(partly.part, partly.of) : text.runs(name)}</span><span class="line">{about}</span></p>
{:else}
  <details>
    <summary><Icon name="right" /><span class={['what', { error: step.state === 'failed' }]}>{step.state === 'failed' ? capital(text.failed(name)) : step.state === 'refused' ? capital(text.refused(name)) : step.state === 'unused' ? capital(text.unused(name)) : step.state === 'stopped' ? capital(text.stopped(name)) : text.used(name, seconds(step.ms))}</span><span class="line">{about}</span></summary>
    <div class="call"><p>{text.sent}</p><pre class="scroll">{step.input || text.nothing}</pre>{#if step.output}<p>{step.state === 'failed' ? text.why : text.back}</p><pre class="scroll">{step.output}</pre>{/if}</div>
  </details>
{/if}

<style>
  .asks { display: grid; gap: 10px; max-width: 560px; margin-bottom: 14px; padding: 12px 14px; border: 1px solid var(--action); border-radius: 8px; }
  .asks p { display: flex; align-items: center; gap: 9px; font-weight: 600; }
  .asks div { display: flex; flex-wrap: wrap; gap: 8px; }
  .runs { display: flex; align-items: center; gap: 10px; min-height: 28px; margin-bottom: 8px; }
  details { margin-bottom: 10px; color: var(--muted); }
  summary { display: flex; align-items: center; gap: 8px; max-width: 100%; width: fit-content; padding: 4px 0; list-style: none; cursor: pointer; }
  summary :global(svg) { flex: none; transition: transform 120ms; }
  details[open] summary :global(svg) { transform: rotate(90deg); }
  .what { flex: none; }
  .line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; opacity: 0.85; }
  .call { display: grid; gap: 6px; padding: 2px 0 4px 24px; font-size: 13px; }
  pre { max-height: 240px; margin: 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; color: var(--text); }
</style>
