<script lang="ts">
  import { calledBy } from '../lib/artifacts.ts';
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
  const name = $derived(labelOf(['create_file', 'edit_file'].includes(step.tool) ? `own/${step.tool}` : step.tool));
  const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
  /** These only make or change a file of this chat. Nobody has to be asked for that. */
  const ofFile = $derived(step.tool === 'create_file' || step.tool === 'edit_file');
  /** Nothing was replaced, so the new words came at the end. */
  const adds = $derived(step.tool === 'edit_file' && !/^old: *\S/m.test(step.input));
  const failed = $derived(step.state === 'failed' || (ofFile && !step.file));
  const title = $derived(ofFile && step.file ? (step.tool === 'edit_file' ? strings.chat.changedFile : strings.chat.madeFile)(calledBy(step.file.name, step.file.as), seconds(step.ms))
    : capital(failed ? text.failed(name) : step.state === 'refused' ? text.refused(name) : step.state === 'unused' ? text.unused(name) : step.state === 'stopped' ? text.stopped(name) : text.used(name, seconds(step.ms))));
  const about = $derived(step.input.split('\n').map((line) => line.replace(/^\w+: /, '')).join(', '));
</script>

{#if step.state === 'asks'}
  <div class="asks" role="group" aria-label={text.may(name)}>
    <p><Icon name={iconOf(useOf(step.tool))} vivid /><span>{text.may(name)}</span></p>
    <pre class="scroll">{step.input || text.nothing}</pre>
    <div><button class="primary" onclick={() => onallow?.(true)}>{text.allow}</button><button onclick={() => onallow?.(false)}>{text.refuse}</button>{#if !ofSkills(useOf(step.tool).name)}<button class="plain" onclick={() => onallow?.(true, step.tool)}>{text.always}</button>{/if}</div>
  </div>
{:else if step.state === 'runs' || partly}
  <p class="muted runs" role="status"><Mark size={20} does="thinks" /><span class="what">{partly ? text.reading(partly.part, partly.of) : text.runs(name)}</span><span class="line">{about}</span>{#if step.by}<span class="free">{text.allowed[step.by]}</span>{/if}</p>
{:else}
  <!-- A change of a file is short, and what was changed is what somebody wants to see. -->
  <details open={step.tool === 'edit_file'}>
    <summary><Icon name="right" /><span class={['what', { error: failed }]}>{title}</span>{#if !ofFile}<span class="line">{about}</span>{/if}</summary>
    <dl>
      <dt>{text.tool}</dt><dd>{capital(name)}</dd>
      <dt>{text.permission}</dt><dd>{ofFile ? (step.tool === 'edit_file' ? text.allowed.edit : text.allowed.file) : step.state === 'refused' ? text.allowed.no : step.state === 'unused' ? text.allowed.open : text.allowed[step.by ?? 'none']}</dd>
      <!-- What didn’t run has no result. -->
      {#if !['refused', 'unused', 'stopped'].includes(step.state ?? '')}<dt>{text.result}</dt><dd class={{ error: failed }}>{ofFile ? (step.file ? (step.tool === 'edit_file' ? (adds ? strings.chat.toolAdded : strings.chat.toolChanged) : strings.chat.toolMade)(calledBy(step.file.name, step.file.as), step.file.lines) : step.output ?? strings.chat.toolFailed) : failed ? text.didNot : step.output ? (step.output.trim().length <= 80 && !step.output.trim().includes('\n') ? step.output.trim() : text.cameBack(step.output.length)) : text.cameNothing}</dd>{/if}
    </dl>
    <p class="raw">{text.sent}</p><pre class="scroll">{step.input.replace(/^old: *\n/m, '') || text.nothing}</pre>
    {#if step.output && !(ofFile && step.file)}<p class="raw">{failed ? text.why : text.back}</p><pre class="scroll">{step.output}</pre>{/if}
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
  .free { flex: none; margin-left: auto; font-size: 13px; }
  dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 16px; margin: 2px 0 6px; padding-left: 24px; font-size: 14px; }
  dd { margin: 0; color: var(--text); overflow-wrap: anywhere; }
  dd.error { color: var(--danger); }
  .raw { margin: 8px 0 4px; padding-left: 24px; font-size: 13px; }
  .raw + pre { margin-left: 24px; }
  pre { max-height: 240px; margin: 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; color: var(--text); }
</style>
