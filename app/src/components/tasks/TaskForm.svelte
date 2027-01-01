<script lang="ts">
  import { tick } from 'svelte';
  import type { App } from '../../lib/app.svelte.ts';
  import type { Task, TaskIssue } from '../../lib/backend/types.ts';
  import { LEAST_ANSWER, longestIn, mostIn, named, nextAfter, skillMark, timeOf, toolMark, without } from '../../lib/tasks.ts';
  import { date, fitOf, memoryGb } from '../../lib/format.ts';
  import { CONTEXTS, roomFor, shareOf } from '../../lib/room.ts';
  import { strings } from '../../lib/strings.ts';
  import { aboutOf, labelOf } from '../../lib/tools.ts';
  import Icon from '../Icon.svelte';
  import Sheet from '../Sheet.svelte';
  import Ticks from '../Ticks.svelte';
  import When from './When.svelte';

  /** A task of any kind in one popup, which keeps its size. It is written by hand, or a model fills it in from a few words. */
  let { app }: { app: App } = $props();
  const text = strings.tasks;
  const planner = $derived(app.planner);
  const draft = $derived(planner.draft!);
  const models = $derived(app.models.filter((m) => m.chats));
  const model = $derived(models.find((m) => m.id === draft.model));
  const most = $derived(model?.contextMax || Infinity);
  const usual = $derived(Math.min(app.settings?.context ?? 8192, most));
  const context = $derived(Math.min(draft.context ?? usual, most));
  const kilo = (tokens: number) => `${Math.round(tokens / 1024)}K`;
  /** Each length with the place where the model would run, and what is too large cannot be chosen. */
  const lengths = $derived(CONTEXTS.filter((n) => n <= most || n === draft.context).map((n) => {
    const { memoryTotal = 0, ramTotal = 0 } = app.status ?? {};
    const fit = !model || !ramTotal ? null : fitOf(model.bytes, memoryTotal, ramTotal, roomFor(model, n)) === 'none' ? 'none' : shareOf(model, { memoryTotal }, n).ram ? 'split' : 'gpu';
    return { n, none: fit === 'none', name: !fit ? kilo(n) : fit === 'split' && !memoryTotal ? text.contextOnCpu(kilo(n)) : text.contextOf(kilo(n), fit) };
  }));
  const takes = $derived(model && app.status?.ramTotal ? shareOf(model, app.status, context) : null);
  /** How long it took to load, in milliseconds: from this page, or from an earlier run. Less than half a second means that it was loaded already. */
  const loadTime = (id: string, name: string) => Number(globalThis.localStorage?.getItem(`load-time:${id}`)) || planner.runs.flatMap((r) => (r.process ?? []).filter((s) => s.kind === 'load' && s.name === name && s.state === 'done' && s.ended! - s.began > 500).map((s) => s.ended! - s.began))[0] || 0;
  /** One that was never loaded takes as long for each byte as those that were. */
  const loads = $derived.by(() => {
    if (!model) return 0;
    const own = loadTime(model.id, model.name);
    if (own) return own;
    const known = models.map((m) => ({ bytes: m.bytes, ms: loadTime(m.id, m.name) })).filter((m) => m.ms);
    return known.length ? (model.bytes * known.reduce((sum, m) => sum + m.ms, 0)) / known.reduce((sum, m) => sum + m.bytes, 0) : 0;
  });
  const tools = $derived(app.tools.map((t) => ({ id: t.key, name: labelOf(t.key), about: aboutOf(t) })));
  const usable = $derived(app.skills.filter((s) => s.on && !s.problem));
  const skills = $derived(usable.map((s) => ({ id: s.name, name: s.name, about: s.description })));
  /** Tools and skills are read out of the instructions. They have no fields of their own. */
  const inText = $derived(named(draft.prompt, [...app.tools, ...draft.tools.map((key) => ({ key }))], [...usable, ...draft.skills.map((name) => ({ name }))]));
  $effect(() => { for (const key of ['tools', 'skills'] as const) if (draft[key].join() !== inText[key].join()) draft[key] = inText[key]; });
  let box = $state<HTMLTextAreaElement>();
  /** Puts a tool or a skill where one writes, or takes it out. */
  function pick(mark: string, there: boolean) {
    if (there) { draft.prompt = without(draft.prompt, mark); return; }
    const at = box?.selectionStart ?? draft.prompt.length;
    const before = draft.prompt.slice(0, at).replace(/(^|\s)[@/]$/, '$1');
    const after = draft.prompt.slice(at);
    const put = `${before && !/\s$/.test(before) ? ' ' : ''}${mark}${after && !/^[\s.,;:!?)]/.test(after) ? ' ' : ''}`;
    draft.prompt = `${before}${put}${after}`;
    void tick().then(() => box?.setSelectionRange((before + put).length, (before + put).length));
  }
  /** An @ or a / at the beginning of a word opens its list. */
  function typed(area: HTMLTextAreaElement) {
    const sign = /(?:^|\s)([@/])$/.exec(area.value.slice(0, area.selectionStart))?.[1];
    for (const [id, mark] of [['task-tools-list', '@'], ['task-skills-list', '/']]) { const list = document.getElementById(id!); const open = list?.matches(':popover-open'); if (sign === mark && !open && (mark === '@' ? tools : skills).length) list?.showPopover(); else if (sign !== mark && open) list?.hidePopover(); }
  }

  let issues = $state.raw<TaskIssue[]>([]);
  $effect(() => {
    const task = $state.snapshot(draft) as Task;
    void [app.models, app.settings?.context, app.settings?.startup];
    let here = true;
    const soon = setTimeout(() => void planner.check(task).then((all) => { if (here) issues = all; }, () => {}), 250);
    return () => { here = false; clearTimeout(soon); };
  });
  /** First what the task is, then when it runs. */
  let step = $state(0);
  /** What is wrong is said on the screen where it can be changed. */
  const here = $derived(issues.filter((i) => (i.about === 'time') === (step === 1)));
  const startDay = $derived(new Date(`${draft.time.date}T12:00`).getDay() || 0);
  /** The days on which it runs. A click on one makes it a task of every week. */
  const weekdays = $derived(({ once: [], monthly: [], daily: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekly: draft.time.days?.length ? draft.time.days : [startDay] } as Record<string, number[]>)[draft.time.repeat]!);
  function pickDay(day: number) {
    const now = weekdays.includes(day) ? weekdays.filter((d) => d !== day) : [...weekdays, day];
    if (now.length) draft.time = { ...draft.time, repeat: 'weekly', days: now.sort() };
  }
  /** The model that changes them: the one of the task, or the one in use. */
  const writer = $derived(model?.name ?? (app.model?.chats ? app.model.name : ''));
  /** What the model should change in the instructions. */
  let asking = $state(false);
  let wish = $state('');
  async function write() { if (await planner.write(wish)) [wish, asking] = ['', false]; }
  const stops = $derived(issues.some((i) => i.level === 'stop'));
  /** Nothing is called missing before somebody has begun. What the tick below is for needs no line of its own. */
  const begun = $derived(draft.id !== '' || draft.name.trim() !== '' || draft.prompt.trim() !== '');
  const shown = $derived([...(step ? [] : inText.unknown).slice(0, 1).map((name) => ({ level: 'warn' as const, text: text.noTool(name) })), ...(!step && inText.addresses.length && !draft.tools.some((t) => /read_web_page|youtube_video|^mcp/.test(t)) ? [{ level: 'warn' as const, text: text.noPage }] : []), ...here.filter((i) => i.about !== 'start' && (begun || !['name', 'prompt'].includes(i.about)))].slice(0, 3));
  /** The next times, as they come out of what was chosen. */
  const runs = $derived.by(() => { const all: number[] = []; for (let at = Date.now(); all.length < 3; ) { const next = nextAfter(draft.time, at); if (next === null) break; all.push(next); at = next; } return all; });
  // After the popup itself has opened, which takes the focus to its first button.
  const first = (field: HTMLElement) => { void tick().then(() => field.focus()); };
</script>

<Sheet title={draft.id ? text.edit : text.add} close={strings.downloads.close} width={820} high={540} onclose={() => planner.close()}>
  <form id="task-form" onsubmit={(e) => { e.preventDefault(); if (step === 0) step = 1; else void planner.save(); }}>
    {#if step === 0}
      <label for="task-name">{text.name}</label><input id="task-name" type="text" maxlength="80" placeholder={text.nameHint} bind:value={draft.name} {@attach first} />
      <label class="second" for="task-prompt">{text.prompt}</label>
      <div class="box">
        <textarea id="task-prompt" class="scroll" placeholder={text.promptHint} readonly={planner.writing} bind:this={box} bind:value={draft.prompt} oninput={(e) => typed(e.currentTarget)}></textarea>
          {#if asking}<div class="ask">
            <label class="wish"><input type="text" aria-label={text.write} placeholder={draft.prompt.trim() ? text.changeHint : text.createHint} readonly={planner.writing} bind:value={wish} {@attach first} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void write(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); asking = false; } }} /><span class="muted" data-content>{writer}</span></label>
            <button type="button" disabled={planner.writing || !wish.trim()} onclick={write}>{text.send}</button>
          </div>{/if}
          <div class="bar">
            <Ticks small id="task-tools" label={text.tool} none={`@ ${text.tool}`} all={tools} chosen={draft.tools} onpick={(key) => pick(toolMark(key), draft.tools.includes(key))} />
            {#if skills.length}<Ticks small id="task-skills" label={text.skill} none={`/ ${text.skill}`} all={skills} chosen={draft.skills} onpick={(name) => pick(skillMark(name), draft.skills.includes(name))} />{/if}
            <span class="muted free" role="status">{planner.writing ? text.writing : ''}</span>
            {#if planner.canUndo && !planner.writing}<button type="button" class="plain" onclick={() => planner.undo()}>{text.undo}</button>{/if}
            <button type="button" class="tag" aria-expanded={asking} disabled={planner.writing} onclick={() => (asking = !asking)}>{text.write}</button>
          </div>
      </div>
      <div class="four">
        <span><label for="task-model">{text.model}</label>{#if models.length}<select id="task-model" bind:value={draft.model}><option value="" disabled>{text.choose}</option>{#each models as one (one.id)}<option value={one.id}>{one.name}</option>{/each}</select>{:else}<button type="button" onclick={() => app.findModels('chat')}>{text.findModel}</button>{/if}</span>
        <span><label for="task-context">{text.context}</label><select id="task-context" title={text.contextAbout} value={String(draft.context ?? '')} onchange={(e) => (draft.context = Number(e.currentTarget.value) || undefined)}><option value="">{text.usualContext(kilo(usual))}</option>{#each lengths as { n, none, name } (n)}<option value={String(n)} disabled={none}>{name}</option>{/each}</select></span>
        <span><label for="task-max">{text.maxTokens}</label><input id="task-max" type="number" min={LEAST_ANSWER} max={mostIn(context)} step="1" title={text.maxTokensAbout(mostIn(context).toLocaleString('en'))} value={draft.maxTokens ?? longestIn(context)} oninput={(e) => { const now = e.currentTarget.valueAsNumber; draft.maxTokens = Number.isNaN(now) || now === longestIn(context) ? undefined : now; }} /></span>
        <span><label for="task-thinks">{text.thinking}</label><select id="task-thinks" value={draft.thinks ? 'on' : 'off'} onchange={(e) => (draft.thinks = e.currentTarget.value === 'on')}><option value="off">{text.thinkings.off}</option><option value="on">{text.thinkings.on}</option></select></span>
      </div>
    {:else}
      <div class="rows">
        <span><label for="task-day">{draft.time.repeat === 'once' ? text.dayOnce : text.day}</label><When id="task-day" kind="date" bind:value={draft.time.date} /></span>
        <span><label for="task-time">{text.time}</label><When id="task-time" kind="time" bind:value={draft.time.time} /></span>
        <span><label for="task-repeat">{text.repeat}</label><select id="task-repeat" bind:value={draft.time.repeat}>{#each Object.entries(text.repeats) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></span>
        <span><span class="label">{text.weekdays}</span><div class="line" role="group" aria-label={text.weekdays}>{#each [1, 2, 3, 4, 5, 6, 0] as day}<button type="button" aria-pressed={weekdays.includes(day)} aria-label={text.weekday[day]} onclick={() => pickDay(day)}>{text.short[day]}</button>{/each}</div></span>
        <span><label for="task-late">{text.late}</label><select id="task-late" bind:value={draft.late}>{#each Object.entries(text.lates) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></span>
        <span><label for="task-makes">{text.makes}</label><select id="task-makes" bind:value={draft.makes}>{#each Object.entries(text.made) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select></span>
        <span><label for="task-file">{text.file}</label><input id="task-file" type="text" maxlength="100" placeholder={`${draft.name.trim() || text.nameHint} {date}`} title={text.fileAbout} disabled={draft.makes === 'answer'} bind:value={() => draft.file ?? '', (v) => (draft.file = v || undefined)} /></span>
      </div>
    {/if}
    <div class="end">
      {#if shown.length}<ul aria-label={text.checks}>{#each shown as one (one.text)}<li class={one.level}><Icon name="warning" /><span data-content>{one.text}</span></li>{/each}</ul>
      {:else if !step && (draft.tools.length || draft.skills.length)}<p class="muted">{text.approve}</p>{/if}
    </div>
  </form>
  {#snippet foot()}
    <div class="left">{#if step === 1}<p class="muted" role="status">{runs.length ? text.nextOnes(runs.map((at) => date(at)), timeOf(runs[0]!)) : text.noNext}</p>
      {#if app.settings}<label><input type="checkbox" checked={app.settings.startup} onchange={(e) => app.change({ startup: e.currentTarget.checked })} />{text.starts}</label>{/if}
      {:else if takes}<p class="muted">{text.takes(takes.gpu ? memoryGb(takes.gpu) : '', takes.ram ? memoryGb(takes.ram) : '')}</p><p class="muted">{loads ? text.loads(Math.max(1, Math.round(loads / 1000))) : text.loadsLater}</p>{/if}</div>
    {#if step === 0}<button type="button" onclick={() => planner.leave()}>{text.cancel}</button><button class="primary" form="task-form" disabled={here.some((i) => i.level === 'stop')}>{text.nextStep}</button>
    {:else}<button type="button" onclick={() => (step = 0)}>{text.backStep}</button><button class="primary" form="task-form" disabled={stops}>{text.save}</button>{/if}
  {/snippet}
</Sheet>

<style>
  form { flex: 1 !important; min-height: 0; display: flex; flex-direction: column; }
  form > * { flex: none; }
  label { display: block !important; margin-bottom: 4px; font-size: 13px; color: var(--muted); }
  input, select, textarea { width: 100%; min-width: 0; }
  input[type='checkbox'] { width: 17px; }
  .second { margin-top: 12px; }
  /* The field and what belongs to it: tools and skills for its text at the left, and the pencil at the right. */
  .box { flex: 1; min-height: 108px; display: flex; flex-direction: column; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; }
  .box:focus-within { border-color: var(--action); }
  textarea { flex: 1; min-height: 0 !important; max-height: none !important; padding: 8px 10px; border: 0 !important; background: none; outline: none; resize: none !important; field-sizing: fixed !important; }
  .ask { flex: none; display: flex; gap: 6px; padding: 6px; border-top: 1px solid var(--line); }
  /* The name of the model stands inside the field, at its right end. */
  .wish { flex: 1; min-width: 0; display: flex !important; align-items: center; gap: 10px; margin: 0; padding-right: 10px; border: 1px solid var(--line-strong); border-radius: 4px; }
  .wish:focus-within { border-color: var(--action); }
  .wish input { flex: 1; border: 0 !important; background: none; outline: none !important; box-shadow: none !important; }
  .wish span { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ask button { min-height: 32px; }
  .bar { flex: none; display: flex; align-items: center; gap: 4px; min-height: 36px; padding: 2px 4px; font-size: 13px; }
  .bar > .muted { flex: 1; min-width: 0; padding: 0 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar .free { text-align: right; }
  .bar button { min-height: 30px; font-size: 13px; }
  .bar .tag { min-height: 24px; height: 24px; margin-right: 4px; padding: 0 8px; font-size: 12px; }
  .tag[aria-expanded='true'] { border-color: var(--action); color: var(--action); }
  .four { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
  .four > span { min-width: 0; display: flex; flex-direction: column; }
  /* One setting in each row, as in the settings of Windows. */
  .rows { flex: 1; min-height: 0; display: flex; flex-direction: column; margin: -12px 0; }
  .rows > span { flex: 1; min-height: 44px; display: grid; grid-template-columns: minmax(0, 1fr) 360px; align-items: center; gap: 20px; }
  .rows > span + span { border-top: 1px solid var(--line); }
  .rows label, .label { margin: 0 !important; font-size: 14px !important; color: var(--text) !important; }
  .line { display: flex; gap: 4px; }
  .line button { flex: 1; min-width: 0; min-height: 32px; padding: 0; font-size: 13px; }
  .line [aria-pressed='true'] { background: var(--action); border-color: var(--action); color: var(--on-action); }
  .end { margin-top: 12px; font-size: 13px; }
  /* Its line is always there, so that nothing jumps when a message comes or goes. */
  .end { min-height: 20px; }
  ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
  li { display: flex; gap: 7px; }
  li :global(svg) { flex: none; width: 15px; height: 15px; margin-top: 1px; }
  .stop :global(svg) { color: var(--danger); }
  .warn :global(svg) { color: var(--spill-text); }
  .left { min-height: 42px; flex: 1; min-width: 0; display: grid; gap: 3px; align-content: center; font-size: 13px; }
  .left p { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .left label { display: flex !important; align-items: center; gap: 8px; margin: 0; }
</style>
