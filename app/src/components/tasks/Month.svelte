<script lang="ts">
  import type { Planner } from '../../lib/planner.svelte.ts';
  import { timeOf, weeksOf, dayOf, momentOf } from '../../lib/tasks.ts';
  import { strings } from '../../lib/strings.ts';
  import StateMark from './StateMark.svelte';

  /** A month with the tasks of each day. */
  let { planner }: { planner: Planner } = $props();
  const text = strings.tasks;
  const weeks = $derived(weeksOf(planner.month.year, planner.month.month));
  const today = $derived(dayOf(planner.now));
  let high = $state(0);
  /** Lines that fit below the number of a day. */
  const room = $derived(Math.max(0, Math.floor((high / 6 - 34) / 21)));
  const title = (day: string, n: number) => text.openDay(new Date(momentOf(day, '12:00')).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), n);
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.day')];
    all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus();
  }
</script>

<div class="month">
  <div class="names" aria-hidden="true">{#each text.days as name}<span>{name}</span>{/each}</div>
  <!-- svelte-ignore a11y_no_static_element_interactions (the arrows move between the days, which are buttons) -->
  <div class="weeks" bind:clientHeight={high} onkeydown={move}>
    {#each weeks.flat() as day (day)}
      {const all = $derived(planner.tasksOn(day))}
      <button type="button" class={['plain', 'day', { other: Number(day.slice(5, 7)) !== planner.month.month + 1, today: day === today}]} aria-label={title(day, all.length)} aria-current={day === today ? 'date' : undefined} onclick={() => planner.show(day)}>
        <span class="number">{Number(day.slice(8))}</span>
        {#each all.slice(0, all.length > room ? Math.max(0, room - 1) : room) as one (one.key)}<span class="line" data-content><StateMark state={one.state} /><span class="time">{timeOf(one.at)}</span><span class="name">{one.name}</span></span>{/each}{#if all.length > room}<span class="line muted">{text.more(all.length - Math.max(0, room - 1))}</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .month { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .names { flex: none; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); font-size: 13px; color: var(--muted); }
  .names span { padding: 6px 10px; }
  .weeks { flex: 1; min-height: 0; display: grid; grid-template: repeat(6, minmax(0, 1fr)) / repeat(7, minmax(0, 1fr)); border-top: 1px solid var(--line); }
  .day { display: flex; flex-direction: column; align-items: stretch; min-width: 0; min-height: 0; height: auto; padding: 4px 6px; overflow: hidden; text-align: left; border: 0; border-right: 1px solid var(--line); border-bottom: 1px solid var(--line); border-radius: 0; }
  .day:nth-child(7n) { border-right: 0; }
  .day:focus-visible { outline-offset: -2px; }
  .number { align-self: flex-start; min-width: 24px; height: 24px; padding: 0 4px; line-height: 24px; text-align: center; font-size: 14px; font-variant-numeric: tabular-nums; border-radius: 12px; }
  .other .number { color: var(--muted); }
  .today .number { background: var(--action); color: var(--on-action); font-weight: 600; }
  .day { container-type: inline-size; }
  @container (max-width: 104px) { .line .time { display: none; } }
  .line { display: flex; align-items: center; gap: 5px; height: 21px; font-size: 12.5px; white-space: nowrap; overflow: hidden; }
  .time { color: var(--muted); font-variant-numeric: tabular-nums; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
</style>
