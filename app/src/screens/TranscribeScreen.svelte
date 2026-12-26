<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../components/Icon.svelte';
  import SoundPlayer from '../components/SoundPlayer.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import ModelChoice from '../components/ModelChoice.svelte';
  import { record } from '../lib/audio.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.transcribe;
  const result = $derived(app.transcript);
  // Models made for this come first.
  const own = $derived(app.models.filter((m) => m.audioIn).sort((a, b) => Number(b.transcribes) - Number(a.transcribes)));
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let elapsed = $state(0);
  let timer = 0;
  let picker = $state<HTMLInputElement>();
  let note = $state('');
  let copied = $state(false);

  function open(file: File | undefined) {
    if (!file || !app.ready || app.transcribing) return;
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

{#if app.model?.audioIn}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <section class="scroll" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); open(e.dataTransfer?.files[0]); }}>
    <div class="column">
      <div class="bar">
        <button class={{ primary: !recording }} disabled={!app.ready || app.transcribing || recording !== null} onclick={() => picker?.click()}>{text.choose}</button>
        <input bind:this={picker} type="file" accept="audio/*,video/*" hidden onchange={() => { open(picker!.files?.[0]); picker!.value = ''; }} />
        <button class={['record', { on: recording }]} aria-label={recording ? text.stopRecording : text.record} disabled={!app.ready || app.transcribing} onclick={toggleRecording}>
          <Icon name={recording ? 'square' : 'microphone'} />{recording ? text.stopRecording : text.record}{#if recording}<span data-content>{clock(elapsed)}</span>{/if}
        </button>
        <span class="error" role="status">{note}</span>
      </div>
      {#if result}
        <h1 data-content>{result.name}</h1>
        <SoundPlayer src={result.sound} />
        {#if app.transcribing}
          <div class="progress">
            <progress max={result.seconds} value={result.done} aria-label={text.writing}></progress>
            <span class="amount">{text.progress(clock(result.done), clock(result.seconds))}</span>
            <button onclick={() => app.stopTranscribing()}>{text.stop}</button>
          </div>
        {:else if result.stopped}<p class="muted">{text.stopped}</p>{/if}
        {#if result.text}
          <p class="text" role="log" data-content>{result.text}</p>
          {#if !app.transcribing}
            <div class="bar"><button onclick={copy}>{copied ? text.copied : text.copy}</button><button onclick={save}>{text.save}</button></div>
          {/if}
        {:else if !app.transcribing && !result.stopped}<p class="muted">{text.nothing}</p>{/if}
      {:else}
        <h1>{app.ready ? text.ready(app.model.name) : text.loading(app.model.name)}</h1>
        <p class="muted">{text.how}</p>
      {/if}
    </div>
  </section>
{:else if app.status}
  <div class="start">
    <h1>{own.length ? text.idle : text.none}</h1>
    <p class="muted">{text.what}</p>
    <div class="bar">
      {#if own.length}<ModelChoice models={own} label={text.load} hint={text.pick} disabled={app.status.state === 'loading'} onpick={(id) => app.load(id)} />
      {:else}<button class="primary" onclick={() => app.findModels('speech')}>{text.find}</button>{/if}
    </div>
  </div>
{/if}

<style>
  section { flex: 1; min-width: 0; }
  .column, .start { width: 100%; max-width: 740px; margin: 0 auto; padding: 24px; display: grid; gap: 14px; align-content: start; }
  .start { margin: auto; }
  .bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  h1 { margin-top: 10px; overflow-wrap: anywhere; }
  .start h1 { margin: 0; }
  .record { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .progress { display: flex; align-items: center; gap: 14px; }
  .progress progress { flex: 1; min-width: 60px; }
  .amount { font-variant-numeric: tabular-nums; }
  .text { max-width: 68ch; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
</style>
