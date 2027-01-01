<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import Samples from '../components/Samples.svelte';
  import Sign from '../components/Sign.svelte';
  import Suggest from '../components/Suggest.svelte';
  import Month from '../components/tasks/Month.svelte';
  import StateMark from '../components/tasks/StateMark.svelte';
  import TaskForm from '../components/tasks/TaskForm.svelte';
  import TaskRunView from '../components/tasks/TaskRunView.svelte';
  import TaskView from '../components/tasks/TaskView.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { dayOf, momentOf, timeOf } from '../lib/tasks.ts';
  import { TASKS } from '../lib/samples.ts';
  import { strings } from '../lib/strings.ts';

  /** What models do by themselves, in a calendar: first the month, then a day with its tasks in the order of time. */
  let { app }: { app: App } = $props();
  const text = strings.tasks;
  const planner = $derived(app.planner);
  $effect(() => { const clock = setInterval(() => (planner.now = Date.now()), 20_000); return () => clearInterval(clock); });
  const named = $derived(new Date(planner.month.year, planner.month.month, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));
  const all = $derived(planner.day ? planner.tasksOn(planner.day) : []);
  const step = (by: number) => { const d = new Date(momentOf(planner.day, '12:00')); d.setDate(d.getDate() + by); planner.show(dayOf(d)); };
  const long = (day: string) => new Date(momentOf(day, '12:00')).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  let examples = $state<HTMLElement>();
  /** What waits for an answer is found at once, whatever its day is. */
  const asks = $derived(planner.runs.filter((r) => r.state === 'asks'));
  let list = $state<HTMLElement>();
  const open = (task: string, run?: string) => { planner.leave(); planner.opened = { task, ...(run ? { run } : {}) }; };
</script>

{#snippet tasks()}{#if planner.tasks.length}<button class="plain opener" popovertarget="all-tasks">{text.all}<Icon name="down" /></button>
  <div id="all-tasks" class="menu scroll" popover aria-label={text.all} bind:this={list}>{#each planner.tasks as task (task.id)}<button class="plain row" onclick={() => { list?.hidePopover(); open(task.id); }}><span class="name" data-content>{task.name}</span><span class="muted">{task.on ? `${text.repeats[task.time.repeat]}, ${task.time.time}` : text.paused}</span></button>{/each}</div>{/if}{/snippet}
{#snippet samples()}<Samples heading={strings.samples.tasks} items={TASKS} go={strings.samples.of} ontry={(i) => planner.tryOne(TASKS[i]!)}>{#snippet sign(i)}<Icon name={TASKS[i]!.icon} vivid />{/snippet}</Samples>{/snippet}

<div class="page">
  {#if planner.run}<TaskRunView {app} run={planner.run} />{:else if planner.task}<TaskView {app} />{/if}
  <section hidden={planner.run !== null || planner.task !== null}>
    <!-- The same for a month and a day: the way back at the left, the date between its arrows, and what can be added at the right. -->
    <header>
      <span class="left">{#if planner.day}<button class="plain opener" title={text.back} onclick={() => { planner.day = ''; }}><Icon name="back" />{strings.artifacts.toBack}</button>{:else}<button onclick={() => planner.today()}>{text.today}</button>{/if}</span>
      <span class="date"><button class="plain icon flip" aria-label={planner.day ? text.dayBefore : text.before} title={planner.day ? text.dayBefore : text.before} onclick={() => (planner.day ? step(-1) : planner.turn(-1))}><Icon name="right" /></button><h1 aria-live="polite">{planner.day ? long(planner.day) : named}</h1><button class="plain icon" aria-label={planner.day ? text.dayAfter : text.after} title={planner.day ? text.dayAfter : text.after} onclick={() => (planner.day ? step(1) : planner.turn(1))}><Icon name="right" /></button></span>
      <span class="right">
        {#if !planner.day}<button class="plain opener" popovertarget="task-samples">{text.samples}<Icon name="down" /></button>
          <div id="task-samples" class="menu scroll" popover aria-label={text.samples} bind:this={examples}>{#each TASKS as one (one.name)}<button class="plain row" onclick={() => { examples?.hidePopover(); planner.tryOne(one); }}><span class="name">{one.name}</span><span class="muted">{text.repeats[one.repeat]}, {one.time}</span></button>{/each}</div>
          {@render tasks()}{/if}
        <button class="primary" onclick={() => planner.begin()}>{text.add}</button>
      </span>
    </header>
    {#each asks as one (one.id)}<div class="asks" role="status"><StateMark state="asks" /><p data-content><strong>{one.name}</strong> {one.why}</p><button onclick={() => app.attempt(() => app.backend.answerTask(one.id, true))}>{text.yes}</button><button class="plain" onclick={() => app.attempt(() => app.backend.answerTask(one.id, false))}>{text.no}</button></div>{/each}
    {#if !planner.day}
      <Month {planner} />
    {:else if !all.length && planner.day >= dayOf(planner.now)}
      <!-- Only a day that is not over can get a task. -->
      <div class="centre fresh free scroll"><Sign of="tasks" size={44} /><h2>{text.nothingPlanned}</h2>{#if !planner.tasks.length}<p class="muted">{text.intro}</p>{/if}
        {#if app.status && !app.models.some((m) => m.chats)}<div class="some"><Suggest {app} ids={['small', 'qwen']} /></div>{/if}
        {@render samples()}</div>
    {:else}
        <ol class="scroll">
          {#each all as one (one.key)}
            {const task = $derived(planner.tasks.find((t) => t.id === one.task))}
            <li><button class="plain entry" onclick={() => open(one.task)}>
              <time>{timeOf(one.at)}</time>
              <span class="words"><span class="name" data-content>{one.name}</span>{#if task}<span class="muted" data-content>{[text.repeats[task.time.repeat], app.models.find((m) => m.id === task.model)?.name].filter(Boolean).join(', ')}</span>{/if}</span>
              <span class="state muted"><StateMark state={one.state} />{task && !task.on && one.state === 'planned' ? text.paused : text.states[one.state]}</span></button>
              {#if task}<button onclick={() => planner.begin(task)} aria-label={`${text.edit}: ${task.name}`}>{text.edit}</button>{/if}</li>
          {:else}<li class="muted none">{text.none}</li>{/each}
        </ol>
    {/if}
  </section>
  {#if planner.draft}<TaskForm {app} />{/if}
</div>

<style>
  .page { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; }
  section { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  section[hidden] { display: none; }
  header { flex: none; display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr); align-items: center; gap: 8px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  .left .opener { margin-left: -10px; }
  .date { display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; }
  h1 { min-width: 0; text-align: center; font-variant-numeric: tabular-nums; }
  .right { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .some { width: min(920px, 100%); }
  .menu { width: 320px; max-height: 60vh; }
  .row { display: flex; justify-content: space-between; gap: 14px; }
  .row .muted { flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
  /* In a small window the date has a line of its own. */
  @media (max-width: 860px) { header { grid-template-columns: 1fr 1fr; } .date { grid-row: 2; grid-column: 1 / -1; } }
  .asks { flex: none; display: flex; align-items: center; gap: 10px; padding: 8px 16px 8px 20px; border-bottom: 1px solid var(--line); font-size: 14px; }
  .asks p { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ol { flex: 1; min-width: 0; margin: 0; padding: 8px 16px 20px 20px; list-style: none; }
  li { display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--line); }
  .entry { flex: 1; min-width: 0; display: grid; grid-template-columns: 46px minmax(0, 1fr) 110px; align-items: center; gap: 12px; height: auto; min-height: 56px; padding: 7px 10px 7px 0; text-align: left; border-radius: 0; }
  time { font-size: 14px; font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  .words { min-width: 0; display: grid; }
  .words .name { font-weight: 600; }
  .words .muted { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .state { display: flex; align-items: center; gap: 7px; font-size: 13px; white-space: nowrap; }
  .free { flex: 1; min-height: 0; }
  .free h2 { font-size: 18px; }
  .none { padding: 16px 0; border: 0; }
</style>
