<script lang="ts">
  import { speechWav } from '../../lib/audio.ts';
  import { colour } from '../../lib/code.ts';
  import { readable } from '../../lib/picture.ts';
  import type { Talk } from '../../lib/playground.svelte.ts';
  import { sampleSchema, sampleTools } from '../../lib/playground.ts';
  import { strings } from '../../lib/strings.ts';
  import AddMenu from '../AddMenu.svelte';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import SoundPlayer from '../SoundPlayer.svelte';

  /** The conversation with the chosen settings, and what the API said about each answer. */
  let { talk }: { talk: Talk } = $props();
  const text = strings.api.play;
  const chat = strings.chat;
  const model = $derived(talk.model);
  const sees = $derived(model?.vision ?? false);
  const hears = $derived((model?.audioIn ?? false) && talk.setup.form !== 'messages');
  const loads = $derived(model && (!talk.app.usable || model.id !== talk.app.model?.id) ? model : null);
  const able = $derived(talk.name !== '' && (!loads || talk.app.settings?.autoLoad === true));
  let note = $state('');
  let raw = $state<number | null>(null);
  let log = $state<HTMLElement>();
  let follow = true;
  $effect(() => { void [talk.turns.length, talk.turns.at(-1)?.text, talk.turns.at(-1)?.thinking]; if (follow && log) log.scrollTop = log.scrollHeight; });

  const read = (file: Blob) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
  async function add(files: Iterable<File>) {
    note = '';
    for (const file of files) {
      if (file.type.startsWith('audio/')) { if (hears) await speechWav(file).then(read).then((url) => talk.sounds.push(url), () => (note = chat.badSound)); else note = chat.noHearing; }
      else if (!file.type.startsWith('image/')) note = chat.unknown;
      else if (sees) await readable(file).then(read).then((url) => talk.images.push(url), () => (note = chat.badImage));
      else note = chat.noVision;
    }
  }
  const starts = {
    json: () => { talk.setup.schema = sampleSchema; talk.draft = text.samples.json; },
    tool: () => { talk.setup.tools = sampleTools; talk.draft = text.samples.tool; },
    plain: () => { talk.draft = text.samples.plain; },
  };
  function send() { if (able) { follow = true; void talk.add(); } }
  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  }
  const isJson = (words: string) => /^\s*[{[]/.test(words);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="log scroll" role="log" tabindex="0" aria-label={strings.agents.talk} aria-busy={talk.running !== null} bind:this={log} onscroll={() => { if (log) follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40; }}>
  {#each talk.turns as turn, i (i)}
    {#if turn.role === 'user'}
      <div class="asked">
        {#each turn.images as image}<img src={image} alt={chat.attached} />{/each}{#each turn.sounds as sound}<SoundPlayer src={sound} />{/each}
        {#if turn.text}<p data-content>{turn.text}</p>{/if}
      </div>
    {:else}
      {const live = $derived(talk.running !== null && i === talk.turns.length - 1)}
      <div class="turn">
        {#if turn.thinking}<details><summary>{strings.agents.thought}</summary><div class="muted thought" data-content><Formatted source={turn.thinking} {live} /></div></details>{/if}
        {#if turn.error}<p class="error" data-content>{turn.error}</p>{:else if (turn.status ?? 200) >= 400 && !turn.text}<p class="error" data-content>{turn.raw}</p>{/if}
        {#if turn.text}{#if isJson(turn.text)}<pre data-content>{#if live}{turn.text}{:else}{@html colour(turn.text, 'json')}{/if}</pre>{:else}<div class="said" data-content><Formatted source={turn.text} {live} /></div>{/if}{/if}
        {#each turn.calls as call, n}
          <div class="function"><code data-content>{call.name}({call.input})</code>
            {#if i === talk.turns.length - 1 && !live}<label>{text.resultOf(call.name)}<input value={call.result ?? ''} oninput={(e) => (turn.calls[n]!.result = e.currentTarget.value)} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }} /></label>
            {:else if call.result}<p class="muted" data-content>{call.result}</p>{/if}</div>
        {/each}
        {#if turn.status}
          <p class="facts muted"><span class={turn.status < 400 ? 'good' : 'error'}>{turn.status}</span> <span>{strings.api.result(turn.status, turn.ms!, turn.first!, turn.events!).replace(/^\d+, /, '')}</span>
            {#if !live}<button class="plain" aria-expanded={raw === i} onclick={() => (raw = raw === i ? null : i)}>{raw === i ? text.hideRaw : text.showRaw}</button>
              {#if i === talk.turns.length - 1}<button class="plain" onclick={() => talk.again()}>{text.again}</button>{/if}{/if}</p>
          {#if raw === i}<pre class="scroll raw" aria-label={strings.api.raw} data-content>{turn.raw}</pre>{/if}
        {:else if live}<p class="muted" role="status">{strings.api.testing}</p>{/if}
      </div>
    {/if}
  {:else}
    <div class="empty">
      <Icon name={talk.kind === 'characters' ? 'characters' : talk.agents ? 'bot' : 'chat'} /><h1>{talk.kind === 'characters' ? text.tryCharacter : talk.agents ? text.tryAgent : text.tryModel}</h1><p class="muted">{text.follows}</p>
      {#if !talk.agents}<div class="starts"><button onclick={starts.plain}>{text.starts.plain}</button><button onclick={starts.json}>{text.starts.json}</button><button onclick={starts.tool}>{text.starts.tool}</button></div>{/if}
    </div>
  {/each}
  {#if talk.failure}<p class="error" role="alert">{talk.failure}</p>{/if}
</div>
<div class="bottom">
  <form onsubmit={(e) => { e.preventDefault(); send(); }} ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void add(e.dataTransfer?.files ?? []); }}>
    {#if talk.images.length || talk.sounds.length}
      <div class="files">
        {#each talk.images as image, i}<span><img src={image} alt={chat.attached} /><button type="button" class="plain icon" aria-label={chat.removeImage} title={chat.removeImage} onclick={() => talk.images.splice(i, 1)}><Icon name="close" /></button></span>{/each}
        {#each talk.sounds as sound, i}<span><SoundPlayer src={sound} /><button type="button" class="plain icon" aria-label={chat.removeSound} title={chat.removeSound} onclick={() => talk.sounds.splice(i, 1)}><Icon name="close" /></button></span>{/each}
      </div>
    {/if}
    <textarea rows="2" bind:value={talk.draft} aria-label={chat.input} placeholder={talk.waits ? text.sendResult : chat.hint} disabled={talk.waits} onkeydown={key} onpaste={(e) => { const files = [...(e.clipboardData?.files ?? [])]; if (files.length) { e.preventDefault(); void add(files); } }}></textarea>
    <div class="row">
      <AddMenu {sees} {hears} onfiles={add} />
      <span class="muted">{#if !talk.name}{talk.kind === 'characters' ? text.noCharacters : talk.agents ? text.noAgents : strings.api.needs.chats}{:else if loads}{able ? strings.api.loads(loads.name) : strings.api.needs.chats}{/if}</span>
      {#if talk.turns.length}<button type="button" class="plain opener" onclick={() => talk.clear()}><Icon name="plus" />{text.fresh}</button>{/if}
      {#if talk.running}<button type="button" class="primary icon" aria-label={strings.api.stop} title={strings.api.stop} onclick={() => talk.stop()}><Icon name="square" solid /></button>
      {:else}<button class="primary icon" aria-label={strings.api.send} title={strings.api.send} disabled={!able || talk.wrong !== null || (!talk.waits && !talk.draft.trim() && !talk.images.length && !talk.sounds.length)}><Icon name="up" /></button>{/if}
    </div>
  </form>
  {#if note}<p class="error" role="status">{note}</p>{/if}
</div>

<style>
  .log { flex: 1; display: flex; flex-direction: column; gap: 18px; padding: 24px max(24px, calc(50% - 400px)); }
  .asked { align-self: flex-end; max-width: 84%; display: grid; gap: 8px; padding: 9px 14px; background: var(--hover); border-radius: 8px; }
  .asked p { white-space: pre-wrap; overflow-wrap: anywhere; }
  .asked img { max-width: 100%; max-height: 180px; border-radius: 4px; }
  .turn { display: grid; gap: 10px; min-width: 0; }
  .turn > :global(*) { min-width: 0; }
  summary { width: fit-content; font-size: 13px; color: var(--muted); cursor: pointer; }
  .thought { --size: 14px; margin-top: 6px; }
  .said { --size: 15px; overflow-wrap: anywhere; }
  pre { margin: 0; padding: 12px 14px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
  .raw { max-height: 360px; font-size: 12px; }
  .function { display: grid; gap: 8px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 6px; }
  .function code { overflow-wrap: anywhere; }
  .function label { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
  .function input { font-size: 14px; color: var(--text); }
  .facts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .facts button { min-height: 26px; padding: 0 8px; }
  .good { color: var(--code-text); font-weight: 600; }
  .empty { margin: auto; display: grid; justify-items: center; gap: 8px; text-align: center; }
  .empty > :global(svg) { width: 32px; height: 32px; color: var(--muted); }
  .empty h1 { font-size: 18px; }
  .starts { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 10px; }
  .bottom { flex: none; padding: 0 max(24px, calc(50% - 400px)) 20px; }
  form { border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  textarea { display: block; width: 100%; padding: 12px 14px 4px; border: 0; background: none; resize: none; outline: none; field-sizing: content; min-height: 60px; max-height: 220px; }
  .row { display: flex; align-items: center; gap: 8px; padding: 4px 8px 8px; }
  .row span { flex: 1; min-width: 0; font-size: 13px; }
  .files { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 12px 0; }
  .files span { display: flex; align-items: center; }
  .files img { height: 56px; border-radius: 4px; }
  .bottom .error { margin-top: 8px; font-size: 13px; }
</style>
