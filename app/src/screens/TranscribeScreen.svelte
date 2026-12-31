<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import Sign from '../components/Sign.svelte';
  import SoundPlayer from '../components/SoundPlayer.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import Halves from '../components/Halves.svelte';
  import ToolCode from '../components/ToolCode.svelte';
  import Suggest from '../components/Suggest.svelte';
  import ToolModel from '../components/ToolModel.svelte';
  import { record } from '../lib/audio.ts';
  import { writesSpeech } from '../lib/endpoints.ts';
  import { clock } from '../lib/format.ts';
  import { languageName } from '../lib/call/languages.ts';
  import { heardBy } from '../lib/heard.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.transcribe;
  const written = $derived(app.transcript);
  // Models made for this come first.
  const own = $derived(app.models.filter(writesSpeech).sort((a, b) => Number(b.transcribes) - Number(a.transcribes)));
  const fits = $derived(app.model !== null && writesSpeech(app.model));
  const canUse = $derived(app.usable && fits);
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let elapsed = $state(0);
  let timer = 0;
  let picker = $state<HTMLInputElement>();
  let note = $state('');
  let copied = $state(false);
  /** A file is held over the page. */
  let over = $state(false);

  /** The recording on the left. It can be written down again, for example by another model. */
  let sound = $state.raw<{ data: Blob; name: string; url: string } | null>(null);
  function take(data: Blob, name: string) {
    if (app.transcribing) return;
    note = '';
    if (sound) URL.revokeObjectURL(sound.url);
    sound = { data, name, url: URL.createObjectURL(data) };
    start();
  }
  function start() { if (sound && canUse && !app.transcribing) void app.transcribe(sound.data, sound.name); }
  const open = (file: File | undefined) => { if (file) take(file, file.name); };

  async function toggleRecording() {
    note = '';
    clearInterval(timer);
    if (recording) {
      const done = recording;
      recording = null;
      await done.stop().then((data) => take(data, text.recorded), () => (note = text.unreadable));
      return;
    }
    try {
      recording = await record();
      elapsed = 0;
      timer = window.setInterval(() => elapsed++, 1000);
    } catch {
      note = text.noMicrophone;
    }
  }
  onDestroy(() => { clearInterval(timer); recording?.stop().catch(() => {}); });

  async function copy() {
    await navigator.clipboard.writeText(written!.text);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
  function save() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([written!.text], { type: 'text/plain;charset=utf-8' }));
    link.download = `${written!.name.replace(/\.\w+$/, '')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['whole', { over }]} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over = false; }}
  ondrop={(e) => { e.preventDefault(); over = false; open(e.dataTransfer?.files[0]); }}>
  <input bind:this={picker} type="file" accept="audio/*,video/*" hidden onchange={() => { open(picker!.files?.[0]); picker!.value = ''; }} />
  <Halves busy={false} onsubmit={start}>
    {#snippet input()}
      <ToolModel {app} models={own} kind="speech" none={text.none} />
      {#if app.model?.whisper}
        <div class="language"><label class="name" for="heard-language">{text.language}</label>
          <select id="heard-language" value={app.heardLanguage} onchange={(e) => app.change({ transcribeLanguage: e.currentTarget.value })}><option value="">{text.anyLanguage}</option>{#each heardBy(app.model, app.models) as code (code)}<option value={code}>{languageName(code)}</option>{/each}</select></div>
      {/if}
      <div class="grow give">
        {#if recording}
          <p class="clock" data-content>{clock(elapsed)}</p>
          <button type="button" class="record on" onclick={toggleRecording}><Icon name="square" solid />{text.stopRecording}</button>
        {:else}
          <Sign of="transcribe" size={40} /><p>{text.drop}</p>
          <div class="buttons"><button type="button" disabled={app.transcribing} onclick={() => picker?.click()}>{text.choose}</button>
            <button type="button" class="record" disabled={app.transcribing} onclick={toggleRecording}><Icon name="microphone" />{text.record}</button></div>
          {#if sound}<div class="have"><span class="file" data-content>{sound.name}</span><SoundPlayer src={sound.url} /></div>{/if}
        {/if}
        {#if note}<p class="error" role="alert">{note}</p>{/if}
      </div>
    {/snippet}
    {#snippet foot()}
      <button class="primary" disabled={!sound || !canUse || app.transcribing}>{text.start}</button>
      {#if app.transcribing && written}<span class="amount">{text.progress(clock(written.done), clock(written.seconds))}</span><button type="button" class="plain" onclick={() => app.stopTranscribing()}>{text.stop}</button>{/if}
    {/snippet}
    {#snippet bar()}
      <span data-content>{written ? written.name : text.result}</span>
      {#if !app.transcribing && written?.text}<span><button type="button" class="plain" onclick={copy}>{copied ? text.copied : text.copy}</button><button type="button" class="plain" onclick={save}>{text.save}</button></span>{/if}
    {/snippet}
    {#snippet code()}<ToolCode {app} id="transcription" body={{ model: app.model && writesSpeech(app.model) ? app.model.short : own[0]?.short ?? 'whisper-1', file: sound?.name ?? 'recording.wav' }} />{/snippet}
    {#snippet result()}
      {#if app.transcript}
        {#if app.transcript.text}<p class="text" role="log" data-content>{app.transcript.text}</p>{/if}
        {#if !app.transcribing && app.transcript.stopped}<p class="muted">{text.stopped}</p>
        {:else if !app.transcribing && !app.transcript.text}<p class="muted">{text.nothing}</p>{/if}
      {:else}<p class="muted hint">{text.how}</p>{#if app.status && !own.length}<div class="some"><Suggest {app} ids={['tiny', 'turbo', 'base']} /></div>{/if}{/if}
    {/snippet}
  </Halves>
</div>

<style>
  .whole { position: relative; flex: 1; min-width: 0; display: flex; }
  /* Shows where a file can be dropped. */
  .over::after { content: ''; position: absolute; inset: 8px; border: 2px dashed var(--action); border-radius: 8px; pointer-events: none; }
  .give { align-items: center; justify-content: safe center; gap: 12px; padding: 20px; overflow-y: auto; text-align: center; }
  .give > :global(svg) { flex: none; width: 28px; height: 28px; color: var(--muted); }
  .language { padding-bottom: 14px; }
  .language select { display: block; width: calc(100% - 40px); margin: 6px 20px 0; }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .record { display: inline-flex; align-items: center; gap: 8px; padding-left: 10px; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .clock { font-size: 44px; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .have { display: grid; justify-items: start; gap: 2px; width: min(360px, 100%); margin-top: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; text-align: left; }
  .have > :global(.player) { width: 100%; }
  .file { max-width: 100%; padding-left: 6px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amount { font-variant-numeric: tabular-nums; }
  .text { font-size: 16px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
  .text + p { margin-top: 14px; }
</style>
