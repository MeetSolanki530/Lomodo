<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { type Format, type Version, calledBy, endingOf, formatsOf, lookOf } from '../lib/artifacts.ts';
  import { edge } from '../lib/edge.ts';
  import { sentAt } from '../lib/format.ts';
  import type { Part } from '../lib/rewrite.ts';
  import { copyArtifact, saveAs } from '../lib/saving.ts';
  import { strings } from '../lib/strings.ts';
  import ArtifactView from './ArtifactView.svelte';
  import ChangeBar from './ChangeBar.svelte';
  import Icon from './Icon.svelte';

  /** One artifact with its versions. Every change, by the person or by the model, is a new version, and none is lost. */
  let { app, name, versions, at, chat, onat, onchange, onpart, onclose }: { app: App; name: string; versions: Version[]; /** The version that is shown, from 0. */ at: number; /** The chat it belongs to. */ chat: string; onat: (at: number) => void;
    /** Keeps what the person wrote as a new version. */ onchange: (text: string, where: { name: string; chat: string; library?: string }) => Promise<void>; /** The model should change this part. True when something came of it. */ onpart: (part: Part, wish: string) => Promise<boolean>; onclose: () => void } = $props();
  const text = strings.artifacts;
  const id = $props.id();
  const source = $derived(versions[at]?.text ?? '');
  const last = $derived(versions.length - 1);
  /** What was asked for comes first. */
  const formats = $derived(formatsOf(name, source, app.inWindow).toSorted((a, b) => Number(b === versions[at]?.as) - Number(a === versions[at]?.as)));
  /** Only these are written in code. A document, a table and a text are not, and Edit shows how they are written. */
  const hasCode = $derived(['page', 'picture'].includes(lookOf(name)));
  const called = $derived(calledBy(name, versions[at]?.as));
  /** The chat is not in sight, because this covers it. */
  let narrow = $state(matchMedia('(max-width: 1000px)').matches);
  onMount(() => { const small = matchMedia('(max-width: 1000px)'); const look = () => (narrow = small.matches); small.addEventListener('change', look); return () => small.removeEventListener('change', look); });
  const byWhom = (one: Version) => [one.mine ? text.byYou : one.by ? text.by(one.by) : '', one.at ? sentAt(one.at) : ''].filter(Boolean).join(', ');
  let [code, copied, busy, large, place] = $state([false, false, false, false, '']);
  let forms = $state<HTMLElement>();
  let list = $state<HTMLElement>();
  let area = $state<HTMLElement>();
  /** The text while the person changes it. */
  let draft = $state<string | null>(null);
  /** Where it belongs, and how it was when the writing began. By the time it is kept, something else may be open. */
  let begun: { name: string; chat: string; text: string; library?: string } = { name: '', chat: '', text: '' };
  /** Also on the disk, because the window may be closed while somebody writes. */
  const kept = () => `draft ${begun.chat} ${begun.name}`;
  function begin(from: string | null = null) { stopAsking(); begun = { name, chat, text: source, library: app.libraryOf(name) }; draft = from ?? source; }
  $effect(() => { if (draft !== null && draft !== begun.text) { try { localStorage.setItem(kept(), draft); } catch { /* No room. It is still on the page. */ } } });
  const forget = () => localStorage.removeItem(kept());
  onMount(() => { const left = localStorage.getItem(`draft ${chat} ${name}`); if (left !== null && left !== source) begin(left); });
  /** What the model should change. */
  let marked = $state.raw<Part | null>(null);
  /** Where the button for a selection stands. */
  let spot = $state.raw<(Part & { x: number; y: number }) | null>(null);
  const stopAsking = () => { [marked, spot] = [null, null]; CSS.highlights?.delete('part'); };
  /** Changes only with what is shown, and not with every word of an answer in the chat. */
  const shown = $derived(`${name} ${at} ${versions.length}`);
  const only = $derived(name);
  $effect(() => { void shown; [place, spot] = ['', null]; if (untrack(() => app.rewriting) === null) stopAsking(); });
  $effect(() => { void only; code = false; });

  async function save(format: Format) {
    forms?.hidePopover();
    [busy, place] = [true, ''];
    await app.attempt(async () => { place = await saveAs(app.backend, name, source, format); });
    busy = false;
  }
  async function copy() {
    if (!await app.attempt(() => copyArtifact(name, source))) return;
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
  async function keep() {
    const [now, { text: was, ...where }] = [draft, begun];
    draft = null;
    if (now !== null && now !== was && now.trim()) await onchange(now, where);
    if (now !== null) forget();
  }
  // Whoever goes away while writing finds the text as the next version.
  onDestroy(() => { void keep(); app.stopRewriting(); CSS.highlights?.delete('part'); });

  /** The marked words themselves, when they stand there as they look and only once. Otherwise their whole block is changed, which is tinted. */
  function exactly(words: string, start: number, end: number): Part | null {
    const wanted = words.trim();
    const at = source.indexOf(wanted, start);
    return wanted.length > 2 && at >= 0 && at + wanted.length <= end && source.indexOf(wanted, at + 1) < 0 ? { start: at, end: at + wanted.length } : null;
  }
  /** Something was marked in a web page. It only tells the words, and the place is found in its text. */
  function markedInPage(words: string, x: number, y: number) {
    spot = null;
    const part = draft === null && !marked ? exactly(words, 0, source.length) : null;
    if (part && area) spot = { ...part, x: Math.max(8, Math.min(x, area.clientWidth - 190)), y: Math.max(8, Math.min(y + 6, area.clientHeight - 44)) };
  }
  /** What is marked in the document or in the code, as a place in its text. */
  function look() {
    const choice = getSelection();
    spot = null;
    if (draft !== null || marked || !area || !choice || choice.isCollapsed || !choice.rangeCount) return;
    const range = choice.getRangeAt(0);
    if (!area.contains(range.commonAncestorContainer) || !choice.toString().trim()) return;
    let part: Part | null = null;
    const pre = area.querySelector<HTMLElement>('pre[data-source]');
    if (pre?.contains(range.commonAncestorContainer)) {
      const before = document.createRange();
      before.setStart(pre, 0);
      before.setEnd(range.startContainer, range.startOffset);
      const start = before.toString().length;
      if (pre.textContent === source) part = { start, end: start + range.toString().length };
    } else {
      const blocks = [...area.querySelectorAll<HTMLElement>('.block')].filter((b) => range.intersectsNode(b) && choice.containsNode(b, true));
      if (blocks.length) part = exactly(choice.toString(), Number(blocks[0]!.dataset.start), Number(blocks.at(-1)!.dataset.end)) ?? { start: Number(blocks[0]!.dataset.start), end: Number(blocks.at(-1)!.dataset.end) };
    }
    if (!part) return;
    const [end, box] = [[...range.getClientRects()].at(-1) ?? range.getBoundingClientRect(), area.getBoundingClientRect()];
    spot = { ...part, x: Math.max(8, Math.min(end.right - box.left, box.width - 190)), y: Math.max(8, Math.min(end.bottom - box.top + 6, box.height - 44)) };
  }
  function ask(part: Part) {
    const choice = getSelection();
    if (choice?.rangeCount && !choice.isCollapsed && 'highlights' in CSS) CSS.highlights.set('part', new Highlight(choice.getRangeAt(0).cloneRange()));
    choice?.removeAllRanges();
    [marked, spot] = [part, null];
    void tick().then(() => area?.querySelector('form')?.scrollIntoView({ block: 'nearest' }));
  }
  async function change(wish: string) { if (marked && await onpart(marked, wish)) stopAsking(); }
  /** All of it is changed by asking in the chat, where the model can also use its tools or ask back. */
  function write() { large = false; if (narrow) onclose(); void tick().then(() => document.querySelector<HTMLElement>('[data-message]')?.focus()); }
</script>

<svelte:document onpointerup={() => setTimeout(look)} onkeyup={(e) => { if (e.shiftKey || e.key === 'Shift') look(); }} />
{#snippet bar()}<ChangeBar {app} hint={text.changePart} onask={change} onclose={stopAsking} />{/snippet}
<aside class={{ whole: large }} aria-label={text.label} {@attach large ? undefined : edge('artifact', { side: 'left', share: true, least: 28 })}>
  <header>
    {#if versions.length > 1}
      <button class="plain opener title" disabled={draft !== null} aria-label={text.versionsOf(name)} title={called} popovertarget="{id}-versions"><h2 data-content>{called}</h2><Icon name="down" /></button>
      <div id="{id}-versions" class="menu" popover aria-label={text.versions} bind:this={list}>
        {#each versions.toReversed() as one, i}{const n = $derived(versions.length - 1 - i)}
          <button type="button" class="plain row" aria-current={n === at ? 'true' : undefined} onclick={() => { list?.hidePopover(); onat(n); }}><span class="mark">{#if n === at}<Icon name="check" />{/if}</span><span class="words"><span>{text.version(n + 1)}</span><span class="muted">{byWhom(one)}</span></span></button>{/each}
      </div>
      <span class="muted now" role="status">{text.versionOf(at + 1, versions.length)}</span>
    {:else}<h2 class="alone" data-content title={called}>{called}</h2>{/if}
    <span class="tools">
      {#if draft !== null}
        <button onclick={() => { draft = null; forget(); }}>{strings.chat.leave}</button><button class="primary" disabled={draft === source || !draft.trim()} onclick={keep}>{text.keep}</button>
      {:else}
        {#if large || narrow}<button class="plain icon" aria-label={text.askHere} title={text.askHere} onclick={write}><Icon name="chat" /></button>{/if}
        <button class="plain icon" aria-label={text.edit} title={text.edit} disabled={app.rewriting !== null} onclick={() => begin()}><Icon name="edit" /></button>
        {#if hasCode}<button class="plain icon" aria-label={code ? text.view : text.code} title={code ? text.view : text.code} onclick={() => { if (!app.rewriting) stopAsking(); code = !code; }}><Icon name={code ? 'eye' : 'api'} /></button>{/if}
        <button class="plain icon" aria-label={copied ? text.copied : text.copy} title={copied ? text.copied : text.copy} onclick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>
        <button class="plain opener save" aria-label={text.save} title={text.save} disabled={busy} popovertarget="{id}-forms"><Icon name="downloads" /><span>{text.save}</span></button>
        <div id="{id}-forms" class="menu" popover aria-label={text.save} bind:this={forms}>
          {#each formats as format (format)}<button type="button" class="plain row" onclick={() => save(format)}>{format === 'own' ? text.own(endingOf(name)) : text.formats[format]}</button>{/each}
        </div>
        <button class="plain icon size" aria-label={large ? text.smaller : text.larger} title={large ? text.smaller : text.larger} onclick={() => (large = !large)}><Icon name={large ? 'minimize' : 'maximize'} /></button>
      {/if}
      <button class="plain icon" aria-label={text.close} title={text.close} onclick={onclose}><Icon name="close" /></button>
    </span>
  </header>
  {#if busy}<p class="said muted" role="status">{text.saving}</p>{:else if place}<p class="said muted" role="status">{strings.chat.savedAt(place)}</p>{/if}
  {#if at < last && draft === null}<div class="said older"><span class="muted">{text.older}</span><button onclick={() => onchange(source, { name, chat })}>{text.useThis}</button></div>{/if}
  {#if draft !== null}
    <!-- svelte-ignore a11y_autofocus (the person has just pressed Edit) -->
    <textarea class={['scroll', { words: lookOf(name) === 'words' || lookOf(name) === 'plain' }]} autofocus spellcheck={lookOf(name) === 'words'} aria-label={text.textOf(name)} data-content bind:value={draft} onkeydown={(e) => { if (e.ctrlKey && e.key === 's') { e.preventDefault(); void keep(); } else if (e.key === 'Escape' && draft === begun.text) draft = null; }}></textarea>
  {:else}
    <div class="shown" bind:this={area}>
      {#if marked && (code || lookOf(name) !== 'words')}<div class="top">{@render bar()}</div>{/if}
      <ArtifactView {app} {name} text={source} {code} {marked} {bar} onmark={markedInPage} />
      {#if spot}<button class="spot opener" style:left="{spot.x}px" style:top="{spot.y}px" onpointerdown={(e) => e.preventDefault()} onclick={() => ask({ start: spot!.start, end: spot!.end })}><Icon name="chat" />{text.ask}</button>{/if}
    </div>
  {/if}
</aside>

<style>
  aside { container-type: inline-size; flex: 0 1 50%; width: 50%; min-width: 0; display: flex; flex-direction: column; border-left: 1px solid var(--line); background: var(--surface); }
  aside.whole { position: absolute; z-index: 3; inset: 0; width: 100% !important; max-width: none !important; border-left: 0; }
  header { flex: none; display: flex; align-items: center; gap: 4px; min-height: 52px; padding: 6px 10px 6px 12px; border-bottom: 1px solid var(--line); }
  h2 { min-width: 0; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .alone { padding-left: 6px; }
  .title { flex: 0 1 auto; min-width: 60px; gap: 4px; padding: 0 6px; }
  .now { flex: none; margin-left: 4px; font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tools { flex: none; display: flex; align-items: center; gap: 2px; margin-left: auto; }
  .tools > button:not(.plain) { margin-left: 6px; }
  @container (max-width: 560px) { .save span { display: none; } .save { padding: 0 6px; } }
  @container (max-width: 430px) { .now { display: none; } }
  .said { flex: none; padding: 8px 18px; font-size: 13px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  .older { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; background: var(--ground); }
  .menu[popover] { margin: 6px 0; min-width: 210px; max-height: 60vh; overflow-y: auto; }
  .title + .menu { position-area: bottom span-right; }
  .menu .row:has(.words) { padding-block: 5px; }
  .mark { display: grid; flex: none; width: 16px; height: 16px; color: var(--action); }
  .words { display: grid; }
  .words .muted { font-size: 13px; }
  .shown { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .top { flex: none; padding: 0 14px; border-bottom: 1px solid var(--line); background: var(--ground); }
  .spot { position: absolute; z-index: 2; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 8px; box-shadow: var(--shadow); font-size: 14px; }
  textarea { flex: 1; min-height: 0; width: 100%; padding: 16px 20px; border: 0; outline: none; resize: none; background: var(--code); color: var(--text); font: 13px/1.55 var(--mono); tab-size: 2; }
  textarea.words { display: block; font: 15px/1.6 var(--font); background: var(--surface); }
  :global(::highlight(part)) { background: color-mix(in srgb, var(--action) 26%, transparent); }
  /* In a small window it covers the page. */
  @media (max-width: 1000px) { aside { position: absolute; z-index: 3; inset: 0; width: 100%; border-left: 0; } .size { display: none; } }
</style>
