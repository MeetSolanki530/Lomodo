<script lang="ts">
  import CallHistory from '../components/call/CallHistory.svelte';
  import CallScreen from '../components/call/CallScreen.svelte';
  import Face from '../components/call/Face.svelte';
  import Icon from '../components/Icon.svelte';
  import Loading from '../components/Loading.svelte';
  import ModelBar from '../components/ModelBar.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { namedIn, spokenBy } from '../lib/call/languages.ts';
  import { warmUp } from '../lib/call/sound.ts';
  import { age, clock, date } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';

  /** A call over the whole window. Before and after it: the calls that were made, and the model for the next one. */
  let { app, onback }: { app: App; onback: () => void } = $props();
  const text = strings.talk;
  const own = $derived(app.models.filter((m) => m.chats && m.audioIn).sort((a, b) => Number(b.audioOut) - Number(a.audioOut)));
  // A model with a voice of its own is known by its languages, any other is read by Windows.
  const reader = $derived(app.canTalk && !app.model!.audioOut);
  $effect(() => { if (reader) void app.findVoices(); });
  $effect(() => app.preparePhrases());
  $effect(() => { if (app.ready && !app.talking) warmUp(); });
  const languages = $derived(app.model && own.includes(app.model) ? spokenBy(app.model) : null);
  const named = $derived(app.model && own.includes(app.model) && !languages ? namedIn(app.model) : []);
  /** The call that is looked at. After a call it is the one that just ended. */
  let chosen = $state<string | null>(null);
  $effect(() => { if (app.lastCall) chosen = app.lastCall; });
  const open = $derived(app.calls.find((c) => c.id === chosen)?.id ?? null);
  const ended = $derived(app.call?.state === 'ended' ? app.call : null);
  /** Could be called again, after its model is loaded. */
  const again = $derived(app.canTalk || (ended !== null && own.some((m) => m.id === ended.model.id)));
  const any = Math.random();
  const greeting = $derived.by(() => { const all = strings.greetings(new Date().getHours(), app.settings?.userName); return all[Math.floor(any * all.length)]; });
  const loads = $derived(app.loading !== null && own.some((m) => m.id === app.loading!.id));
  /** Without a model the button opens the list of them, at the top of the page. */
  function begin() {
    if (app.canTalk || (ended && again)) { void app.startCall(); return; }
    document.querySelector<HTMLElement>('[popovertarget=talk-model-menu]')?.click();
  }
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  const when = (at: number) => { const day = age(at); return `${day === 'older' ? date(at) : strings.chats[day]}, ${time.format(at)}`; };
</script>

{#if app.talking}<CallScreen {app} {onback} />
{:else}
  {#if app.calls.length}
    <section class="list" aria-label={text.calls} {@attach edge('calls')}>
      <div class="top"><h2>{text.calls}</h2>{#if open || ended}<button class="primary opener" disabled={!again || app.calling} onclick={() => app.startCall()}><Icon name="phone" />{ended ? text.callAgain : text.start}</button>{/if}</div>
      <div class="scroll rows">
        {#if open}<button class="plain call" onclick={() => { chosen = null; app.lastCall = null; }}><span class="name">{text.fresh}</span></button>{/if}
        {#each app.calls as one (one.id)}
          <button class="plain call" aria-current={open === one.id ? 'true' : undefined} data-content onclick={() => (chosen = one.id)}><span class="name">{one.title || strings.chats.untitled}</span><span class="line muted"><span>{when(one.call!.began)}</span><span>{clock(one.call!.seconds)}</span></span></button>
        {/each}
      </div>
    </section>
  {/if}
  <div class="main">
    {#if ended?.note}<p class="note" role="alert">{text.notes[ended.note]}</p>{/if}
    {#if open}<CallHistory {app} id={open} />
    {:else}
      {#if own.length}<ModelBar {app} of="talk" />{/if}
      <div class="centre">
        {#if own.length}
          <span class="face"><Face who="model" talks={false} /></span>
          <div>
            <h1>{ended ? ended.model.name : greeting}</h1>
            {#if ended}<p class="muted">{text.states.ended}</p>
            {:else if languages}<p class="muted" title={languages.join(', ')}>{text.speaksMany(languages)}</p>
            {:else if named.length}<p class="muted" title={named.join(', ')}>{text.namesMany(named)}</p>
            {:else if reader && app.windowsVoices}<p class="muted" title={app.windowsVoices[0]?.name}>{app.windowsVoices[0] ? text.readByWindows : text.notes.voiceless}</p>{/if}
          </div>
          {#if loads}<div class="loads"><Loading {app} line /></div>
          {:else}<button class="primary go" disabled={app.calling} onclick={begin}><Icon name="phone" solid />{ended ? text.callAgain : text.start}</button>{/if}
        {:else if app.status}<div><h1>{text.none}</h1><p class="muted">{text.what}</p></div><button class="primary" onclick={() => app.findModels('omni')}>{text.find}</button>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .list { flex: none; width: 300px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  .top { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 60px; padding: 0 12px 0 18px; border-bottom: 1px solid var(--line); }
  h2 { font-size: 16px; }
  .rows { flex: 1; }
  .call { display: grid; gap: 1px; width: 100%; padding: 9px 14px 10px 18px; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; text-align: left; }
  .call[aria-current], .call[aria-current]:hover { background: var(--selected); }
  .call:focus-visible { outline-offset: -2px; }
  .name { overflow: hidden; text-overflow: ellipsis; font-weight: 600; font-size: 14px; }
  .line { display: flex; justify-content: space-between; font-size: 13px; font-variant-numeric: tabular-nums; }
  .main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .note { flex: none; padding: 12px 24px; background: var(--ground); border-bottom: 1px solid var(--line); text-align: center; }
  .face { flex: none; width: 168px; height: 168px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 6px var(--surface), 0 0 0 8px var(--line); }
  .centre h1 { max-width: 720px; text-wrap: balance; font-size: clamp(24px, 2.6vw, 32px); font-weight: 500; line-height: 1.25; }
  .loads { width: min(420px, 100%); }
  .centre p { margin-top: 4px; }
  .go { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 30px; border-radius: 26px; font-size: 17px; }
  @media (max-width: 860px) { .list { width: 210px; } .top { flex-wrap: wrap; padding: 10px 12px; } }
</style>
