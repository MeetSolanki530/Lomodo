<script lang="ts">
  import { dayOf, weeksOf } from '../../lib/tasks.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';

  /** A field for a date or a time. It can be typed, or picked from a list in the look of the app instead of the one of Windows. */
  let { id, kind, value = $bindable() }: { id: string; kind: 'date' | 'time'; value: string } = $props();
  const text = strings.tasks;
  const two = (n: number) => String(n).padStart(2, '0');
  const today = dayOf(Date.now());
  let field: HTMLElement;
  let list: HTMLElement;
  let month = $state({ year: 2000, month: 0 });
  const hour = $derived(value.slice(0, 2));
  const minute = $derived(value.slice(3, 5));
  const nameOf = (day: string, how: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', how);

  /** Below the field, or above it when there is no room below. */
  function place() {
    const at = field.getBoundingClientRect();
    const high = kind === 'date' ? 282 : 266;
    const top = at.bottom + 4 + high <= innerHeight ? at.bottom + 4 : Math.max(8, at.top - 4 - high);
    Object.assign(list.style, { left: `${Math.max(8, Math.min(at.left, innerWidth - at.width - 8))}px`, top: `${top}px`, width: `${at.width}px`, height: `${high}px` });
  }
  function open() {
    const from = new Date(`${value || today}T12:00`);
    if (kind === 'date') month = { year: from.getFullYear(), month: from.getMonth() };
    place();
  }
  function turn(by: number) { const to = new Date(month.year, month.month + by, 1); month = { year: to.getFullYear(), month: to.getMonth() }; }
  function take(next: string, done: boolean) { value = next; if (done) { list.hidePopover(); field.querySelector('input')!.focus(); } }
  function move(event: KeyboardEvent, wide: number) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: wide, ArrowUp: -wide }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')];
    all[all.indexOf(document.activeElement as HTMLElement) + step]?.focus();
  }
</script>

<svelte:window onresize={() => { if (list.matches(':popover-open')) place(); }} />
<div class="field" bind:this={field}>
  <input {id} type={kind} bind:value />
  <button type="button" class="plain" popovertarget="{id}-list" aria-label={text.pick[kind]} title={text.pick[kind]}><Icon name={kind === 'date' ? 'down' : 'clock'} /></button>
</div>
<div id="{id}-list" class="list" popover role="group" aria-label={text.pick[kind]} bind:this={list} onbeforetoggle={(e) => { if (e.newState === 'open') open(); }}>
  {#if kind === 'date'}
    <div class="head"><strong aria-live="polite">{nameOf(`${month.year}-${two(month.month + 1)}-01`, { month: 'long', year: 'numeric' })}</strong><button type="button" class="plain" aria-label={text.before} onclick={() => turn(-1)}><span class="left"><Icon name="right" /></span></button><button type="button" class="plain" aria-label={text.after} onclick={() => turn(1)}><Icon name="right" /></button></div>
    <div class="seven names" aria-hidden="true">{#each text.days as name}<span>{name}</span>{/each}</div>
    <!-- svelte-ignore a11y_no_static_element_interactions (the arrows move between the days, which are buttons) -->
    <div class="seven" onkeydown={(e) => move(e, 7)}>{#each weeksOf(month.year, month.month).flat() as day (day)}<button type="button" class={['plain', { other: Number(day.slice(5, 7)) !== month.month + 1, today: day === today }]} aria-pressed={day === value} aria-label={nameOf(day, { weekday: 'long', day: 'numeric', month: 'long' })} onclick={() => take(day, true)}>{Number(day.slice(8))}</button>{/each}</div>
  {:else}
    {#each [{ name: text.hour, all: 24, by: 1 }, { name: text.minute, all: 12, by: 5 }] as part (part.name)}
      <span class="name">{part.name}</span>
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions (the same for hours and minutes) -->
      <div class="six" role="group" aria-label={part.name} onkeydown={(e) => move(e, 6)}>{#each Array.from({ length: part.all }, (_, i) => two(i * part.by)) as one (one)}<button type="button" class="plain" aria-pressed={one === (part.by === 1 ? hour : minute)} onclick={() => (part.by === 1 ? take(`${one}:${minute || '00'}`, false) : take(`${hour || '00'}:${one}`, true))}>{one}</button>{/each}</div>
    {/each}
  {/if}
</div>

<style>
  .field { position: relative; }
  input { width: 100%; padding-right: 40px; font-variant-numeric: tabular-nums; }
  input::-webkit-calendar-picker-indicator { display: none; }
  .field button { position: absolute; inset: 1px 1px 1px auto; width: 36px; min-height: 0; height: auto; padding: 0; display: grid; place-items: center; color: var(--muted); }
  .field button :global(svg) { width: 16px; height: 16px; }
  .list[popover] { position: fixed; inset: auto; margin: 0; padding: 8px; overflow: hidden; color: var(--text); background: var(--surface); border: 1px solid var(--line-strong); border-radius: 6px; box-shadow: 0 6px 20px rgb(0 0 0 / 22%); }
  .list button { min-width: 0; min-height: 0; height: 32px; padding: 0; font-size: 14px; font-weight: 400; font-variant-numeric: tabular-nums; text-align: center; }
  .list [aria-pressed='true'] { background: var(--action); color: var(--on-action); font-weight: 600; }
  .head { display: flex; align-items: center; height: 32px; }
  .head strong { flex: 1; padding-left: 8px; font-size: 14px; }
  .head button { width: 36px; display: grid; place-items: center; }
  .left { display: grid; transform: scaleX(-1); }
  .seven, .six { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; }
  .six { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .names { margin: 4px 0; font-size: 12px; color: var(--muted); text-align: center; }
  .other { color: var(--muted); }
  .today:not([aria-pressed='true']) { box-shadow: inset 0 0 0 1px var(--action); }
  .name { display: block; height: 20px; padding-left: 8px; font-size: 12px; line-height: 18px; color: var(--muted); }
  .six + .name { margin-top: 6px; }
</style>
