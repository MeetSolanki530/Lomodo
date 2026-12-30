<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { record, speechWav } from '../lib/audio.ts';
  import { readable } from '../lib/picture.ts';
  import { strings } from '../lib/strings.ts';
  import { accept, LIMITS, isTextFile, readText, roomFor, type TextFile } from '../lib/reading.ts';
  import AddMenu from './AddMenu.svelte';
  import Icon from './Icon.svelte';
  import SkillChips from './SkillChips.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  let { app, hint = strings.chat.hint }: { app: App; hint?: string | undefined } = $props();
  const text = strings.chat;
  let draft = $state('');
  let images = $state<string[]>([]);
  let sounds = $state<string[]>([]);
  let files = $state.raw<TextFile[]>([]);
  /** The file that is being read. A question must not leave without it. */
  let coming = $state('');
  let note = $state('');
  /** Tokens that files may still take: half of the context, without the files of the project. */
  const room = $derived(roomFor(app.context) - (app.project?.files.filter((f) => f.used).reduce((n, f) => n + f.tokens, 0) ?? 0) - files.reduce((n, f) => n + f.tokens, 0));
  let recording = $state<Awaited<ReturnType<typeof record>> | null>(null);
  let elapsed = $state(0);
  let timer = 0;
  let box: HTMLTextAreaElement;
  /** A long message gets the whole width, above the buttons, until it is sent or deleted. */
  let tall = $state(false);
  const cannot = $derived(app.model !== null && !app.model.chats);
  const sees = $derived(!cannot && (app.model?.vision ?? false));
  const hears = $derived(!cannot && (app.model?.audioIn ?? false));
  /** A model for the chat is on its way. What is sent now waits for it. */
  const soon = $derived(!app.canChat && (app.models.find((m) => m.id === app.loading?.id)?.chats ?? false));
  let waits = $state(false);
  /** Models for the chat are here, but none is loaded. Sending then opens the list at the top of the page. */
  const choosing = $derived(!app.canChat && !soon && app.models.some((m) => m.chats));
  const canSend = $derived((app.canChat || soon || choosing) && !recording && !coming && (draft.trim() !== '' || images.length > 0 || sounds.length > 0 || files.length > 0));

  /** A / at the start opens the skills, and what follows it searches in them. */
  let closed = $state(false);
  let at = $state(0);
  const typed = $derived(/^\/([\w-]*)$/.exec(draft)?.[1]?.toLowerCase());
  const found = $derived(typed === undefined ? [] : app.skills.filter((s) => s.on && !app.chosen.includes(s.name) && `${s.name} ${s.description}`.toLowerCase().includes(typed)).sort((a, b) => Number(b.name.startsWith(typed)) - Number(a.name.startsWith(typed))));
  const menu = $derived(typed !== undefined && !closed && !cannot);
  /** In an empty chat the box stands in the middle, with more room below. */
  let below = $state(false);
  $effect(() => { if (menu) below = box.getBoundingClientRect().top < innerHeight * 0.55; });
  $effect(() => { void typed; at = 0; });
  $effect(() => { if (typed === undefined) closed = false; });
  function take(name: string | undefined) {
    if (name) { void app.pick(name); draft = ''; box.focus(); } else { app.skill = ''; app.screen = 'skills'; }
  }

  const read = (file: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  async function addText(file: File) {
    if (files.length >= LIMITS.files) { note = strings.files.many(LIMITS.files); return; }
    try {
      const read = await readText(file);
      const left = room + (files.find((f) => f.name === read.name)?.tokens ?? 0);
      if (read.tokens > left) note = strings.files.long(read.name, read.tokens.toLocaleString('en'), Math.max(0, left).toLocaleString('en'));
      else files = [...files.filter((f) => f.name !== read.name), read];
    } catch (error) { note = (error as Error).message; }
  }

  async function add(given: Iterable<File>) {
    note = '';
    // A copy, because the browser empties its own list.
    for (const file of [...given]) {
      coming = file.name || text.attached;
      try { await addOne(file); } finally { coming = ''; }
    }
  }
  async function addOne(file: File) {
    if (isTextFile(file)) await addText(file);
    else if (file.type.startsWith('audio/')) {
      if (!hears) note = text.noHearing;
      else await speechWav(file).then(read).then((url) => sounds.push(url), () => (note = text.badSound));
    } else if (!file.type.startsWith('image/')) note = text.unknown;
    else if (!sees) note = text.noVision;
    else await readable(file).then(read).then((url) => images.push(url), () => (note = text.badImage));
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
    if (menu) return take(found[at]?.name);
    if (!canSend || app.replying) return;
    if (choosing) { note = ''; document.querySelector<HTMLElement>('[popovertarget=chat-model-menu]')?.click(); return; }
    note = '';
    if (!app.canChat) { waits = true; return; }
    waits = false;
    // "/short-mail berth 27" picks the skill and asks at once.
    const [, name, rest] = /^\/([\w-]+)\s+([\s\S]+)$/.exec(draft) ?? [];
    const skill = name && app.skills.some((s) => s.on && s.name === name) ? name : '';
    if (skill) void app.pick(skill);
    void app.send(skill ? rest! : draft, { images: $state.snapshot(images), audio: $state.snapshot(sounds), files: files.map((f) => ({ name: f.name, text: f.text })) });
    files = [];
    draft = '';
    images = [];
    sounds = [];
  }

  // One line is 24 px high. A second one means that the text no longer fits beside the buttons.
  $effect(() => {
    if (!draft) tall = false;
    else if (!tall && box.scrollHeight > 40) tall = true;
  });

  $effect(() => {
    if (!waits) return;
    if (app.canChat) untrack(send); else if (!soon) waits = false;
  });

  function key(event: KeyboardEvent) {
    if (menu && !event.isComposing) {
      const all = found.length + 1;
      if (event.key === 'Escape') { event.preventDefault(); closed = true; return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); at = (at + (event.key === 'ArrowDown' ? 1 : all - 1)) % all; return; }
      if (event.key === 'Tab') { event.preventDefault(); take(found[at]?.name); return; }
    }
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
  {#if menu}
    <div class={['skills scroll', { below }]} role="listbox" id="skill-list" aria-label={strings.skills.menu}>
      {#each found as skill, i (skill.name)}<button type="button" class="plain" role="option" id="skill-{i}" aria-selected={i === at} tabindex="-1" onpointerenter={() => (at = i)} onclick={() => take(skill.name)}><Icon name="skills" /><span data-content><span class="one">{skill.name}</span><span class="muted">{skill.description}</span></span></button>{/each}
      <button type="button" class="plain" role="option" id="skill-{found.length}" aria-selected={at === found.length} tabindex="-1" onpointerenter={() => (at = found.length)} onclick={() => take(undefined)}><Icon name="plus" /><span><span class="one">{strings.skills.newOne}</span><span class="muted">{strings.skills.newHelp}</span></span></button>
    </div>
  {/if}
  {#if app.chosen.length}<div class="files"><SkillChips {app} names={app.chosen} onremove={(name) => app.pick(name, false)} /></div>{/if}
  {#if images.length || sounds.length || files.length}
    <div class="files">
      {#each files as file (file.name)}
        <span class="sheet-file"><Icon name="file" /><span class="file-name" data-content>{file.name}</span><span class="muted" data-content>{strings.files.tokens(file.tokens)}</span><button type="button" class="plain icon" aria-label={strings.files.remove(file.name)} title={strings.files.remove(file.name)} onclick={() => (files = files.filter((f) => f !== file))}><Icon name="close" /></button></span>
      {/each}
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
    <AddMenu {sees} {hears} texts={accept} onskill={() => { draft = '/'; closed = false; box.focus(); }} onfiles={add} />
    <!-- svelte-ignore a11y_autofocus -->
    <textarea bind:this={box} bind:value={draft} rows="1" aria-label={text.input} placeholder={hint} aria-expanded={menu} aria-controls={menu ? 'skill-list' : undefined} aria-activedescendant={menu ? `skill-${at}` : undefined} aria-autocomplete="list" role="combobox" autofocus onkeydown={key} onpaste={paste}></textarea>
    <div class="tools">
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
<p class={['note', { error: !coming && !waits, muted: waits }]} role="status">{coming ? strings.files.reading(coming) : waits ? text.waits : note}</p>

<style>
  form { position: relative; container-type: inline-size; border: 1px solid var(--line-strong); border-radius: 26px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  textarea {
    flex: 1; width: 0; min-width: 90px; padding: 0 6px; border: 0; background: none; resize: none; outline: none;
    field-sizing: content; max-height: 220px; font-size: calc(16px * var(--scale, 1)); line-height: 1.5;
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
  .note { font-size: 13px; }
  .note:not(:empty) { padding: 6px 16px 0; }
  .record { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 34px; padding: 0 8px; font-variant-numeric: tabular-nums; }
  .record.on { color: var(--danger); border-color: var(--danger); }
  .files { display: flex; flex-wrap: wrap; gap: 8px; padding: 14px 16px 2px; }
  .picture { position: relative; }
  .picture img { height: 64px; border-radius: 4px; display: block; }
  .picture button { position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; min-height: 0; background: var(--surface); }
  .sheet-file { display: flex; align-items: center; gap: 7px; max-width: 100%; height: 32px; padding: 0 2px 0 9px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; font-size: 13px; white-space: nowrap; }
  .sheet-file > :global(svg) { flex: none; width: 18px; height: 18px; }
  .file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
  .sheet-file button { width: 28px; height: 28px; min-height: 0; color: var(--muted); }
  .sheet-file button :global(svg) { width: 14px; height: 14px; }
  .skills { position: absolute; z-index: 3; left: 0; right: 0; bottom: calc(100% + 8px); max-height: min(340px, 45vh); padding: 4px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); }
  .skills.below { bottom: auto; top: calc(100% + 8px); }
  .skills button { display: flex; align-items: center; gap: 12px; width: 100%; height: auto; min-height: 46px; padding: 5px 10px; border: 0; text-align: left; }
  .skills button :global(svg) { flex: none; }
  .skills button[aria-selected='true'], .skills button[aria-selected='true']:hover:not(:disabled) { background: var(--selected); }
  .skills button > span { display: grid; min-width: 0; }
  .one { font-weight: 600; }
  .skills .muted { font-size: 13px; overflow: hidden; text-overflow: ellipsis; }
  .sound { display: flex; align-items: center; gap: 8px; min-height: 40px; }
</style>
