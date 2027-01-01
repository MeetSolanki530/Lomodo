<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { LogLine } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Choice from './Choice.svelte';
  import CopyButton from './CopyButton.svelte';
  import Icon from './Icon.svelte';

  /** What the app, its API and the engine do, line by line, while it happens. */
  let { app }: { app: App } = $props();
  const text = strings.logs;
  /** The service keeps the same number. */
  const MOST = 3000;
  /** Of the many lines of the engine, the newest are drawn. */
  const DRAWN = 1000;
  let lines = $state.raw<LogLine[]>([]);
  let from = $state<'all' | LogLine['from']>('all');
  let problems = $state(false);
  let wanted = $state('');
  /** The number of the last line before the pause, and before the list was emptied. */
  let held = $state<number | null>(null);
  let emptied = $state(0);
  const last = $derived(lines.at(-1)?.id ?? 0);
  // After a lost connection all lines come again, and after a new start they begin at 1.
  $effect(() => app.backend.logs((more) => { if (more.length) lines = more[0]!.id <= last ? more : [...lines, ...more].slice(-MOST); }));
  const fits = $derived.by(() => {
    const words = wanted.trim().toLowerCase();
    return lines.filter((line) => line.id > emptied && (held === null || line.id <= held) && (from === 'all' || line.from === from) && (!problems || line.level !== 'info') && (!words || line.text.toLowerCase().includes(words)));
  });
  const shown = $derived(fits.slice(-DRAWN));
  const waiting = $derived(held === null ? 0 : lines.filter((line) => line.id > held!).length);
  const time = (at: number) => { const day = new Date(at); return `${day.toLocaleTimeString('en-GB')}.${String(day.getMilliseconds()).padStart(3, '0')}`; };
  const plain = () => fits.map((line) => `${time(line.at)} ${line.from}${line.level === 'info' ? '' : ` ${line.level}`} ${line.text}`).join('\n');

  let view = $state<HTMLElement>();
  /** The newest line stays in sight, unless somebody scrolled up to read. */
  let follow = $state(true);
  $effect(() => { void shown; if (follow && view) view.scrollTop = view.scrollHeight; });
</script>

<div class="logs">
  <div class="bar">
    <Choice label={text.from} options={['all', 'app', 'api', 'engine'] as const} names={text.sources} value={from} onpick={(one) => (from = one)} />
    <label class="only"><input type="checkbox" bind:checked={problems} />{text.problems}</label>
    <input type="search" aria-label={text.search} placeholder={text.search} bind:value={wanted} />
    <span class="end">
      <button class="plain" aria-pressed={held !== null} onclick={() => (held = held === null ? last : null)}>{held === null ? text.pause : text.goOn(waiting)}</button>
      <button class="plain" onclick={() => (emptied = held ?? last)}>{text.empty}</button>
      <CopyButton label={text.copy} value={plain()} />
      <button class="plain icon" aria-label={text.folder} title={text.folder} onclick={() => app.attempt(() => app.backend.openLogs())}><Icon name="folder" /></button>
    </span>
  </div>
  <div class="view scroll" bind:this={view} onscroll={() => { if (view) follow = view.scrollHeight - view.scrollTop - view.clientHeight < 30; }}>
    <ol role="log" aria-label={text.name} data-content>
      {#each shown as line (line.id)}<li class={line.level}><time>{time(line.at)}</time><span class="from">{text.sources[line.from]}</span><span class="text">{line.text}</span></li>{/each}
    </ol>
    {#if !shown.length}<p class="muted">{lines.some((line) => line.id > emptied) ? text.nothing : text.quiet}</p>{/if}
  </div>
  {#if !follow}<button class="newest" onclick={() => { follow = true; if (view) view.scrollTop = view.scrollHeight; }}><Icon name="down" />{text.newest}</button>{/if}
</div>

<style>
  .logs { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; padding: 8px 10px 8px 16px; border-bottom: 1px solid var(--line); font-size: 14px; }
  .only { display: flex; align-items: center; gap: 7px; }
  input[type='search'] { flex: 1 1 140px; min-width: 0; max-width: 300px; height: 30px; font-size: 14px; }
  .end { display: flex; align-items: center; gap: 2px; margin-left: auto; }
  .end button { min-height: 28px; font-size: 14px; }
  .end :global(button.icon) { border-color: transparent; }
  [aria-pressed='true'] { background: var(--selected); }
  .view { flex: 1; padding: 6px 0 10px; }
  .view p { padding: 10px 16px; }
  ol { list-style: none; margin: 0; padding: 0; font: 12px/1.55 var(--mono); }
  li { display: grid; grid-template-columns: 88px 52px minmax(0, 1fr); gap: 0 8px; padding: 1px 16px; user-select: text; }
  li:hover { background: var(--ground); }
  time, .from { color: var(--muted); font-variant-numeric: tabular-nums; }
  .text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .error .text { color: var(--danger); }
  .warn .text { font-weight: 600; }
  .newest { position: absolute; right: 20px; bottom: 14px; display: flex; align-items: center; gap: 6px; background: var(--panel); box-shadow: var(--shadow); }
</style>
