<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import { accentName, spokenBy } from '../../lib/call/languages.ts';
  import { paces } from '../../lib/call/pace.ts';
  import { tunes } from '../../lib/call/tune.ts';
  import { captionOf } from '../../lib/call/view.ts';
  import { clock } from '../../lib/format.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import CallTalk from './CallTalk.svelte';
  import Microphone from './Microphone.svelte';
  import Tile from './Tile.svelte';

  /** The call over the whole window: both sides, the words, and one bar with everything one can do. */
  let { app, onback }: { app: App; onback: () => void } = $props();
  const text = strings.talk;
  const call = $derived(app.call!);
  const answering = $derived(call.state === 'thinking' || call.state === 'speaking');
  const muted = $derived(call.muted && !answering && call.state !== 'connecting');
  const caption = $derived(captionOf(call));
  const captions = $derived(app.settings?.captions ?? true);
  const lastSaid = $derived(call.turns.findLast((t) => t.who === 'you' && t.seconds > 0));
  const lastAnswer = $derived(call.turns.findLast((t) => t.who === 'model' && t.wait !== undefined));
  /** Those of the model itself, or those of Windows. */
  const voices = $derived(call.model.audioOut ? (app.status?.voices ?? []).map((name) => ({ name, label: name })) : (app.windowsVoices ?? []).map((v) => ({ name: v.name, label: text.voiceOf(v.name, accentName(v.language)) })));
  const voice = $derived((call.model.audioOut ? app.settings?.voice : call.voice) || voices[0]?.name);
  $effect(() => { if (!call.model.audioOut) void app.findVoices(); });
  let talk = $state(false);
  let typing = $state(false);
  let draft = $state('');
  let whole = $state(document.fullscreenElement !== null);

  function send() { if (!draft.trim()) return; void app.sayInCall(draft); draft = ''; }
  const focus = (input: HTMLElement) => input.focus();
  const screen = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  $effect(() => () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); });
  function key(event: KeyboardEvent, down: boolean) {
    if (event.code !== 'Space' || !call.hold || /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName)) return;
    // It would also press the button that was used last.
    event.preventDefault();
    if (!event.repeat) call.press(down);
  }
</script>

<svelte:window onkeydown={(e) => key(e, true)} onkeyup={(e) => key(e, false)} onblur={() => call.press(false)} />
<svelte:document onfullscreenchange={() => (whole = document.fullscreenElement !== null)} />
<section class="call">
  <header>
    <strong data-content>{call.model.name}</strong>
    <div class="facts">
      <span>{text.call} <b>{clock(call.seconds)}</b></span>
      <span class="more">{text.answers} <b>{call.answers}</b></span>
      {#if call.usual}<span class="more">{text.usual} <b>{text.time(call.usual)}</b></span>{/if}
      <span class="memory" title={text.memoryHelp}>{text.memory} <i class={{ nearly: call.memory > 0.8 }}><u style:width="{Math.round(call.memory * 100)}%"></u></i> <b>{Math.round(call.memory * 100)}%</b></span>
    </div>
    <span class="right">
      <button class="plain opener" onclick={onback}><Icon name="back" /><span>{text.toApp}</span></button>
      <button class="plain icon" aria-label={whole ? text.lessScreen : text.fullScreen} title={whole ? text.lessScreen : text.fullScreen} onclick={screen}><Icon name={whole ? 'minimize' : 'maximize'} /></button>
    </span>
  </header>
  <div class="work">
    <div class="left">
      <div class="tiles">
        <Tile {call} who="you" name={text.youName} state={call.state === 'hearing' ? text.states.hearing : muted ? (call.hold ? text.holdState : text.mutedState) : call.state === 'listening' ? text.states.listening : ''} fact={lastSaid && call.state !== 'hearing' ? text.lastSpoke(lastSaid.seconds.toFixed(1)) : lastSaid ? text.length(lastSaid.seconds.toFixed(1)) : ''} />
        <Tile {call} who="model" name={call.model.name} state={answering || call.state === 'connecting' ? text.states[call.state] : ''} fact={lastAnswer ? text.wait(lastAnswer.wait!) : ''} />
      </div>
      <div class="hidden-label" role="status"><h1>{muted ? (call.hold ? text.holdState : text.mutedState) : text.states[call.state]}</h1></div>
      <p class="note" role="alert">{call.note ? text.notes[call.note] : ''}{#if call.note === 'language' && spokenBy(call.model)}{' '}{text.speaks(spokenBy(call.model)!)}{/if}</p>
      {#if captions}<p class={['captions', { thought: caption.thought }]} aria-hidden="true" data-content>{caption.said}<span>{caption.coming}</span></p>{/if}
    </div>
    {#if talk}<aside aria-label={text.transcript}><div class="head"><h2>{text.transcript}</h2><button class="plain icon" aria-label={text.closeTalk} title={text.closeTalk} onclick={() => (talk = false)}><Icon name="close" /></button></div><CallTalk {call} /></aside>
    {:else}<div class="hidden-label"><CallTalk {call} /></div>{/if}
  </div>
  <footer>
    {#if typing}
      <form onsubmit={(e) => { e.preventDefault(); send(); }}><input aria-label={text.type} placeholder={app.reading ? text.reading : text.typeHint} disabled={app.reading} bind:value={draft} {@attach focus} /><button class="primary icon" aria-label={strings.chat.send} title={strings.chat.send} disabled={!draft.trim()}><Icon name="up" /></button></form>
    {/if}
    <div class="bar">
      <span class="pair">
        <button class={['circle', { on: call.muted }]} aria-label={call.muted ? text.unmute : text.mute} title={call.muted ? text.unmute : text.mute} aria-pressed={call.muted} onclick={() => call.mute()}><Icon name={call.muted ? 'muted' : 'microphone'} /></button>
        <button class="circle part" aria-label={text.microphone} title={text.microphone} popovertarget="microphone-menu"><Icon name="down" /></button>
        <Microphone {app} />
      </span>
      <button class="circle" aria-label={text.interrupt} title={text.interrupt} disabled={!answering} onclick={() => call.interrupt()}><Icon name="square" /></button>
      <button class={['circle', { on: typing }]} aria-label={text.keyboard} title={text.keyboard} aria-pressed={typing} onclick={() => (typing = !typing)}><Icon name="keyboard" /></button>
      <button class={['circle', { on: captions }]} aria-label={text.captions} title={text.captions} aria-pressed={captions} onclick={() => app.change({ captions: !captions })}><Icon name="captions" /></button>
      <button class={['circle', { on: talk }]} aria-label={text.showTalk} title={text.showTalk} aria-pressed={talk} onclick={() => (talk = !talk)}><Icon name="chat" /></button>
      <button class="circle" aria-label={text.settings} title={text.settings} popovertarget="call-settings"><Icon name="settings" /></button>
      <div id="call-settings" class="menu" popover aria-label={text.settings}>
        {#if call.canThink}<label class="line"><span>{text.thinks}<small>{text.thinksHelp}</small></span><input type="checkbox" role="switch" checked={call.effort !== 'off'} onchange={(e) => app.setCallThinks(e.currentTarget.checked)} /></label>{/if}
        <label class="line"><span>{text.voiceStops}<small>{text.voiceHelp}</small></span><input type="checkbox" role="switch" bind:checked={call.voiceStops} /></label>
        <label class="line"><span>{text.hold}<small>{text.holdHelp}</small></span><input type="checkbox" role="switch" checked={call.hold} onchange={(e) => call.setHold(e.currentTarget.checked)} /></label>
        <label class="line"><span>{text.music}<small>{text.musicHelp}</small></span><input type="checkbox" role="switch" checked={call.music} onchange={(e) => app.setCallMusic(e.currentTarget.checked)} /></label>
        <label class="field">{text.pace}<select value={call.pace} onchange={(e) => app.setCallPace(Number(e.currentTarget.value))}>{#each paces as speed (speed)}<option value={speed}>{text.paceOf(speed)}</option>{/each}</select></label>
        {#if voices.length > 1}<label class="field">{text.voice}<select value={voice} onchange={(e) => app.setCallVoice(e.currentTarget.value)}>{#each voices as one (one.name)}<option value={one.name}>{one.label}</option>{/each}</select>{#if call.model.audioOut}<small>{text.voiceNext}</small>{/if}</label>{/if}
        <label class="field">{text.tune}<select value={call.tune === 'voice' && !call.model.audioOut ? 'bells' : call.tune} onchange={(e) => app.setThinkingSound(e.currentTarget.value as typeof call.tune)}>{#each tunes.filter((t) => t !== 'voice' || call.model.audioOut) as one (one)}<option value={one}>{text.tunes[one]}</option>{/each}</select></label>
      </div>
      <button class="circle end" aria-label={text.hangUp} title={text.hangUp} onclick={() => call.hangUp()}><Icon name="hangup" /></button>
    </div>
  </footer>
</section>

<style>
  .call { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--ground); }
  header { flex: none; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; min-height: 60px; padding: 0 16px 0 24px; }
  header > strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; }
  .facts { display: flex; align-items: center; gap: 22px; font-size: 14px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .facts b { font-weight: 600; color: var(--text); }
  .memory { display: inline-flex; align-items: center; gap: 8px; }
  .memory i { width: 90px; height: 4px; background: var(--line); }
  .memory u { display: block; height: 100%; background: var(--gpu); transition: width 300ms; }
  .memory .nearly u { background: var(--spill); }
  .right { justify-self: end; display: flex; align-items: center; gap: 4px; }
  .work { flex: 1; min-height: 0; display: flex; gap: 16px; padding: 6px 24px 0; }
  .left { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .tiles { flex: 1; min-height: 0; display: flex; gap: 16px; }
  .note { min-height: 0; max-width: 70ch; margin: 12px auto 0; text-align: center; }
  .note:empty { display: none; }
  .captions { flex: none; display: flex; flex-wrap: wrap; align-content: start; justify-content: center; }
  .captions { display: block; max-width: 960px; height: 84px; margin: 16px auto 0; overflow: hidden; text-align: center; font-size: 22px; line-height: 32px; text-wrap: balance; }
  .captions span { color: var(--muted); }
  .captions.thought { font-size: 15px; line-height: 22px; }
  aside { flex: none; width: 360px; min-height: 0; display: flex; flex-direction: column; background: var(--surface); border: 2px solid var(--line); border-radius: 12px; overflow: hidden; }
  .head { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 52px; padding: 0 10px 0 20px; border-bottom: 1px solid var(--line); }
  h2 { font-size: 16px; }
  footer { flex: none; display: grid; justify-items: center; gap: 14px; padding: 14px 16px 26px; }
  form { display: flex; align-items: center; gap: 8px; width: min(620px, 100%); padding: 6px 7px 6px 18px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 24px; }
  form:focus-within { border-color: var(--action); }
  form input { flex: 1; min-width: 0; padding: 0 !important; border: 0 !important; background: none !important; outline: none; }
  form button { border-radius: 50%; }
  .bar { display: flex; align-items: center; justify-content: center; gap: 14px; }
  /* One button with two parts: the microphone, and the choice of it. */
  .pair { display: flex; align-items: center; background: var(--hover); border-radius: 26px; }
  .circle.part { width: 32px; height: 40px; margin: 0 6px 0 2px; border-radius: 20px; background: none; }
  /* It opens upwards. */
  .part :global(svg) { transform: rotate(180deg); }
  .menu[popover] { position-area: top; position-try-fallbacks: top span-right, top span-left; width: 380px; max-width: calc(100vw - 16px); padding: 18px 20px; font-size: 14px; }
  .menu:popover-open { display: grid; gap: 16px; }
  .field { display: grid; gap: 6px; }
  small { font-size: 13px; color: var(--muted); }
  small { display: block; }
  .line { justify-content: space-between; gap: 16px !important; }
  @media (max-width: 1080px) { .facts .more { display: none; } aside { width: 300px; } }
  @media (max-width: 860px) {
    header { grid-template-columns: 1fr auto; padding-left: 16px; } header .memory { display: none; } .right .opener span { display: none; }
    .work { flex-direction: column; padding: 0 12px; } aside { width: 100%; height: 45%; }
    .captions { font-size: 17px; line-height: 24px; height: 72px; }
    .bar { gap: 8px; }
  }
  @media (max-height: 560px) { .captions { height: 48px; font-size: 17px; line-height: 24px; } footer { padding-bottom: 12px; } }
</style>
