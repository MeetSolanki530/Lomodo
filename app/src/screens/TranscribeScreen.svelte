<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import SoundPlayer from '../components/SoundPlayer.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import ModelStart from '../components/ModelStart.svelte';
  import { record } from '../lib/audio.ts';
  import { writesSpeech } from '../lib/endpoints.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.transcribe;
  const result = $derived(app.transcript);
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

  function open(file: File | undefined) {
    if (!file || !canUse || app.transcribing) return;
    note = '';
    app.transcribe(file, file.name);
  }

  async function toggleRecording() {
    note = '';
    clearInterval(timer);
    if (recording) {
      const done = recording;
      recording = null;
      await done.stop().then((sound) => app.transcribe(sound, text.recorded), () => (note = text.unreadable));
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
    await navigator.clipboard.writeText(result!.text);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
  function save() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([result!.text], { type: 'text/plain;charset=utf-8' }));
    link.download = `${result!.name.replace(/\.\w+$/, '')}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
</script>

{#snippet choose(primary: boolean)}
  <button class={{ primary }} disabled={app.transcribing} onclick={() => picker?.click()}>{text.choose}</button>
  <button class="record" disabled={app.transcribing} onclick={toggleRecording}><Icon name="microphone" />{text.record}</button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={['page', { over: over && canUse }]} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over = false; }}
  ondrop={(e) => { e.preventDefault(); over = false; open(e.dataTransfer?.files[0]); }}>
  <input bind:this={picker} type="file" accept="audio/*,video/*" hidden onchange={() => { open(picker!.files?.[0]); picker!.value = ''; }} />
  {#if recording}
    <div class="centre">
      <p class="clock" data-content>{clock(elapsed)}</p>
      <button class="record on" onclick={toggleRecording}><Icon name="square" solid />{text.stopRecording}</button>
    </div>
  {:else if fits && result}
    <header>
      <h1 data-content>{result.name}</h1>
      {@render choose(false)}
    </header>
    <div class="bar">
      <SoundPlayer src={result.sound} />
      <span class="gap"></span>
      {#if app.transcribing}
        <span class="amount">{text.progress(clock(result.done), clock(result.seconds))}</span><button class="plain" onclick={() => app.stopTranscribing()}>{text.stop}</button>
        <progress max={result.seconds} value={result.done} aria-label={text.writing}></progress>
      {:else if result.text}<button class="plain" onclick={copy}>{copied ? text.copied : text.copy}</button><button class="plain" onclick={save}>{text.save}</button>{/if}
    </div>
    <div class="scroll"><div class="column">
      {#if result.text}<p class="text" role="log" data-content>{result.text}</p>{/if}
      {#if !app.transcribing && result.stopped}<p class="muted">{text.stopped}</p>
      {:else if !app.transcribing && !result.text}<p class="muted">{text.nothing}</p>{/if}
    </div></div>
  {:else}
    <div class="centre">
      <ModelStart {app} {text} models={own} kind="speech" />
      {#if canUse}<div class="buttons">{@render choose(true)}</div>{/if}
    </div>
  {/if}
  {#if note}<p class="error note" role="alert">{note}</p>{/if}
</div>

<style>
  .page { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; }
  /* Shows where a file can be dropped. */
  .over::after { content: ''; position: absolute; inset: 8px; border: 2px dashed var(--action); border-radius: 8px; pointer-events: none; }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .record { display: inline-flex; align-items: center; gap: 8px; padding-left: 10px; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .clock { font-size: 44px; font-weight: 600; line-height: 1.1; font-variant-numeric: tabular-nums; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar { position: relative; flex: none; display: flex; align-items: center; gap: 4px; min-height: 48px; padding: 6px 8px 6px 12px; border-bottom: 1px solid var(--line); }
  .bar > :global(.player) { flex: 0 1 420px; width: auto; }
  .gap { flex: 1; }
  .amount { padding: 0 8px; font-variant-numeric: tabular-nums; }
  progress { position: absolute; inset: auto 0 -1px; width: 100%; height: 3px; background: none; }
  .scroll { flex: 1; }
  .column { max-width: 768px; margin: 0 auto; padding: 28px 24px; }
  .text { font-size: 16px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
  .text + p { margin-top: 14px; }
  .note { flex: none; padding: 10px 20px; border-top: 1px solid var(--line); text-align: center; }
</style>
