<script lang="ts">
  import { untrack } from 'svelte';
  import ChatView from '../components/ChatView.svelte';
  import Choice from '../components/Choice.svelte';
  import Icon from '../components/Icon.svelte';
  import Pictures from '../components/Pictures.svelte';
  import Sign from '../components/Sign.svelte';
  import Thumb from '../components/Thumb.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { lookOf } from '../lib/artifacts.ts';
  import type { Made, MadeFile } from '../lib/backend/types.ts';
  import { LOOKS } from '../lib/looks.ts';
  import { age, clockTime, date } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  /** What was made in chats and in the Playground, as cards with a small picture, or as a list. One that is opened has the page for itself. */
  let { app }: { app: App } = $props();
  const text = strings.library;
  const PAGE = 60;
  let tab = $state<'all' | 'star'>('all');
  let sort = $state<(typeof LOOKS)[number] | 'image' | ''>('');
  let view = $state<'grid' | 'list'>(localStorage.getItem('library') === 'list' ? 'list' : 'grid');
  let wanted = $state('');
  let all = $state.raw<Made[]>([]);
  let [more, ready] = $state([false, false]);
  let chosen = $state.raw<Made | null>(null);
  let asking = $state<string | null>(null);
  const filtered = $derived(tab === 'star' || sort !== '' || wanted !== '');
  const nameOf = (made: Made) => made.files.at(-1)!.name ?? made.prompt;
  const sortOf = (made: Made) => (made.kind === 'image' ? text.image : text.looks[lookOf(nameOf(made))]);
  const when = (time: number) => { const day = age(time); return day === 'today' ? clockTime(time) : day === 'older' ? date(time) : strings.chats[day]; };
  const about = (made: Made) => [sortOf(made), made.kind === 'artifact' && made.files.length > 1 ? text.versions(made.files.length) : '', when(made.at)].filter(Boolean).join(', ');
  const address = (made: Made, file: MadeFile) => `/app/made/${made.id}/${file.path}`;

  /** As many as fit the free room, so that nothing is scrolled. The others are on the next pages. */
  const CARD = { width: 168, high: 146, line: 51, gap: 12 };
  let room = $state({ width: 0, height: 0 });
  let first = $state(0);
  const columns = $derived(view === 'list' ? 1 : Math.max(1, Math.floor((room.width + CARD.gap) / (CARD.width + CARD.gap))));
  const fits = $derived(columns * Math.max(1, view === 'list' ? Math.floor(room.height / CARD.line) : Math.floor((room.height + CARD.gap) / (CARD.high + CARD.gap))));
  /** The rows share what is left, but a single one does not grow over the whole page. */
  const high = $derived(Math.min(200, Math.floor((room.height + CARD.gap) / Math.max(1, Math.floor((room.height + CARD.gap) / (CARD.high + CARD.gap))) - CARD.gap)));
  const shown = $derived(room.width ? all.slice(first, first + fits) : []);
  const further = $derived(first + fits < all.length || more);
  const measure = (area: HTMLElement) => {
    const sizes = new ResizeObserver(([one]) => { room = { width: one!.contentRect.width, height: one!.contentRect.height }; });
    sizes.observe(area);
    return () => sizes.disconnect();
  };
  // After deleting, or in a larger window, the page may be past the end.
  $effect(() => { if (first && first >= all.length) first = Math.max(0, (Math.ceil(all.length / fits) - 1) * fits); });
  async function turn(by: 1 | -1) {
    if (by < 0) { first = Math.max(0, first - fits); return; }
    if (!further) return;
    if (first + 2 * fits > all.length && more) await read(all.at(-1)!.at);
    if (first + fits < all.length) first += fits;
  }
  /** The wheel turns the pages too, one at a time. */
  let turned = 0;
  function wheel(event: WheelEvent) {
    if (Math.abs(event.deltaY) < 8 || Date.now() - turned < 300) return;
    turned = Date.now();
    void turn(event.deltaY > 0 ? 1 : -1);
  }

  async function read(before?: number) {
    const shown = { search: wanted, star: tab === 'star', most: PAGE, ...(sort ? { look: sort } : {}), ...(before ? { before } : {}) };
    await app.attempt(async () => {
      const found = await app.backend.library(shown);
      if (shown.search !== wanted) return;
      all = before ? [...all, ...found] : found;
      [more, ready] = [found.length === PAGE, true];
    });
  }
  // Also when something new is made meanwhile.
  $effect(() => { void [wanted, tab, sort]; untrack(() => (first = 0)); });
  $effect(() => { void [wanted, tab, sort, app.made]; const soon = setTimeout(() => void read(), wanted ? 150 : 0); return () => clearTimeout(soon); });
  $effect(() => localStorage.setItem('library', view));
  /** An artifact is opened with its chat beside it, where it is also changed. */
  async function choose(made: Made) {
    if (made.kind === 'artifact') await app.openMade(made);
    if (made.kind === 'image' || app.artifact) chosen = made;
  }
  function back() { chosen = null; app.leaveMade(); }
  $effect(() => () => app.leaveMade());
  $effect(() => { if (app.shelf) untrack(() => { if (chosen) back(); }); });
  // Closed in its own panel.
  $effect(() => { if (chosen?.kind === 'artifact' && !app.artifact) untrack(back); });
  // Opened from a run of a task.
  $effect(() => { const id = app.wanted; if (!id || !ready) return; untrack(() => { app.wanted = ''; void find(id); }); });
  /** It may be older than what the first page shows. */
  async function find(id: string) { const one = all.find((m) => m.id === id) ?? await app.backend.madeById(id).catch(() => null); if (one) void choose(one); else app.toasts.tell(text.gone, 'error'); }
  async function remove(id: string) { asking = null; await app.attempt(() => app.backend.removeMade([id])); }
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && chosen?.kind === 'image' && !e.defaultPrevented) back(); }} />
<div class="page">
  <!-- One that is opened has the page for itself. -->
  <!-- Its name stands in the menu already. -->
  <header hidden={chosen !== null || !(all.length || filtered)}>
    {#if all.length || filtered}
      <Choice label={text.show} options={['all', 'star']} names={text.tabs} value={tab} onpick={(one) => (tab = one)} />
      <select aria-label={text.sort} bind:value={sort}><option value="">{text.allSorts}</option>{#each LOOKS as one}<option value={one}>{text.many[one]}</option>{/each}<option value="image">{text.many.image}</option></select>
      <input type="search" aria-label={text.search} placeholder={text.search} bind:value={wanted} />
      <button class="plain icon" aria-label={view === 'grid' ? text.asList : text.asGrid} title={view === 'grid' ? text.asList : text.asGrid} onclick={() => (view = view === 'grid' ? 'list' : 'grid')}><Icon name={view === 'grid' ? 'list' : 'tidy'} /></button>
    {/if}
  </header>
  <div class="work">
    {#if ready && !all.length && !filtered}
      <div class="centre"><Sign of="library" size={44} /><h2>{text.none}</h2><p class="muted">{text.what}</p><button class="primary" onclick={() => app.openChat(null)}>{text.begin}</button></div>
    {:else}
      <div class="room" inert={chosen !== null} onwheel={wheel} {@attach measure}>
        <div class={['all', view]} style:--columns={columns} style:--high="{high}px">
          {#each shown as made (made.id)}
            <div class="card" data-content>
              <button class="plain open" aria-label={strings.artifacts.open(nameOf(made))} onclick={() => choose(made)}>
                <Thumb {app} {made} />
                <span class="words"><span class="name">{nameOf(made)}</span><span class="muted">{about(made)}</span></span>
              </button>
              <span class={['keys', { pinned: made.star }]}>
                <button class="plain icon star" aria-pressed={made.star} aria-label={text.star(nameOf(made))} title={made.star ? text.unpin : text.pin} onclick={() => app.attempt(() => app.backend.starMade(made.id, !made.star))}><Icon name="pin" solid={made.star} /></button>
                <button class="plain icon" aria-label={text.remove(nameOf(made))} title={strings.chats.remove} onclick={() => (asking = made.id)}><Icon name="remove" /></button>
              </span>
              {#if asking === made.id}<div class="sure" role="group" aria-label={text.remove(nameOf(made))}><p>{text.sure(nameOf(made), made.kind === 'image' ? 1 : made.files.length)}</p><span><button onclick={() => (asking = null)}>{strings.chats.keep}</button><button class="danger" onclick={() => remove(made.id)}>{strings.chats.remove}</button></span></div>{/if}
            </div>
          {/each}
        </div>
        {#if ready && !all.length}<p class="muted nothing">{strings.chats.nothing}</p>{/if}
      </div>
      {#if first || further}<nav class="pages" aria-label={text.pages} inert={chosen !== null}>
        <button class="plain icon flip" aria-label={text.before} title={text.before} disabled={!first} onclick={() => turn(-1)}><Icon name="right" /></button>
        <span class="muted">{text.part(first + 1, first + shown.length, more ? 0 : all.length)}</span>
        <button class="plain icon" aria-label={text.after} title={text.after} disabled={!further} onclick={() => turn(1)}><Icon name="right" /></button>
      </nav>{/if}
    {/if}
    {#if chosen}
      <div class="opened">
        <div class="bar"><button class="plain opener" onclick={back} {@attach (button) => button.focus({ focusVisible: false } as FocusOptions)}><Icon name="back" />{strings.artifacts.back}</button></div>
        {#if chosen.kind === 'artifact'}<div class="beside"><ChatView {app} /></div>
        {:else}
          <!-- The same as for a document: what was asked at the left, and what was made at the right. -->
          <div class="beside">
            <div class="talk scroll">
              <div class="said">{#each chosen.inputs as file (file.path)}<img src={address(chosen, file)} alt={file.name ?? text.given} title={text.given} />{/each}<p data-content>{chosen.prompt}</p></div>
              <dl>{#each strings.images.about(chosen) as [name, value] (name)}<dt>{name}</dt><dd data-content>{value}</dd>{/each}</dl>
              <button onclick={() => { const made = chosen!; back(); app.drawing.again(made); }}>{strings.images.again}</button>
            </div>
            <div class="made"><header class="top"><h2 data-content title={chosen.prompt}>{chosen.prompt}</h2><span class="muted">{String(chosen.settings.size ?? '').replace('x', ' × ')}</span></header><div class="frame"><Pictures {app} made={chosen} /></div></div>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .page { container-type: inline-size; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  header[hidden] { display: none; }
  header input { flex: 1 1 200px; min-width: 130px; max-width: 420px; margin-right: auto; }
  .centre { height: 100%; }
  .centre h2 { font-size: 28px; font-weight: 600; }
  .work { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .room { flex: 1; min-height: 0; padding: 14px 20px; overflow: clip; }
  .pages { flex: none; display: flex; align-items: center; justify-content: center; gap: 10px; height: 44px; border-top: 1px solid var(--line); font-size: 13px; font-variant-numeric: tabular-nums; }
  .card { position: relative; min-width: 0; background: var(--surface); }
  .open { display: flex; width: 100%; min-width: 0; padding: 0; text-align: left; }
  .words { min-width: 0; display: grid; }
  .words > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name { font-weight: 600; }
  .words .muted { font-size: 13px; font-variant-numeric: tabular-nums; }
  .keys { position: absolute; display: flex; opacity: 0; }
  .keys.pinned, .card:is(:hover, :focus-within) .keys { opacity: 1; }
  .keys.pinned:not(.card:is(:hover, :focus-within) *) > :last-child { display: none; }
  .star[aria-pressed='true'] { color: var(--action); }
  /* Cards */
  .grid { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: 12px; }
  .grid .card { border: 1px solid var(--line); border-radius: 6px; overflow: hidden; height: var(--high); }
  .grid .card:hover { border-color: var(--line-strong); }
  .grid .open { height: 100%; flex-direction: column; border: 0; border-radius: 0; }
  .grid .open:hover { background: none; }
  .grid .open :global(.thumb) { width: 100%; flex: 1; min-height: 0; border-bottom: 1px solid var(--line); }
  .grid .words { flex: none; width: 100%; padding: 4px 10px 5px; font-size: 14px; line-height: 19px; }
  .grid .keys { top: 6px; right: 6px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; }
  /* Around the whole card, because the small picture would cover it inside. */
  .open:focus-visible { outline: none; }
  .card:has(.open:focus-visible) { outline: 2px solid var(--action); outline-offset: 2px; }
  /* Lines */
  .list .card + .card { border-top: 1px solid var(--line); }
  .list .open { align-items: center; gap: 12px; height: 50px; padding: 4px 90px 4px 6px; border: 0; }
  .list .open :global(.thumb) { flex: none; width: 62px; height: 40px; border: 1px solid var(--line); border-radius: 4px; }
  .list .keys { top: 50%; right: 8px; transform: translateY(-50%); }
  .sure { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 12px; padding: 12px; background: var(--panel); text-align: center; }
  .grid .sure { flex-direction: column; gap: 8px; padding: 8px; font-size: 14px; }
  .list .sure { justify-content: flex-end; }
  .sure span { display: flex; gap: 8px; }
  .sure p { min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .nothing { padding: 20px 0; }
  .opened { position: absolute; z-index: 3; inset: 0; display: flex; flex-direction: column; background: var(--surface); }
  .bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 16px 6px 8px; border-bottom: 1px solid var(--line); }
  .beside { position: relative; flex: 1; min-height: 0; display: flex; }
  .talk { flex: 1 1 40%; min-width: 0; padding: 20px; }
  .said { width: fit-content; max-width: 88%; margin-left: auto; padding: 10px 14px; background: var(--hover); border-radius: 12px; overflow-wrap: anywhere; }
  .said img { display: block; max-width: 160px; max-height: 120px; margin-bottom: 8px; border-radius: 4px; }
  dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 16px; margin: 22px 0 18px; font-size: 14px; }
  dt { color: var(--muted); }
  dd { margin: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .made { flex: 1 1 60%; min-width: 0; display: flex; flex-direction: column; border-left: 1px solid var(--line); }
  .top { min-height: 46px; padding: 6px 16px 6px 20px; flex-wrap: nowrap; }
  .top h2 { flex: 1; min-width: 0; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .top .muted { flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
  .frame { flex: 1; min-height: 0; padding: 16px 20px; }
  @media (max-width: 860px) { .beside:has(.made) { flex-direction: column-reverse; } .made { flex: 1 1 62%; min-height: 0; border-left: 0; border-bottom: 1px solid var(--line); } .talk { flex: 0 1 38%; min-height: 0; } }
</style>
