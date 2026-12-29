<script lang="ts">
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { ModelOutput, Run, Step } from '../../lib/backend/agents.ts';
  import { speechWav } from '../../lib/audio.ts';
  import { readable } from '../../lib/picture.ts';
  import { strings } from '../../lib/strings.ts';
  import AddMenu from '../AddMenu.svelte';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import SoundPlayer from '../SoundPlayer.svelte';
  import Media from './Media.svelte';
  import ToolCall from './ToolCall.svelte';

  let { studio }: { studio: Studio } = $props();
  const text = strings.agents;
  const chat = strings.chat;
  let draft = $state('');
  let images = $state<string[]>([]);
  let sounds = $state<string[]>([]);
  let note = $state('');
  const model = $derived(studio.app.models.find((m) => m.id === studio.open?.model) ?? studio.app.model);
  const direct = $derived(studio.open?.kind === 'model');
  const sees = $derived(direct && (model?.vision ?? false));
  const hears = $derived(direct && (model?.audioIn ?? false));
  /** Each conversation by its first question, the newest on top. */
  const threads = $derived([...new Map(studio.runs.filter((r) => r.agentId === studio.root).map((r) => [r.thread, r])).values()]);

  /** What the reader follows: words and tool calls. Agents inside a tool belong to that call. */
  const parts = (run: Run) => run.steps.filter((s) => s.kind === 'tool' || s.kind === 'handoff' || (s.kind === 'model' && ((s.output as ModelOutput)?.text || (s.output as ModelOutput)?.thinking || s.error)));
  const depthOf = (run: Run, step: Step) => { let depth = -1; for (let at: Step | undefined = step; at; at = run.steps.find((s) => s.id === at!.parent)) if (at.kind === 'agent') depth++; return Math.max(0, Math.min(3, depth)); };

  let log: HTMLElement;
  let follow = true;
  $effect(() => {
    const last = studio.talk.at(-1);
    void [last?.steps.length, last?.state, JSON.stringify((last?.steps.at(-1)?.output as ModelOutput | null)?.text?.length)];
    if (follow) log.scrollTo({ top: log.scrollHeight });
  });

  const read = (file: Blob) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
  async function add(files: Iterable<File>) {
    note = '';
    for (const file of files) {
      if (file.type.startsWith('audio/')) { if (hears) await speechWav(file).then(read).then((url) => sounds.push(url), () => (note = chat.badSound)); else note = chat.noHearing; }
      else if (!file.type.startsWith('image/')) note = chat.unknown;
      else if (sees) await readable(file).then(read).then((url) => images.push(url), () => (note = chat.badImage));
      else note = chat.noVision;
    }
  }
  function send() {
    if (studio.busy || (!draft.trim() && !images.length && !sounds.length)) return;
    follow = true;
    void studio.start({ input: draft, images: $state.snapshot(images), audio: $state.snapshot(sounds) });
    draft = '';
    images = [];
    sounds = [];
  }
  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    send();
  }
  function paste(event: ClipboardEvent) {
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length) { event.preventDefault(); void add(files); }
  }
</script>

<div class="bar">
  <h2>{text.chat}</h2>
  {#if threads.length}
    <select aria-label={text.earlier} value={studio.talk.at(-1)?.thread ?? ''} onchange={(e) => { const run = threads.find((r) => r.thread === e.currentTarget.value); if (run) void studio.openTalk(run); }}>
      {#if !studio.talk.length}<option value="">{text.earlier}</option>{/if}
      {#each threads as run (run.thread)}<option value={run.thread}>{run.by === 'api' ? `${text.byApi}: ` : ''}{run.input || run.output}</option>{/each}
    </select>
  {/if}
  {#if studio.talk.length}
    <span class="room"></span>
    <button class="plain icon" aria-label={text.forget} title={text.forget} disabled={studio.busy} onclick={() => studio.forget(studio.talk.at(-1)!.thread)}><Icon name="remove" /></button>
    <button class="plain icon" aria-label={text.fresh} title={text.fresh} disabled={studio.busy} onclick={() => studio.newTalk()}><Icon name="plus" /></button>
  {/if}
</div>
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="log scroll" role="log" tabindex="0" aria-label={text.talk} bind:this={log} onscroll={() => (follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40)}>
  {#each studio.talk as run (run.id)}
    <div class="asked">{#if run.given.length}<Media {run} refs={run.given} />{/if}{#if run.input}<p data-content>{run.input}</p>{/if}</div>
    {#each parts(run) as step (step.id)}
      <div class="part" style:margin-left="{depthOf(run, step) * 14}px">
        {#if step.kind === 'model'}
          {const output = $derived(step.output as ModelOutput)}
          {#if output.thinking}<details><summary>{text.thought}</summary><div class="muted thought" data-content><Formatted source={output.thinking} live={step.state === 'running'} /></div></details>{/if}
          {#if output.text}
            {#if run.design.length > 1}<p class="who">{run.design.find((a) => a.id === step.agent)?.name}</p>{/if}
            <div class="said" data-content><Formatted source={output.text} live={step.state === 'running'} /></div>
          {/if}
        {:else}<ToolCall {studio} {run} {step} />{/if}
      </div>
    {/each}
    {#if run.state === 'failed'}<p class="error" role="alert">{run.error}</p>
    {:else if run.state === 'stopped'}<p class="muted">{text.states.stopped}</p>
    {:else if run.state === 'running'}<p class="muted" role="status">{text.states.running}</p>{/if}
  {:else}<p class="muted empty">{text.empty}</p>{/each}
</div>
<form onsubmit={(e) => { e.preventDefault(); send(); }} ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void add(e.dataTransfer?.files ?? []); }}>
  {#if images.length || sounds.length}
    <div class="files">
      {#each images as image, i}<span><img src={image} alt={chat.attached} /><button type="button" class="plain icon" aria-label={chat.removeImage} title={chat.removeImage} onclick={() => images.splice(i, 1)}><Icon name="close" /></button></span>{/each}
      {#each sounds as sound, i}<span><SoundPlayer src={sound} /><button type="button" class="plain icon" aria-label={chat.removeSound} title={chat.removeSound} onclick={() => sounds.splice(i, 1)}><Icon name="close" /></button></span>{/each}
    </div>
  {/if}
  <div class="row">
    <AddMenu {sees} {hears} onfiles={add} />
    <textarea data-ask rows="1" bind:value={draft} aria-label={text.question} placeholder={text.hint} onkeydown={key} onpaste={paste}></textarea>
    {#if studio.busy}<button type="button" class="primary icon" aria-label={text.stop} title={text.stop} onclick={() => studio.stop()}><Icon name="square" solid /></button>
    {:else}<button class="primary icon" aria-label={text.send} title={text.send} disabled={!draft.trim() && !images.length && !sounds.length}><Icon name="up" /></button>{/if}
  </div>
</form>
{#if note}<p class="error note" role="status">{note}</p>{/if}

<style>
  .bar { flex: none; display: flex; align-items: center; gap: 4px; min-height: 44px; padding: 0 8px 0 18px; border-bottom: 1px solid var(--line); }
  h2 { font-size: 14px; margin-right: 10px; }
  .bar select { font-size: 13px; height: 28px; flex: 1; min-width: 0; text-overflow: ellipsis; }
  .log { flex: 1; display: flex; flex-direction: column; gap: 12px; padding: 14px 18px; font-size: 14px; }
  .asked { align-self: flex-end; max-width: 88%; display: grid; gap: 8px; padding: 8px 12px; background: var(--hover); border-radius: 8px; }
  .asked p { white-space: pre-wrap; overflow-wrap: anywhere; }
  .part { min-width: 0; }
  .said { --text: 14px; }
  .who { font-size: 13px; color: var(--muted); }
  summary { width: fit-content; font-size: 13px; color: var(--muted); cursor: pointer; }
  .thought { --text: 13px; margin: 4px 0 6px; }
  .room { flex: 1; }
  .bar select + .room { display: none; }
  .empty { margin: auto; text-align: center; }
  form { flex: none; margin: 0 14px 12px; border: 1px solid var(--line-strong); border-radius: 6px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  .row { display: flex; align-items: flex-end; gap: 4px; padding: 5px; }
  textarea { flex: 1; min-width: 0; padding: 4px 6px; border: 0; background: none; resize: none; outline: none; field-sizing: content; max-height: 160px; font-size: 14px; line-height: 24px; }
  .files { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 10px 2px; }
  .files span { display: flex; align-items: center; }
  .files img { height: 48px; border-radius: 4px; }
  .note { padding: 0 20px 12px; font-size: 13px; }
</style>
