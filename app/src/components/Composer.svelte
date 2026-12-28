<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { record, speechWav } from '../lib/audio.ts';
  import { readable } from '../lib/picture.ts';
  import { strings } from '../lib/strings.ts';
  import AddMenu from './AddMenu.svelte';
  import Icon from './Icon.svelte';
  import ModelMenu from './ModelMenu.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chat;
  let draft = $state('');
  let images = $state<string[]>([]);
  let sounds = $state<string[]>([]);
  let note = $state('');
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let elapsed = $state(0);
  let timer = 0;
  let box: HTMLTextAreaElement;
  /** A long message gets the whole width, above the buttons, until it is sent or deleted. */
  let tall = $state(false);
  const cannot = $derived(app.model !== null && !app.model.chats);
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
      } else if (!file.type.startsWith('image/')) note = text.unknown;
      else if (!sees) note = text.noVision;
      else await readable(file).then(read).then((url) => images.push(url), () => (note = text.badImage));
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

  // One line is 24 px high. A second one means that the text no longer fits beside the buttons.
  $effect(() => {
    if (!draft) tall = false;
    else if (!tall && box.scrollHeight > 40) tall = true;
  });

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
  <div class={['row', { tall }]}>
    <AddMenu {sees} {hears} onfiles={add} />
    <!-- svelte-ignore a11y_autofocus -->
    <textarea bind:this={box} bind:value={draft} rows="1" aria-label={text.input} disabled={cannot} placeholder={cannot ? text.needsChat : text.hint} autofocus onkeydown={key} onpaste={paste}></textarea>
    <div class="tools">
    <ModelMenu {app} chatting />
    {#if hears}
      <button type="button" class={['plain', 'record', { on: recording }]} aria-label={recording ? text.stopRecording : text.record} title={recording ? text.stopRecording : text.record} onclick={toggleRecording}>
        <Icon name={recording ? 'square' : 'microphone'} />{#if recording}<span data-content>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>{/if}
      </button>
    {/if}
    {#if app.replying}<button type="button" class="primary icon go" aria-label={text.stop} title={text.stop} onclick={() => app.stop()}><Icon name="square" solid /></button>
    {:else}<button class="primary icon go" aria-label={text.send} title={text.send} disabled={!canSend}><Icon name="up" /></button>{/if}
    </div>
  </div>
</form>
<p class="error" role="status">{note}</p>

<style>
  form { container-type: inline-size; border: 1px solid var(--line-strong); border-radius: 26px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  textarea {
    flex: 1; width: 0; min-width: 90px; padding: 0 6px; border: 0; background: none; resize: none; outline: none;
    field-sizing: content; max-height: 220px; font-size: 16px; line-height: 24px;
  }
  .row, .tools { display: flex; align-items: center; gap: 2px; }
  .row { padding: 7px 8px; }
  .tools { max-width: calc(100% - 130px); }
  .tools > * { flex-shrink: 0; }
  .tools > :global(.opener:first-child) { flex-shrink: 1; min-width: 0; }
  button { height: 32px; }
  .go { width: 36px; height: 36px; margin-left: 2px; border-radius: 50%; }
  .tall { flex-wrap: wrap; }
  .tall textarea { order: -1; flex: none; width: 100%; padding: 6px 12px 4px; }
  .tall .tools { max-width: none; flex: 1 1 0; min-width: 0; justify-content: flex-end; }
  @container (max-width: 520px) {
    .row { flex-wrap: wrap; }
    textarea { order: -1; flex: none; width: 100%; padding: 6px 12px 4px; }
    .tools { max-width: none; flex: 1 1 0; min-width: 0; justify-content: flex-end; }
  }
  .error { font-size: 13px; }
  .error:not(:empty) { padding: 6px 16px 0; }
  .record { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 34px; padding: 0 8px; font-variant-numeric: tabular-nums; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .files { display: flex; flex-wrap: wrap; gap: 8px; padding: 14px 16px 2px; }
  .picture { position: relative; }
  .picture img { height: 64px; border-radius: 4px; display: block; }
  .picture button { position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; min-height: 0; background: var(--surface); }
  .sound { display: flex; align-items: center; gap: 8px; min-height: 40px; }
</style>
