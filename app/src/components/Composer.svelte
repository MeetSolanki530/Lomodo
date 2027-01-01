<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { record, speechWav } from '../lib/audio.ts';
  import { readable } from '../lib/picture.ts';
  import { strings } from '../lib/strings.ts';
  import { accept, LIMITS, isTextFile, readText, roomFor, type TextFile } from '../lib/reading.ts';
  import AddMenu from './AddMenu.svelte';
  import Icon from './Icon.svelte';
  import SkillChips from './SkillChips.svelte';
  import SoundPlayer from './SoundPlayer.svelte';
  import ToolChips from './ToolChips.svelte';
  import { iconOf } from '../lib/agents/graph.ts';
  import { aboutOf, labelOf, toolCalled, useOf } from '../lib/tools.ts';

  let { app, hint = strings.chat.hint }: { app: App; hint?: string | undefined } = $props();
  const text = strings.chat;
  // svelte-ignore state_referenced_locally
  const place = app.chat?.id ?? `new ${app.characterId ?? app.project?.id ?? ''}`;
  // svelte-ignore state_referenced_locally
  let draft = $state(app.words || (app.drafts.get(place) ?? ''));
  // Kept until it is sent, also when one goes to another page.
  $effect(() => { if (draft.trim()) app.drafts.set(place, draft); else app.drafts.delete(place); });
  // svelte-ignore state_referenced_locally
  app.words = '';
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
  // svelte-ignore state_referenced_locally
  let waits = $state(app.leaving.has(place));
  $effect(() => { if (waits) app.leaving.add(place); else app.leaving.delete(place); });
  /** What it waits for. Without the name nobody finds the chat that wants a yes or no. */
  const before = $derived(app.asksIn ? text.waitsYes(app.chats.find((c) => c.id === app.asksIn)?.title || strings.chats.untitled) : text.waitsOther);
  /** No model for the chat is loaded. Sending then opens the list at the top of the page, which also leads to new ones. */
  const choosing = $derived(!app.canChat && !soon && app.status !== null);
  const canSend = $derived((app.canChat || soon || choosing) && !recording && !coming && (draft.trim() !== '' || images.length > 0 || sounds.length > 0 || files.length > 0));

  /** A / opens the skills and an @ the tools, at the start or after a space. What follows it searches in them. */
  let closed = $state(false);
  let at = $state(0);
  let caret = $state(0);
  const mark = $derived(/(?:^|\s)([/@])([\p{L}\p{N}_-]*)$/u.exec(draft.slice(0, caret)));
  const kind = $derived(mark ? (mark[1] === '@' ? 'tool' : 'skill') : null);
  const typed = $derived(mark?.[2]?.toLowerCase());
  /** Where the word with the mark begins. */
  const from = $derived(caret - (mark?.[2]?.length ?? 0) - 1);
  interface Line { key: string; name: string; about: string; icon: 'skills' | ReturnType<typeof iconOf>; pick: () => void }
  const found = $derived.by((): Line[] => {
    if (typed === undefined) return [];
    const has = (name: string, about: string) => `${name} ${name.replace(/[\s_-]/g, '')} ${about}`.toLowerCase().includes(typed.replaceAll('_', ' ')) || name.toLowerCase().replace(/[\s_-]/g, '').includes(typed.replace(/[_-]/g, ''));
    // What is in use already is only found by its name, and says so.
    const used = kind === 'tool' ? app.chosenTools : app.chosen;
    const all: Line[] = kind === 'tool' ? app.tools.filter((t) => typed || !used.includes(t.key)).map((t) => ({ key: t.key, name: labelOf(t.key), about: used.includes(t.key) ? text.inUse : aboutOf(t), icon: iconOf(useOf(t.key)), pick: () => pickTool(t.key) }))
      : app.skills.filter((s) => s.on && (typed || !used.includes(s.name))).map((s) => ({ key: s.name, name: s.name, about: used.includes(s.name) ? text.inUse : s.description, icon: 'skills', pick: () => void app.pick(s.name) }));
    return all.filter((one) => has(one.name, one.about)).sort((a, b) => Number(b.name.toLowerCase().startsWith(typed)) - Number(a.name.toLowerCase().startsWith(typed)));
  });
  /** Inside a sentence a slash is often only a slash, so the list needs something to show. */
  const menu = $derived(typed !== undefined && !closed && !cannot && (from === 0 || found.length > 0));
  /** The last line leads to where these are made or switched. */
  const extra = $derived(from === 0 ? (kind === 'tool' ? { name: strings.tools.manage, about: strings.tools.manageHelp, icon: 'settings' as const } : { name: strings.skills.newOne, about: strings.skills.newHelp, icon: 'plus' as const }) : null);
  /** Tools that were picked for the next question. The model begins with them. */
  let must = $state<string[]>([]);
  function pickTool(key: string) { void app.pickTool(key); must = [...new Set([...must, key])]; }
  let asked = false;
  // The servers of a person are started when somebody looks for a tool the first time.
  $effect(() => { if (kind === 'tool' && !asked) { asked = true; void app.findTools(true); } });
  /** In an empty chat the box stands in the middle, with more room below. */
  let below = $state(false);
  $effect(() => { if (menu) below = box.getBoundingClientRect().top < innerHeight * 0.55; });
  $effect(() => { void typed; at = 0; });
  $effect(() => { if (typed === undefined) closed = false; });
  function take(one: Line | undefined) {
    if (!one) { if (kind === 'tool') app.show('settings/tools'); else { app.skill = ''; app.screen = 'skills'; } return; }
    one.pick();
    const before = draft.slice(0, from).trimEnd();
    const after = draft.slice(caret).trimStart();
    draft = [before, after].filter(Boolean).join(' ');
    caret = before.length;
    box.focus();
    void tick().then(() => { const place = before ? before.length + 1 : 0; box.setSelectionRange(place, place); caret = Math.min(place, draft.length); });
  }
  /** Opens a list from the menu with the plus. */
  let placed = false;
  function open(sign: '/' | '@') {
    placed = true;
     draft = draft ? `${draft.trimEnd()} ${sign}` : sign; closed = false; box.focus(); caret = draft.length; void tick().then(() => box.setSelectionRange(draft.length, draft.length)); }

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
    if (menu) return take(found[at]);
    if (!canSend || app.replying) return;
    if (choosing) {
      note = '';
      const list = document.querySelector<HTMLElement>('[popovertarget=chat-model-menu]');
      if (list) { list.click(); return; }
      // Beside something from the library there is no such list. The model that made it is loaded, and then the message leaves by itself.
      const by = app.chat?.messages.flatMap((m) => m.made ?? []).findLast((f) => f.by)?.by;
      const model = app.models.find((m) => m.chats && m.name === by) ?? app.models.find((m) => m.chats && m.id === app.lastModel);
      if (model) { waits = true; void app.load(model.id); } else { note = text.chooseFirst; document.querySelector<HTMLElement>('[popovertarget=model-menu]')?.click(); }
      return;
    }
    note = '';
    if (!app.canChat || app.answering) { waits = true; return; }
    waits = false;
    // "/short-mail berth 27" picks the skill and asks at once.
    const [, name, rest] = /^\/([\w-]+)\s+([\s\S]+)$/.exec(draft) ?? [];
    const skill = name && app.skills.some((s) => s.on && s.name === name) ? name : '';
    if (skill) void app.pick(skill);
    let words = skill ? rest! : draft;
    // "@websearch who won?" picks the tool and asks at once.
    words = words.replace(/(^|\s)@([\p{L}\p{N}_-]+)/gu, (all, space: string, word: string) => { const tool = toolCalled(word, app.tools); if (!tool) return all; pickTool(tool.key); return space; }).trim() || words;
    const first = $state.snapshot(must).filter((key) => app.chosenTools.includes(key));
    must = [];
    void app.send(words, { must: first, images: $state.snapshot(images), audio: $state.snapshot(sounds), files: files.map((f) => ({ name: f.name, text: f.text })) });
    files = [];
    draft = '';
    // A new chat gets a field of its own, so this one goes before it could say that it is empty.
    app.drafts.delete(place);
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
    if (app.canChat) { if (!app.answering) untrack(send); } else if (!soon) waits = false;
  });

  function key(event: KeyboardEvent) {
    if (menu && !event.isComposing) {
      const all = found.length + (extra ? 1 : 0);
      if (event.key === 'Escape') {
        event.preventDefault();
        closed = true;
        // The sign came from the menu with the plus, and nobody typed it.
        if (placed && !typed) { draft = draft.slice(0, from).trimEnd() + draft.slice(caret); caret = draft.length; }
        placed = false;
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); at = (at + (event.key === 'ArrowDown' ? 1 : all - 1)) % all; return; }
      if (event.key === 'Tab') { event.preventDefault(); take(found[at]); return; }
    }
    // isComposing: Enter picks a word in Japanese and Chinese keyboards.
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  }

  /** Whoever types or dictates without a field chosen means the message. Buttons, menus and shortcuts keep their keys. */
  function anywhere(event: KeyboardEvent) {
    const at = document.activeElement as HTMLElement | null;
    if ((at && at !== document.body && at.tagName !== 'MAIN') || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || [...event.key].length !== 1 || event.key === ' ' || document.querySelector('dialog[open], [popover]:popover-open:not(.tip)')) return;
    box.focus();
  }

  function paste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    add(files);
  }
</script>

<svelte:window onkeydowncapture={anywhere} />
<form
  onsubmit={(e) => { e.preventDefault(); send(); }}
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => { e.preventDefault(); add(e.dataTransfer?.files ?? []); }}
>
  {#if menu}
    <div class={['skills scroll', { below }]} role="listbox" id="skill-list" aria-label={kind === 'tool' ? strings.tools.menu : strings.skills.menu}>
      {#each found as one, i (one.key)}<button type="button" class="plain" role="option" id="skill-{i}" aria-selected={i === at} tabindex="-1" onpointermove={() => (at = i)} onclick={() => take(one)}><Icon name={one.icon} vivid={kind === 'tool'} /><span data-content><span class="one">{one.name}</span><span class="muted">{one.about}</span></span></button>{/each}
      {#if extra}<button type="button" class="plain extra" role="option" id="skill-{found.length}" aria-selected={at === found.length} tabindex="-1" onpointermove={() => (at = found.length)} onclick={() => take(undefined)}><Icon name={extra.icon} /><span><span class="one">{extra.name}</span><span class="muted">{extra.about}</span></span></button>{/if}
    </div>
  {/if}
  {#if app.chosen.length || app.chosenTools.length}<div class="files">{#if app.chosen.length}<SkillChips {app} names={app.chosen} onremove={(name) => app.pick(name, false)} />{/if}{#if app.chosenTools.length}<ToolChips keys={app.chosenTools} onremove={(key) => app.pickTool(key, false)} />{/if}</div>{/if}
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
    <AddMenu none={app.model === null} {sees} {hears} texts={accept} onskill={() => open('/')} ontool={() => open('@')} onfiles={add} />
    <!-- svelte-ignore a11y_autofocus -->
    <textarea data-message bind:this={box} bind:value={draft} rows="1" aria-label={text.input} placeholder={app.answering && !app.replying ? text.elsewhere : hint} aria-expanded={menu} aria-controls={menu ? 'skill-list' : undefined} aria-activedescendant={menu ? `skill-${at}` : undefined} aria-autocomplete="list" role="combobox" autofocus onkeydown={key} onpaste={paste} oninput={() => (caret = box?.selectionStart ?? 0)} onselect={() => (caret = box?.selectionStart ?? 0)} onkeyup={() => (caret = box?.selectionStart ?? 0)} onclick={() => (caret = box?.selectionStart ?? 0)}></textarea>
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
<p class={['note', { error: !coming && !waits, muted: waits }]} role="status">{coming ? strings.files.reading(coming) : waits ? (app.canChat ? before : text.waits) : note}</p>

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
  .skills { position: absolute; z-index: 3; left: 0; right: 0; bottom: calc(100% + 8px); max-height: min(400px, 50vh); padding: 4px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); }
  .skills.below { bottom: auto; top: calc(100% + 8px); }
  .skills button { display: flex; align-items: center; gap: 12px; width: 100%; height: auto; min-height: 46px; padding: 5px 10px; border: 0; text-align: left; }
  .skills button :global(svg) { flex: none; }
  .skills button[aria-selected='true'], .skills button[aria-selected='true']:hover:not(:disabled) { background: var(--selected); }
  .skills button > span { display: grid; min-width: 0; }
  /* Always in sight below a long list. */
  .skills .extra { position: sticky; bottom: -4px; background: var(--panel); }
  .one { font-weight: 600; }
  .skills .muted { font-size: 13px; overflow: hidden; text-overflow: ellipsis; }
  .sound { display: flex; align-items: center; gap: 8px; min-height: 40px; }
</style>
