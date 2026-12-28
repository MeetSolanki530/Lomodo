<script lang="ts">
  import Choice from '../components/Choice.svelte';
  import Icon from '../components/Icon.svelte';
  import ModelStart from '../components/ModelStart.svelte';
  import VoiceBars from '../components/VoiceBars.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { spokenBy } from '../lib/call/languages.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.talk;
  const call = $derived(app.call);
  const own = $derived(app.models.filter((m) => m.chats && m.audioIn).sort((a, b) => Number(b.audioOut) - Number(a.audioOut)));
  // A model with a voice of its own is known by its languages, any other is read by Windows.
  const reader = $derived(app.canTalk && !app.model!.audioOut);
  $effect(() => { if (reader) void app.findVoices(); });
  const languages = $derived(app.model && own.includes(app.model) ? spokenBy(app.model) : null);
  const answering = $derived(call?.state === 'thinking' || call?.state === 'speaking');
  const muted = $derived(Boolean(call?.muted) && !answering && call?.state !== 'connecting');
  let log = $state<HTMLElement>();
  // Follows the talk, unless the reader has scrolled up.
  let follow = true;
  $effect(() => {
    void [call?.turns.length, call?.turns.at(-1)?.heard];
    if (follow) log?.scrollTo({ top: log.scrollHeight });
  });

  /** Up to the end of the word that is spoken now. */
  function spokenPart(words: string, letters: number) {
    if (!letters) return '';
    const end = words.slice(Math.floor(letters)).search(/\s/);
    return end < 0 ? words : words.slice(0, Math.floor(letters) + end);
  }
  /** At most so many bars, however long the question was. */
  function bars(loud: number[], most = 48) {
    if (loud.length <= most) return loud;
    return Array.from({ length: most }, (_, i) => Math.max(...loud.slice(Math.floor((i * loud.length) / most), Math.floor(((i + 1) * loud.length) / most))));
  }
</script>

{#snippet sensitivity()}
  {const hearing = $derived(app.settings?.hearing ?? 'normal')}
  <div class="hearing">
    <div class="line"><span class="muted">{text.hearing}</span>
      <Choice label={text.hearing} options={['low', 'normal', 'high']} names={text.hearings} value={hearing} onpick={(level) => app.setHearing(level)} />
    </div>
    <p class="muted">{text.hearingHelp[hearing]}</p>
  </div>
{/snippet}

{#if !call}
  <div class="centre">
    <div>
      <ModelStart {app} {text} models={own} kind="omni" />
      {#if languages}<p class="muted more">{text.speaks(languages)}</p>{/if}
      {#if reader && app.windowsVoices}<p class="muted more">{app.windowsVoices[0] ? text.readBy(app.windowsVoices[0].name) : text.notes.voiceless}</p>{/if}
    </div>
    {#if app.canTalk}<button class="round call" onclick={() => app.startCall()}><span><Icon name="phone" solid /></span>{text.start}</button>{@render sensitivity()}{/if}
  </div>
{:else}
  <section>
    <header>
      <VoiceBars {call} />
      <div role="status"><h1>{app.talking && muted ? text.mutedState : text.states[call.state]}</h1></div>
      <p class="muted time" data-content>{text.with(call.model.name, clock(call.seconds))}</p>
      <p class="note" role="alert">{call.note ? text.notes[call.note] : ''}{#if call.note === 'language' && spokenBy(call.model)}{' '}{text.speaks(spokenBy(call.model)!)}{/if}</p>
    </header>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <ol class="scroll" role="log" tabindex="0" aria-label={text.transcript} data-content bind:this={log}
      onscroll={() => (follow = log!.scrollHeight - log!.scrollTop - log!.clientHeight < 40)}>
      {#each call.turns as turn (turn.id)}
        <li class={turn.who}>
          {#if turn.who === 'you'}
            <span class="hidden-label">{text.you(turn.seconds.toFixed(1))}</span>
            <span class="wave" aria-hidden="true">{#each bars(turn.loud ?? []) as level}<i style:height="{Math.max(3, level * 28)}px"></i>{/each}</span>
            <span class="muted length" aria-hidden="true">{text.length(turn.seconds.toFixed(1))}</span>
          {:else}
            {const said = $derived( spokenPart(turn.text, turn.heard ?? 0))}
            <p>{said.trimStart()}<span class="coming">{said ? turn.text.slice(said.length) : turn.text.trimStart()}</span></p>
            <p class="facts muted">{#if turn.wait}<span>{text.wait(turn.wait)}</span>{/if}{#if turn.end}<span>{text.end[turn.end]}</span>{/if}</p>
          {/if}
        </li>
      {/each}
    </ol>
    <footer>
      {#if !app.talking && !app.canTalk && own.length}<ModelStart {app} {text} models={own} kind="omni" />{/if}
      <div class="buttons">
        {#if app.talking}
          <button class={['round', { on: call.muted }]} aria-pressed={call.muted} onclick={() => call.mute()}><span><Icon name={call.muted ? 'muted' : 'microphone'} /></span>{call.muted ? text.unmute : text.mute}</button>
          <button class="round" disabled={!answering} onclick={() => call.interrupt()}><span><Icon name="square" /></span>{text.interrupt}</button>
          <button class="round end" onclick={() => call.hangUp()}><span><Icon name="hangup" /></span>{text.hangUp}</button>
        {:else}
          <button class="round call" disabled={!app.canTalk} onclick={() => app.startCall()}><span><Icon name="phone" /></span>{text.start}</button>
          <button class="round" disabled={!call.messages().length} onclick={() => app.saveCall()}><span><Icon name="chat" /></span>{text.save}</button>
        {/if}
      </div>
      {#if app.talking || app.canTalk}{@render sensitivity()}{/if}
      {#if app.talking}<label title={text.voiceHelp}><input type="checkbox" bind:checked={call.voiceStops} />{text.voiceStops}</label>{/if}
    </footer>
  </section>
{/if}

<style>
  .hearing { display: grid; justify-items: center; gap: 6px; text-align: center; font-size: 13px; }
  .line { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 12px; }
  section { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; align-items: center; padding: 20px 24px 16px; overflow-y: auto; }
  .more { margin-top: 6px; }
  header { flex: none; width: 100%; display: grid; justify-items: center; gap: 4px; text-align: center; }
  .time { font-variant-numeric: tabular-nums; }
  .note { max-width: 60ch; min-height: 1.45em; }
  ol { flex: 1 1 120px; min-height: 100px; width: 100%; max-width: 692px; margin: 0; padding: 12px 4px; list-style: none; display: flex; flex-direction: column; gap: 14px; }
  /* Short talks stand right above the buttons, where the eyes are. */
  li:first-child { margin-top: auto; }
  li { max-width: 60ch; overflow-wrap: anywhere; animation: arrive 180ms ease-out; }
  @keyframes arrive { from { opacity: 0; transform: translateY(6px); } }
  .you { align-self: flex-end; display: flex; align-items: center; gap: 10px; }
  .wave { display: flex; align-items: center; gap: 2px; height: 28px; }
  .wave i { width: 3px; border-radius: 2px; background: var(--action); }
  .length, .facts { font-size: 13px; font-variant-numeric: tabular-nums; }
  .model p { white-space: pre-wrap; }
  .coming { color: var(--muted); }
  .facts { display: flex; gap: 14px; min-height: 1.45em; }
  footer { flex: none; display: grid; justify-items: center; gap: 10px; padding-top: 12px; }
  .buttons { display: flex; justify-content: center; gap: 20px; }
  .round.on span { background: var(--text); color: var(--surface); }
  .round.end span, .round.end:hover:not(:disabled) span { background: var(--danger); color: var(--surface); }
  @media (max-height: 560px) {
    header :global(canvas) { height: 56px; }
    .round span { width: 44px; height: 44px; }
  }
</style>
