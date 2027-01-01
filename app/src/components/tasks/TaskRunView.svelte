<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import type { ModelInput, ModelOutput, Run, Step } from '../../lib/backend/agents.ts';
  import type { TaskRun } from '../../lib/backend/types.ts';
  import { edge } from '../../lib/edge.ts';
  import { timeOf } from '../../lib/tasks.ts';
  import { strings } from '../../lib/strings.ts';
  import { labelOf } from '../../lib/tools.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import StateMark from './StateMark.svelte';

  /** One run on the whole page: at the left what it did, step by step, with its files, and at the right what came out. */
  let { app, run }: { app: App; run: TaskRun }  = $props();
  const text = strings.tasks;
  let parts = $state.raw<(Run | null)[]>([]);
  // Read again while it goes on.
  $effect(() => { const ids = run.runs; void run.doing; void run.state; let here = true; void Promise.all(ids.map((id) => app.backend.run(id).catch(() => null))).then((all) => { if (here) parts = all; }); return () => { here = false; }; });
  const steps = $derived(parts.flatMap((p) => p?.steps.filter((s) => s.kind !== 'agent') ?? []));
  let naming = $state<'' | 'file' | 'log'>('');
  async function rename(what: 'file' | 'log', name: string) { if (naming !== what) return; naming = ''; if (name.trim() && `${name.trim()}.md` !== run[what]) await app.attempt(() => app.backend.renameTaskFile(run.id, what, name)); }
  /** The log, when it is shown in place of the result. It is a file of its own, and nothing for the library. */
  let log = $state('');
  const openLog = () => app.attempt(async () => { log = log ? '' : await app.backend.taskLog(run.id); });
  const shown = $derived(log || run.output);
  const seconds = (from: number, to: number) => text.took(Math.max(0, Math.round((to - from) / 1000)));
  const facts = $derived([run.began ? `${timeOf(run.began)}${run.ended ? `–${timeOf(run.ended)}, ${seconds(run.began, run.ended)}` : ''}` : text.planned(timeOf(run.due)), run.model, ...(run.place ? [text.place[run.place]] : []), ...(run.byHand ? [text.byHand] : []), ...(run.tokensIn ? [text.tokens(run.tokensIn, run.tokensOut)] : [])].filter(Boolean));
  const nameOf = (s: Step) => (s.kind === 'tool' ? labelOf(`${s.from}/${s.name}`) : `${text.step[s.kind]}${s.kind === 'model' ? ` ${s.name}` : ''}`);
  /** The model only said which tool comes next. */
  const chose = (s?: Step) => Boolean((s?.output as ModelOutput | null)?.calls?.length);
  /** What a tool was asked, such as the address or the town. */
  const asked = (s?: Step) => Object.entries((s?.input ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([name, v], i) => (i ? `${name} ${v}` : String(v))).join(', ').replace(/^https?:\/\/(www\.)?/, '').slice(0, 200);
  const words = (content: unknown) => (typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  const went = (s: Step) => (s.kind === 'model' ? (s.input as ModelInput).messages.map((m) => `${String(m.role)}:\n${words(m.content)}`).join('\n\n') : words(s.input));
  const came = (s: Step) => s.error ?? (s.kind === 'model' ? [(s.output as ModelOutput).text, ...(s.output as ModelOutput).calls.map((c) => `${c.name}(${c.input})`)].filter(Boolean).join('\n') : words(s.output ?? ''));
</script>

{#snippet inside(step: Step)}<p class="muted">{text.input}</p><pre class="scroll" data-content>{went(step)}</pre><p class="muted">{text.output}</p><pre class="scroll" data-content>{came(step)}</pre>{/snippet}
<div class="page">
  <header>
    <button class="plain opener" onclick={() => (app.planner.opened = app.planner.opened?.back ? { task: run.task } : null)}><Icon name="back" />{strings.artifacts.toBack}</button>
    <h1 data-content>{run.name}</h1>
    <span class="keys">
      {#if run.state === 'asks'}<button class="primary" onclick={() => app.attempt(() => app.backend.answerTask(run.id, true))}>{text.yes}</button><button onclick={() => app.attempt(() => app.backend.answerTask(run.id, false))}>{text.no}</button>
      {:else if run.state === 'running' || run.state === 'waiting'}<button onclick={() => app.attempt(() => app.backend.stopTask(run.id))}>{text.stop}</button>
      {:else}{const of = $derived(app.planner.tasks.find((t) => t.id === run.task))}{#if of}<button onclick={() => app.planner.begin(of)}>{text.edit}</button>{/if}<button class="plain" onclick={async () => { const { task, id } = run; app.planner.opened = app.planner.opened?.back ? { task } : null; await app.attempt(() => app.backend.removeTaskRun(id)); }}>{text.removeRun}</button>{#if run.made}<button class="primary" onclick={() => app.openFromLibrary(run.made!)}>{text.open}</button>{/if}{/if}
    </span>
  </header>
  <div class={['both', { alone: !shown }]}>
  <div class="run scroll" {@attach shown ? edge('run', { share: true, least: 24 }) : undefined}>
  <p class="state"><StateMark state={run.state} /><strong>{text.states[run.state]}</strong><span class="muted">{facts.join(', ')}</span></p>
  {#if run.why}<p class={{ error: run.state === 'failed' }} data-content>{run.why}</p>{/if}
  {#if run.process?.length}
    <!-- In the order in which it happened: the model, its tools and skills, and the document at the end. -->
    <h3>{text.process}</h3>
    <ol>
      {#each run.process as stage, i (i)}
        {const step = $derived(steps.find((s) => s.id === stage.at?.step))}
        <li><span class="number">{i + 1}</span>
          <details><summary class={{ still: !step && !stage.detail }}>
            <span class="what"><span class="kind">{text.stages[stage.kind]}</span><span class={{ error: stage.state === 'failed' }} data-content>{stage.kind === 'tool' ? labelOf(stage.name) : stage.kind === 'model' && chose(step) ? text.chose : stage.name}</span>{#if stage.kind === 'tool' && asked(step)}<span class="muted about" title={asked(step)} data-content>{asked(step)}</span>{/if}</span>
            <span class="muted">{stage.ended ? seconds(stage.began, stage.ended) : text.states.running}</span>{#if step || stage.detail}<Icon name="right" />{/if}</summary>
            {#if stage.detail}<p class="error" data-content>{stage.detail}</p>{/if}
            {#if step}{@render inside(step)}{/if}
          </details></li>
      {/each}
    </ol>
  {:else if steps.length}<h3>{text.process}</h3>{#each steps as step (step.id)}<details class="old"><summary><span class="what" data-content>{nameOf(step)}</span><Icon name="right" /></summary>{@render inside(step)}</details>{/each}{/if}
  {#if run.log}
    <h3>{text.files}</h3>
    {#each ['file', 'log'] as const as what (what)}{const name = $derived(run[what])}{#if name}<div class="made">
      <Icon name="file" />{#if naming === what}<input type="text" maxlength="100" aria-label={text.renameOf(name)} value={name.replace(/\.md$/, '')} {@attach (input) => input.select()} onkeydown={(e) => { if (e.key === 'Enter') void rename(what, e.currentTarget.value); else if (e.key === 'Escape') { e.stopPropagation(); naming = ''; } }} onblur={(e) => rename(what, e.currentTarget.value)} />
      {:else}<span class="what" data-content title={name}>{name}</span><button class="plain icon" aria-label={text.renameOf(name)} title={text.rename} onclick={() => (naming = what)}><Icon name="edit" /></button>{#if what === 'file'}<button onclick={() => app.openFromLibrary(run.made!)}>{text.openFile}</button>{:else}<button aria-pressed={log !== ''} onclick={openLog}>{log ? strings.downloads.close : text.openFile}</button>{/if}{/if}
    </div>{/if}{/each}
  {/if}
  {#if run.runs.length && parts.length && parts.every((p) => p === null)}<p class="muted">{text.gone}</p>{/if}
  {#if run.notes.length}<p class="muted facts" data-content>{run.notes.filter((n) => !/^(Read|No answer)/.test(n)).join(' ')}</p>{/if}
  </div>
  {#if shown}<div class="result scroll" aria-label={log ? text.log : run.made ? text.document : text.answer} role="region"><div class="answer" data-content>{#key log !== ''}<Formatted source={shown} />{/key}</div></div>{/if}
  </div>
</div>

<style>
  .page { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  header { flex: none; display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr); align-items: center; gap: 10px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  header .opener { justify-self: start; margin-left: -10px; }
  h1 { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* The line between them can be dragged. */
  .both { flex: 1; min-height: 0; display: flex; }
  .both > .run { flex: 0 1 40%; min-width: 0; }
  .result { flex: 1 1 0; min-width: 0; }
  .alone > .run { flex: 1; }
  .alone .run > * { max-width: 900px; }
  .result { padding: 20px 28px 40px; border-left: 1px solid var(--line); }
  .answer { max-width: 78ch; }
  .run { display: flex; flex-direction: column; gap: 9px; padding: 16px 20px 30px; }
  .run > * { flex: none; min-width: 0; }
  /* One set of columns for the whole list: a sign, the words, and what stands at the right edge. */
  .state { display: grid; grid-template-columns: 20px minmax(0, 1fr); align-items: center; gap: 2px 10px; }
  .state > :global(.mark) { width: 20px; }
  .state .muted { grid-column: 2; font-size: 13px; }
  p { overflow-wrap: anywhere; }
  .facts { font-size: 13px; }
  .facts:empty { display: none; }
  .keys { display: flex; justify-content: flex-end; gap: 8px; }
  @media (max-width: 860px) { header { grid-template-columns: auto 1fr; } h1 { grid-row: 2; grid-column: 1 / -1; } .both { display: block; overflow-y: auto; } .both > * { overflow: visible; } .result { border-left: 0; border-top: 1px solid var(--line); padding: 16px 20px 30px; } }
  h3 { margin-top: 8px; font-size: 14px; }
  ol { margin: 0; padding: 0; list-style: none; }
  ol > li { display: flex; gap: 10px; border-top: 1px solid var(--line); }
  .number { flex: none; display: grid; place-items: center; width: 20px; height: 38px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  ol details { flex: 1; min-width: 0; }
  /* The place of the arrow stays free where there is none, so the times stand below each other. */
  summary { display: grid; grid-template-columns: minmax(0, 1fr) auto 16px; align-items: center; gap: 8px; min-height: 38px; list-style: none; cursor: pointer; font-size: 14px; }
  summary.still { cursor: default; pointer-events: none; }
  summary :global(svg) { width: 16px; height: 16px; transition: transform 120ms; }
  details[open] > summary :global(svg) { transform: rotate(90deg); }
  .what { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 0 8px; overflow-wrap: anywhere; }
  .kind { font-weight: 600; }
  summary .about { flex: 1 1 140px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  summary .muted { flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
  .made { display: grid; grid-template-columns: 20px minmax(0, 1fr) 32px 68px; align-items: center; gap: 10px; min-height: 44px; border-top: 1px solid var(--line); font-size: 14px; }
  .made > :global(svg) { justify-self: center; width: 18px; height: 18px; color: var(--muted); }
  .made button { width: 100%; padding: 0; }
  .made button :global(svg) { width: 17px; height: 17px; }
  .made input { grid-column: 2 / -1; min-width: 0; }
  .old { border-top: 1px solid var(--line); }
  details p { font-size: 13px; }
  pre { max-height: 260px; margin: 4px 0 10px; padding: 9px 11px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 13px; }
</style>
