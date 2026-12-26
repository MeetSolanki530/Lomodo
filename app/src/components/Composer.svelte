<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { record, speechWav } from '../lib/audio.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chat;
  const imageTypes = ['image/png', 'image/jpeg'];
  let draft = $state('');
  let images = $state<string[]>([]);
  let sounds = $state<string[]>([]);
  let note = $state('');
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let elapsed = $state(0);
  let timer = 0;
  let picker: HTMLInputElement;
  const cannot = $derived(app.model !== null && (app.model.embeds || app.model.transcribes));
  const sees = $derived(!cannot && (app.model?.vision ?? false));
  const hears = $derived(!cannot && (app.model?.audioIn ?? false));
  const canSend = $derived(app.canChat && !recording && (draft.trim() !== '' || images.length > 0 || sounds.length > 0));

  const read = (file: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  async function add(files: Iterable<File>) {
    note = '';
    for (const file of files) {
      if (file.type.startsWith('audio/')) {
        if (!hears) note = text.noHearing;
        else await speechWav(file).then(read).then((url) => sounds.push(url), () => (note = text.badSound));
      } else if (!sees) note = text.noVision;
      else if (!imageTypes.includes(file.type)) note = text.imageType;
      else images.push(await read(file));
    }
  }

  async function toggleRecording() {
    note = '';
    clearInterval(timer);
    if (recording) {
      const done = recording;
      recording = null;
      await done.stop().then(read).then((url) => sounds.push(url), () => (note = text.badSound));
      return;
    }
    app.silence();
    try {
      recording = await record();
      elapsed = 0;
      timer = window.setInterval(() => elapsed++, 1000);
    } catch {
      note = text.noMicrophone;
    }
  }
  onDestroy(() => { clearInterval(timer); recording?.stop().catch(() => {}); });

  function send() {
    if (!canSend || app.replying) return;
    app.send(draft, { images: $state.snapshot(images), audio: $state.snapshot(sounds) });
    draft = '';
    images = [];
    sounds = [];
  }

  function key(event: KeyboardEvent) {
    // isComposing: Enter picks a word in Japanese and Chinese keyboards.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  }

  function paste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    add(files);
  }
</script>

<form
  onsubmit={(e) => { e.preventDefault(); send(); }}
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => { e.preventDefault(); add(e.dataTransfer?.files ?? []); }}
>
  {#if images.length || sounds.length}
    <div class="files">
      {#each images as image, i}
        <span class="picture">
          <img src={image} alt={text.attached} />
          <button type="button" class="icon" aria-label={text.removeImage} title={text.removeImage} onclick={() => images.splice(i, 1)}><Icon name="close" /></button>
        </span>
      {/each}
      {#each sounds as sound, i}
        <span class="sound">
          <SoundPlayer src={sound} />
          <button type="button" class="plain icon" aria-label={text.removeSound} title={text.removeSound} onclick={() => sounds.splice(i, 1)}><Icon name="close" /></button>
        </span>
      {/each}
    </div>
  {/if}
  <!-- svelte-ignore a11y_autofocus -->
  <textarea bind:value={draft} rows="2" aria-label={text.input} disabled={cannot} placeholder={cannot ? text.needsChat : text.hint(!app.model || sees, hears)} autofocus onkeydown={key} onpaste={paste}></textarea>
  <div class="row">
    <button type="button" class="plain icon" aria-label={text.attach} title={text.attach} disabled={!sees && !hears} onclick={() => picker.click()}><Icon name="attach" /></button>
    <input bind:this={picker} type="file" accept={[...(sees ? imageTypes : []), ...(hears ? ['audio/*'] : [])].join(',')} multiple hidden onchange={() => { add(picker.files ?? []); picker.value = ''; }} />
    {#if hears}
      <button type="button" class={['plain', 'record', { on: recording }]} aria-label={recording ? text.stopRecording : text.record} title={recording ? text.stopRecording : text.record} onclick={toggleRecording}>
        <Icon name={recording ? 'square' : 'microphone'} />{#if recording}<span data-content>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>{/if}
      </button>
    {/if}
    {#if app.model?.thinking}
      <label><input type="checkbox" bind:checked={app.thinking} />{text.think}</label>
    {/if}
    <span class="error" role="status">{note}</span>
    {#if app.replying}<button type="button" onclick={() => app.stop()}>{text.stop}</button>
    {:else}<button class="primary" disabled={!canSend}>{text.send}</button>{/if}
  </div>
</form>

<style>
  form { border: 1px solid var(--line-strong); border-radius: 7px; background: var(--surface); }
  form:focus-within { border-color: var(--action); box-shadow: inset 0 0 0 1px var(--action); }
  textarea {
    display: block; width: 100%; padding: 10px 12px 4px; border: 0; background: none; resize: none; outline: none;
    field-sizing: content; min-height: 52px; max-height: 220px; font-size: 16px;
  }
  .row { display: flex; align-items: center; gap: 8px; padding: 4px 6px 6px; }
  .row .error { flex: 1; font-size: 13px; }
  .record { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 32px; padding: 0 8px; font-variant-numeric: tabular-nums; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .files { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 12px 0; }
  .picture { position: relative; }
  .picture img { height: 64px; border-radius: 3px; display: block; }
  .picture button { position: absolute; top: 2px; right: 2px; width: 22px; min-height: 22px; background: var(--surface); }
  .sound { display: flex; align-items: center; gap: 8px; min-height: 40px; }
</style>
