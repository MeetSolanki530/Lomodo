<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import { edge } from '../../lib/edge.ts';
  import { dayOf, timeOf, written } from '../../lib/tasks.ts';
  import { strings } from '../../lib/strings.ts';
  import { labelOf } from '../../lib/tools.ts';
  import { date } from '../../lib/format.ts';
  import Icon from '../Icon.svelte';
  import StateMark from './StateMark.svelte';

  /** A task on the whole page: at the left when and with what it runs, at the right what it does and its runs. */
  let { app }: { app: App } = $props();
  const text = strings.tasks;
  const planner = $derived(app.planner);
  const { task } = $derived(planner);
  const history = $derived(planner.runs.filter((r) => r.task === task?.id).slice(0, 60));
  const busy = $derived(history.some((r) => r.state === 'running' || r.state === 'waiting'));
  let asking = $state(false);
  const when = (at: number) => `${dayOf(at) === dayOf(planner.now) ? text.today : date(at)}, ${timeOf(at)}`;
  const repeats = $derived(task ? `${text.repeats[task.time.repeat]}${task.time.repeat === 'weekly' && task.time.days?.length ? ` (${[...task.time.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => text.weekday[d]).join(', ')})` : ''}, ${task.time.time}` : '');
</script>

{#if task}
  {const next = $derived(planner.next(task))}
  <div class="task">
    <header>
      <button class="plain opener" onclick={() => (planner.opened = null)}><Icon name="back" />{strings.artifacts.toBack}</button>
      <h1 data-content>{task.name}</h1>
      <span class="keys">
        <button class="danger plain" disabled={busy} onclick={() => (asking = true)}>{text.remove}</button>
        <button onclick={() => app.attempt(() => app.backend.saveTask({ ...task, on: !task.on }))}>{task.on ? text.pause : text.resume}</button>
        <button onclick={() => planner.begin(task)}>{text.edit}</button>
        <button class="primary" disabled={busy} onclick={() => app.attempt(async () => { const made = await app.backend.runTask(task.id); planner.opened = { task: task.id, run: made.id, back: true }; })}>{text.run}</button>
      </span>
    </header>
    {#if asking}<div class="sure"><p>{text.sure(task.name)}</p><button onclick={() => (asking = false)}>{text.keep}</button><button class="danger" onclick={async () => { asking = false; if (await app.attempt(() => app.backend.removeTask(task.id))) planner.opened = null; }}>{text.remove}</button></div>{/if}
    <div class="both">
      <div class="about scroll" {@attach edge('run', { share: true, least: 24 })}>
        <p class="when"><strong>{repeats}</strong><span class="muted">{task.on ? (next ? text.next(when(next)) : text.noNext) : text.paused}</span></p>
        <dl>
          <dt>{text.model}</dt><dd data-content>{app.models.find((m) => m.id === task.model)?.name ?? task.model}</dd>
          <dt>{text.context}</dt><dd>{strings.usage.tokens(`${Math.round((task.context ?? app.settings?.context ?? 8192) / 1024)}K`)}</dd>
          {#if task.maxTokens}<dt>{text.maxTokens}</dt><dd>{task.maxTokens.toLocaleString('en')}</dd>{/if}
          {#if task.tools.length}<dt>{text.tool}</dt><dd data-content>{task.tools.map(labelOf).join(', ')}</dd>{/if}
          {#if task.skills.length}<dt>{text.skill}</dt><dd data-content>{task.skills.join(', ')}</dd>{/if}
          <dt>{text.thinking}</dt><dd>{text.thinkings[task.thinks ? 'on' : 'off']}</dd>
          <dt>{text.makes}</dt><dd>{text.made[task.makes]}</dd>
          <dt>{text.late}</dt><dd>{text.lates[task.late]}</dd>
        </dl>
      </div>
      <div class="work scroll">
        <h3>{text.prompt}</h3>
        <p class="prompt" data-content>{written(task)}</p>
        <h3>{text.history}</h3>
        {#each history as one (one.id)}<button class="plain past" onclick={() => (planner.opened = { task: task.id, run: one.id, back: true })}><StateMark state={one.state} /><span>{when(one.due)}</span><span class="muted">{one.began && one.ended ? text.took(Math.round((one.ended - one.began) / 1000)) : text.states[one.state]}</span><Icon name="right" /></button>{:else}<p class="muted">{text.noRuns}</p>{/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .task { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  header { flex: none; display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr); align-items: center; gap: 10px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  header .opener { justify-self: start; margin-left: -10px; }
  h1 { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .keys { display: flex; justify-content: flex-end; gap: 8px; }
  .sure { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 16px 8px 20px; border-bottom: 1px solid var(--line); }
  .sure p { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  /* The same line as in a run, which can be dragged. */
  .both { flex: 1; min-height: 0; display: flex; }
  .about { flex: 0 1 40%; min-width: 0; }
  .work { flex: 1 1 0; min-width: 0; }
  .about, .work { padding: 16px 20px 30px; }
  .work { border-left: 1px solid var(--line); }
  .when { display: grid; gap: 2px; }
  .when .muted { font-size: 13px; }
  dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 18px; margin: 16px 0; font-size: 14px; }
  dt { color: var(--muted); }
  dd { margin: 0; overflow-wrap: anywhere; }
  h3 { margin: 22px 0 6px; font-size: 14px; }
  .work h3:first-child { margin-top: 0; }
  .prompt { max-width: 78ch; white-space: pre-wrap; overflow-wrap: anywhere; }
  .past { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto 16px; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 0; text-align: left; font-size: 14px; border-top: 1px solid var(--line); border-radius: 0; }
  .past > :global(.mark) { width: 20px; }
  .past > :global(svg) { width: 16px; height: 16px; }
  .past .muted { font-size: 13px; font-variant-numeric: tabular-nums; }
  @media (max-width: 860px) { header { grid-template-columns: auto 1fr; } h1 { grid-row: 2; grid-column: 1 / -1; } .both { display: block; overflow-y: auto; } .both > * { overflow: visible; } .work { border-left: 0; border-top: 1px solid var(--line); } }
</style>
