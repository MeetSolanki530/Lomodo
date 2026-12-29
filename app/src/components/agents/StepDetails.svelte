<script lang="ts">
  import { nodeOf, span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { ModelInput, ModelOutput, Run, Step } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import Json from './Json.svelte';
  import Media from './Media.svelte';

  /** One step: what went in, what came out, and the way to try it again. */
  let { studio, run, step, fixed = false }: { studio: Studio; run: Run; step: Step; /** Only to look at. */ fixed?: boolean } = $props();
  const text = strings.agents;
  const at = $derived(run.steps.indexOf(step));
  const input = $derived(step.kind === 'model' ? step.input as ModelInput : null);
  const output = $derived(step.kind === 'model' ? step.output as ModelOutput : null);
  const facts = $derived([
    run.design.find((a) => a.id === step.agent)?.name, text.states[step.state], ...(step.pinned ? [text.pinned] : []), ...(step.ended ? [span(step.ended - step.began)] : []),
    ...(step.tokensOut !== undefined ? [text.tokens(step.tokensIn ?? 0, step.tokensOut)] : []), ...(step.perSecond ? [text.speed(step.perSecond)] : []), ...(step.first !== undefined ? [text.first(span(step.first))] : []),
  ]);
  // Only a step of the agent that talks with the user can start a new run.
  const parent = $derived(run.steps.find((s) => s.id === step.parent));
  const canRepeat = $derived(!fixed && (step.kind === 'model' || step.kind === 'tool') && parent?.parent === null && step.ended !== null && !studio.busy);
  const settings = $derived(!fixed && studio.partOf(nodeOf(step)).agent ? nodeOf(step) : null);
  let changed = $state<string | null>(null);
  const words = (content: unknown) => (typeof content === 'string' ? content : Array.isArray(content) ? content.map((p: { text?: string }) => p.text ?? '').filter(Boolean).join('\n') : '');
  const refs = (content: unknown) => (Array.isArray(content) ? (JSON.stringify(content).match(/media:\d+/g) ?? []) : []);
  const lastQuestion = $derived(input?.messages.findLastIndex((m) => m.role === 'user' && typeof m.content === 'string') ?? -1);

  function again() {
    if (step.kind === 'tool') return studio.start({ input: '', from: { run: run.id, step: step.id, output: changed ?? String(step.output ?? '') } });
    const messages = $state.snapshot(input!.messages) as Record<string, unknown>[];
    if (changed !== null && lastQuestion >= 0) messages[lastQuestion] = { ...messages[lastQuestion], content: changed };
    return studio.start({ input: '', from: { run: run.id, step: step.id, messages } });
  }
</script>

<div class="scroll details">
  <div class="top">
    <h2 data-content>{text.stepKinds[step.kind]} {step.name}</h2>
    {#if settings}<button class="plain icon" aria-label={text.openPart(step.name)} title={text.openPart(step.name)} onclick={() => { studio.node = settings; studio.opened = settings; }}><Icon name="edit" /></button>{/if}
    <button class="plain icon" aria-label={text.previous} title={text.previous} disabled={at <= 0} onclick={() => studio.pick(run.steps[at - 1]!.id)}><Icon name="rising" /></button>
    <button class="plain icon" aria-label={text.next} title={text.next} disabled={at >= run.steps.length - 1} onclick={() => studio.pick(run.steps[at + 1]!.id)}><Icon name="falling" /></button>
  </div>
  <p class="muted facts" data-content>{facts.filter(Boolean).join(', ')}</p>
  {#if step.error}<p class="error" data-content>{step.error}</p>{/if}

  {#if output}
    <h3>{text.parts.output}</h3>
    {#if output.thinking}<details open={!output.text && !output.calls.length}><summary>{text.thought}</summary><div class="muted said" data-content><Formatted source={output.thinking} live={step.state === 'running'} /></div></details>{/if}
    {#if output.text}<div class="said" data-content><Formatted source={output.text} live={step.state === 'running'} /></div>{/if}
    {#each output.calls as call (call.id)}<p class="call" data-content><strong>{call.name}</strong></p><Json value={call.input} label={text.arguments} />{/each}
  {/if}

  {#if input}
    <h3>{text.parts.input}</h3>
    <ol class="messages">
      {#each input.messages as message, i}
        <li>
          <span class="role">{text.roles[String(message.role)] ?? message.role}{message.name ? ` ${message.name}` : ''}</span>
          {#if refs(message.content).length}<Media {run} refs={refs(message.content)} />{/if}
          {#if canRepeat && i === lastQuestion}<textarea class="scroll" aria-label={text.roles.user} value={changed ?? words(message.content)} oninput={(e) => (changed = e.currentTarget.value)}></textarea>
          {:else if words(message.content) && message.role === 'assistant'}<div class="said" data-content><Formatted source={words(message.content)} /></div>
          {:else if words(message.content)}<p class="plain-text" data-content>{words(message.content)}</p>{/if}
          {#each (message.tool_calls ?? []) as { function: { name: string; arguments: string } }[] as call}<code data-content>{call.function.name}({call.function.arguments})</code>{/each}
        </li>
      {/each}
    </ol>
    {#if input.tools.length}<details><summary>{text.parts.tools}</summary><Json value={input.tools} label={text.parts.tools} /></details>{/if}
    {#if Object.keys(input.settings).length}<details><summary>{text.parts.settings}</summary><Json value={input.settings} label={text.parts.settings} /></details>{/if}
  {:else}
    {#if step.input !== null && step.kind !== 'handoff'}<h3>{text.parts.input}</h3><Json value={step.input} label={text.parts.input} />{/if}
    {#if step.kind !== 'handoff' && !step.error}
      <h3>{text.parts.output}</h3>
      {#if step.media?.length}<Media {run} refs={step.media} />{/if}
      {#if canRepeat && step.kind === 'tool'}<textarea class="scroll result" aria-label={text.change} value={changed ?? String(step.output ?? '')} oninput={(e) => (changed = e.currentTarget.value)}></textarea>
      {:else if step.output && (step.kind === 'agent' || step.from === 'agent')}<div class="said" data-content><Formatted source={String(step.output)} /></div>
      {:else if step.output}<Json value={step.output} label={text.parts.output} />
      {:else}<p class="muted">{step.state === 'done' ? text.nothingBack : text.states[step.state]}</p>{/if}
    {/if}
  {/if}

  {#if canRepeat}<div class="again"><button onclick={again}>{text.again}</button><p class="muted">{text.againHelp}</p></div>{/if}
  {#if Object.keys(run.values).length > 1}<details><summary>{text.saved}</summary><Json value={run.values} label={text.saved} /></details>{/if}
  <details><summary>{text.parts.raw}</summary><Json value={$state.snapshot(step)} label={text.parts.raw} /></details>
</div>

<style>
  .details { flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 16px 20px 24px; }
  .details > :global(*) { flex: none; }
  .top { display: flex; align-items: center; gap: 2px; }
  h2 { flex: 1; min-width: 0; font-size: 16px; overflow-wrap: anywhere; }
  .top button { width: 28px; min-height: 28px; }
  .facts { font-size: 13px; font-variant-numeric: tabular-nums; }
  h3 { margin-top: 10px; font-size: 14px; font-weight: 650; }
  .messages { margin: 0; padding: 0; list-style: none; display: grid; }
  .messages li { display: grid; gap: 4px; padding: 8px 0; border-top: 1px solid var(--line); }
  .role { font-size: 13px; color: var(--muted); }
  .plain-text { font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .said { --text: 14px; }
  code { font-size: 12px; overflow-wrap: anywhere; }
  summary { width: fit-content; padding: 4px 0; font-size: 13px; color: var(--muted); cursor: pointer; }
  textarea { width: 100%; min-height: 56px; max-height: 260px; field-sizing: content; padding: 8px 10px; resize: vertical; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; font-size: 14px; }
  .result { font: 12px/1.5 var(--mono); }
  .again { display: grid; justify-items: start; gap: 6px; margin-top: 8px; }
  .again p { font-size: 13px; }
</style>
