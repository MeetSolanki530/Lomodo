<script lang="ts">
  import CallHistory from '../components/call/CallHistory.svelte';
  import CallScreen from '../components/call/CallScreen.svelte';
  import Face from '../components/call/Face.svelte';
  import Greeting from '../components/Greeting.svelte';
  import Icon from '../components/Icon.svelte';
  import ModelBar from '../components/ModelBar.svelte';
  import Suggest from '../components/Suggest.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { namedIn, spokenBy } from '../lib/call/languages.ts';
  import { warmUp } from '../lib/call/sound.ts';
  import { strings } from '../lib/strings.ts';

  /** A call over the whole window. Before it the model is chosen, and after it stands what was said. */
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
  /** The call that is looked at, from the list in the menu. After a call it is the one that just ended. */
  const open = $derived(app.calls.find((c) => c.id === app.openedCall)?.id ?? null);
  const ended = $derived(app.call?.state === 'ended' ? app.call : null);
  /** Could be called again, after its model is loaded. */
  const callable = $derived(app.canTalk || (ended !== null && own.some((m) => m.id === ended.model.id)));
  const any = Math.random();
  const greeting = $derived.by(() => { const all = strings.greetings(new Date().getHours(), app.settings?.userName); return all[Math.floor(any * all.length)]; });
  const loads = $derived(app.loading !== null && own.some((m) => m.id === app.loading!.id));
  /** Without a model the button opens the list of them, at the top of the page. */
  function begin() {
    if (app.canTalk || (ended && callable)) { void app.startCall(); return; }
    document.querySelector<HTMLElement>('[popovertarget=talk-model-menu]')?.click();
  }
</script>

{#if app.talking}<CallScreen {app} {onback} />
{:else}
  <div class="main">
    {#if ended?.note}<p class="note" role="alert">{text.notes[ended.note]}</p>{/if}
    {#if open}<CallHistory {app} id={open}>{#snippet again()}<button class="primary opener" disabled={!callable || app.calling} onclick={() => app.startCall()}><Icon name="phone" />{ended ? text.callAgain : text.start}</button>{/snippet}</CallHistory>
    {:else}
      {#if own.length}<ModelBar {app} of="talk" />{/if}
      <div class="centre">
        {#if own.length}
          <span class="face"><Face who="model" talks={false} /></span>
          <div>
            {#if ended}<h1>{ended.model.name}</h1>{:else}<Greeting words={greeting!} name={app.settings?.userName ?? ''} />{/if}
            {#if ended}<p class="muted">{text.states.ended}</p>
            {:else if languages}<p class="muted" title={languages.join(', ')}>{text.speaksMany(languages)}</p>
            {:else if named.length}<p class="muted" title={named.join(', ')}>{text.namesMany(named)}</p>
            {:else if reader && app.windowsVoices}<p class="muted" title={app.windowsVoices[0]?.name}>{app.windowsVoices[0] ? text.readByWindows : text.notes.voiceless}</p>{/if}
          </div>
          <button class="primary go" disabled={app.calling || loads} onclick={begin}><Icon name="phone" solid />{ended ? text.callAgain : text.start}</button>
        {:else if app.status}
          <span class="face small"><Face who="model" talks={false} /></span>
          <div><h1>{text.none}</h1><p class="muted">{app.models.some((m) => m.chats) ? text.deaf : text.what}</p></div>
          <div class="some"><Suggest {app} voices ids={['omni', 'gemma', 'voxtral']} /><button class="plain" onclick={() => app.findModels('omni')}>{strings.memory.find}</button></div>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .main { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .note { flex: none; padding: 12px 24px; background: var(--ground); border-bottom: 1px solid var(--line); text-align: center; }
  .face { flex: none; width: 168px; height: 168px; border-radius: 50%; overflow: hidden; box-shadow: 0 0 0 6px var(--surface), 0 0 0 8px var(--line); }
  .face.small { width: 112px; height: 112px; }
  .some { display: grid; justify-items: center; gap: 12px; width: min(920px, 100%); }
  .centre :global(h1) { max-width: 720px; text-wrap: balance; font-size: clamp(24px, 2.6vw, 32px); font-weight: 500; line-height: 1.25; }
  .centre p { margin-top: 4px; }
  .go { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 30px; border-radius: 26px; font-size: 17px; }
</style>
