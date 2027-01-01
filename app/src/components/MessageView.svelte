<script lang="ts">
    import type { ChatFile, Character, Complaint, Message } from '../lib/backend/types.ts';
  import Face from './Face.svelte';
  import ChatStep from './ChatStep.svelte';
  import MadeFile from './MadeFile.svelte';
  import Rate from './Rate.svelte';
  import Thought from './Thought.svelte';
  import { seconds, sentAt } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  interface Props {
    /** Opens the run of a task that made this. */
    onrun?: (run: NonNullable<Message['task']>) => void; message: Message; live?: boolean; last?: boolean; canSpeak?: boolean; speaking?: boolean; onretry: () => void; onspeak: () => void; waiting?: string;
    /** Something was said after the answer to this question. */ later?: boolean; canAsk?: boolean; onask: (words: string, apart: boolean) => void; onbranch: () => void;
    /** Shows when it was sent. */ times?: boolean; /** Who answers. */ character?: Character | null; /** Letters of a file that is being written. */ writing?: number; onrate?: (good: boolean | null, why?: { reasons: Complaint[]; note: string; all: boolean }) => void; onsave?: (file: ChatFile) => Promise<string | null>;
    /** What is open beside the chat. */ shown?: { name: string; text: string } | null; onopen?: (file: ChatFile) => void; /** Opens a page or drawing from a block of code. */ onview?: (text: string, ending: 'html' | 'svg') => void;
    /** The part of a long result that is read now. */ partly?: { part: number; of: number } | null; /** Whether a tool may run, and with its name for the whole chat. */ onallow?: (yes: boolean, key?: string) => void }
  let { message, live = false, last = false, canSpeak = false, speaking = false, onretry, onspeak, waiting, later = false, canAsk = false, onask, onbranch, times = false, character = null, writing = 0, onrate, onsave, shown = null, onopen, onview, partly = null, onallow, onrun }: Props = $props();
  const text = strings.chat;
  let copied = $state(false);
  /** One card for each file, with its newest version of this answer. */
  const files = $derived([...new Map((message.made ?? []).map((f) => [f.name.toLowerCase(), f])).values()]);
  /** The question while it is being changed. */
  let words = $state<string | null>(null);
  const empty = $derived(!words?.trim() && !message.images?.length && !message.audio?.length && !message.files?.length);

  function ask(apart: boolean) {
    if (empty || !canAsk) return;
    const asked = words!;
    words = null;
    onask(asked, apart);
  }
  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') words = null;
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    ask(false);
  }
  const begin = (box: HTMLTextAreaElement) => { box.focus(); box.setSelectionRange(box.value.length, box.value.length); };

  /** The answer in the order in which it came: a thought, words, a tool, and what was thought and said after it. Older chats only know where the words were. */
  const order = $derived.by(() => {
    const thoughts = message.thinking ?? '';
    let [from, thought, ms] = [0, 0, 0];
    const parts = (message.steps ?? []).map((step) => {
      const words = message.text.slice(from, Math.max(from, step.at ?? 0));
      const thinking = thoughts.slice(thought, Math.max(thought, step.thought ?? 0));
      const took = thinking && step.thoughtMs !== undefined ? Math.max(0, step.thoughtMs - ms) : undefined;
      from += words.length;
      thought += thinking.length;
      ms = step.thoughtMs ?? ms;
      return { step, words, thinking: thinking.trim(), took };
    });
    return { parts, rest: message.text.slice(from), thinking: thoughts.slice(thought).trim(), took: message.thinkingMs === undefined ? undefined : Math.max(0, message.thinkingMs - ms) };
  });
  /** It thinks now: nothing was said after the last tool, and nobody is asked. */
  const thinks = $derived(live && !order.rest && !message.error && !message.steps?.some((s) => s.state === 'asks' || s.state === 'runs'));

  async function copy() {
    await navigator.clipboard.writeText(message.text);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

{#if message.role === 'user'}
  <div class={['question', { editing: words !== null }]} data-content>
    {#each message.images ?? [] as image}<img src={image} alt={text.attached} />{/each}
    {#each message.audio ?? [] as sound}<div class="sound"><SoundPlayer src={sound} /></div>{/each}
    {#each message.files ?? [] as file}<details class="given"><summary><Icon name="file" /><span>{file.name}</span></summary><pre class="scroll">{file.text}</pre></details>{/each}
    {#if words !== null}
      <form onsubmit={(e) => { e.preventDefault(); ask(false); }}>
        <textarea aria-label={text.edited} rows="1" bind:value={words} onkeydown={key} {@attach begin}></textarea>
        {#if later}<p class="muted">{text.replaces}</p>{/if}
        <div class="choices">
          <button type="button" class="plain" onclick={() => (words = null)}>{text.leave}</button>
          <button type="button" disabled={empty || !canAsk} onclick={() => ask(true)}>{text.askApart}</button>
          <button class="primary" disabled={empty || !canAsk}>{text.askAgain}</button>
        </div>
      </form>
    {:else}
      {#if message.part}<blockquote class="part"><span class="muted">{strings.artifacts.about(message.part.name)}</span><span class="quote">{message.part.text}</span></blockquote>{/if}
      {#if message.text}<p class="bubble">{message.text}</p>{/if}
      <!-- It keeps its room while an answer is written, so that nothing jumps when it is ready. -->
        <div class="under">
          {#if canAsk}<button class="plain icon change" aria-label={text.edit} title={text.edit} onclick={() => (words = message.text)}><Icon name="edit" /></button>{/if}
          {#if times && message.at}<time datetime={new Date(message.at).toISOString()}>{sentAt(message.at)}</time>{/if}
        </div>
    {/if}
  </div>
{:else}
  <div class={['answer', { played: character }]} data-content>
    {#if character}<span class="of"><Face {character} size={32} /></span>{/if}
    {#if message.read}<p class="muted used"><Icon name="file" />{strings.projects.read(message.read)}</p>{/if}
    {#if message.task && onrun}{const of = $derived(message.task)}<p class="muted used"><Icon name="clock" />{strings.tasks.fromTask(of.name)}<button class="plain" onclick={() => onrun(of)}>{strings.tasks.allSteps}</button></p>{/if}
    {#if message.skills?.length}<p class="muted used"><Icon name="skills" />{strings.skills.used(message.skills)}</p>{/if}
    {#if live && !message.text && !writing && !message.thinking && !message.steps?.some((s) => s.state === 'asks' || s.state === 'runs') && !partly}<p class="muted waits"><Mark size={20} does="thinks" />{waiting ?? text.reading}</p>{/if}
    {#each order.parts as { step, words: said, thinking, took }, i}
      {#if thinking}<Thought {thinking} {took} />{/if}
      {#if said.trim()}<Formatted source={said} {onview} />{/if}
      <ChatStep {step} {onallow} partly={live && i === message.steps!.length - 1 ? partly : null} />
    {/each}
    {#if order.thinking}<Thought thinking={order.thinking} took={thinks ? undefined : order.took} {thinks} {live} />{/if}
    <Formatted source={order.rest} {live} {onview} />
    {#each files as file (file.name)}<MadeFile {file} edited={message.steps?.some((s) => s.tool === 'edit_file' && s.file?.name === file.name) && !message.steps.some((s) => s.tool === 'create_file' && s.file?.name === file.name)} open={shown?.name === file.name && shown.text === file.text} onopen={() => onopen!(file)} onsave={onsave!} />{/each}
    {#if writing}<p class="muted waits" role="status"><Mark size={20} does="thinks" /><span>{text.writingFile(writing)}</span><span class="free">{strings.tools.allowed.none}</span></p>{/if}
    {#if message.error}<p class="error" role="alert">{message.error}</p>{/if}
    {#if message.shortened && !live}<p class="muted note">{text.shortened}</p>{/if}
    {#if message.end === 'full'}<p class="muted note">{text.full}</p>{/if}
      <div class="after">
        {#if message.text && !live}<button class="plain icon" aria-label={copied ? text.copied : text.copy} title={copied ? text.copied : text.copy} onclick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>{/if}
        {#if canSpeak && message.text && !live}<button class="plain icon" aria-label={speaking ? text.silence : text.speak} title={speaking ? text.silence : text.speak} aria-pressed={speaking} onclick={onspeak}><Icon name={speaking ? 'square' : 'speaker'} /></button>{/if}
        {#if onrate && message.text && !live}<Rate {message} {onrate} />{/if}
        {#if last && !live}<button class="plain icon" aria-label={text.retry} title={text.retry} onclick={onretry}><Icon name="retry" /></button>{/if}
        {#if message.text && !live}<button class="plain icon" aria-label={text.branch} title={text.branch} onclick={onbranch}><Icon name="branch" /></button>{/if}
        {#if message.end === 'stopped'}<span>{text.stopped}</span>{/if}
        {#if message.stats || (times && message.at)}
          <span class="speed">
            {#if times && message.at}<time datetime={new Date(message.at).toISOString()}>{sentAt(message.at)}</time>{#if message.tookMs !== undefined}<span>{text.took(seconds(message.tookMs))}</span>{/if}{/if}
            {#if message.stats}<span>{text.speed(message.stats.perSecond.toFixed(1))}</span><span>{text.tokens(message.stats.tokens)}</span>{/if}
          </span>
        {/if}
      </div>
  </div>
{/if}

<style>
  .question { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; width: fit-content; max-width: 80%; margin: 32px 0 0 auto; }
  .question:first-child { margin-top: 0; }
  .question.editing { width: 100%; }
  .under { display: flex; align-items: center; gap: 4px; min-height: 32px; margin: -4px 0 -10px; font-size: 13px; color: var(--muted); }
  .under time { min-height: 32px; line-height: 32px; font-variant-numeric: tabular-nums; }
  @media (hover: hover) { .change { opacity: 0; } .question:hover .change, .change:focus-visible { opacity: 1; } }
  form { display: grid; gap: 10px; width: 100%; padding: 14px 16px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  textarea { width: 100%; padding: 0; border: 0; background: none; resize: none; outline: none; field-sizing: content; max-height: 300px; font-size: calc(16px * var(--scale, 1)); line-height: 1.5; }
  form p { font-size: 13px; }
  .choices { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .part { display: grid; gap: 2px; margin: 0; padding: 2px 0 2px 12px; border-left: 2px solid var(--action); font-size: 14px; }
  .quote { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere; }
  .bubble { padding: 10px 16px; background: var(--hover); border-radius: 8px; font-size: calc(16px * var(--scale, 1)); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  img { display: block; max-width: 100%; max-height: 180px; border: 1px solid var(--line); border-radius: 4px; }
  .answer { min-width: 0; padding-top: 16px; }
  .played { position: relative; margin-top: 12px; padding-top: 5px; padding-left: 46px; }
  .of { position: absolute; top: 0; left: 0; }
  .free { font-size: 13px; }
  .used { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; padding: 4px 0; }
  .used :global(svg) { width: 16px; height: 16px; }
  .given { max-width: 100%; margin: 0; }
  .given summary { padding: 5px 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; color: var(--text); font-size: 13px; }
  .given[open] summary :global(svg) { transform: none; }
  .given pre { max-height: 260px; margin: 6px 0 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); }
  details { margin-bottom: 12px; color: var(--muted); }
  summary { display: flex; align-items: center; gap: 8px; width: fit-content; padding: 4px 0; list-style: none; cursor: pointer; }
  summary :global(svg) { transition: transform 120ms; }
  .waits { display: flex; align-items: center; gap: 10px; min-height: 28px; }
  /* It folds up smoothly once the answer begins. */
  details { interpolate-size: allow-keywords; }
  details::details-content { height: 0; overflow: clip; transition: height 260ms ease, content-visibility 260ms allow-discrete; }
  details[open]::details-content { height: auto; }
  /* The newest line is at the bottom, and older ones leave at the top. */
  .after { display: flex; align-items: center; gap: 2px; min-height: 34px; margin: 10px 0 0 -8px; font-size: 13px; color: var(--muted); }
  .note { font-size: 13px; margin-top: 8px; }
  .speed { display: flex; flex-wrap: wrap; justify-content: flex-end; column-gap: 0.4em; margin-left: auto; font-variant-numeric: tabular-nums; }
  .speed > :not(:last-child)::after { content: ','; }
  /* Like a messenger: the person in the colour of the app, the answer on a grey ground. */
  :global(:root[data-messages='bubbles']) .bubble { background: var(--action); color: var(--on-action); border-radius: 16px 16px 4px 16px; }
  :global(:root[data-messages='bubbles']) .bubble::selection { background: var(--on-action); color: var(--action); }
  :global(:root[data-messages='bubbles']) .answer > :global(.body:not(:empty)) { width: fit-content; max-width: 100%; padding: 12px 16px; background: var(--hover); border-radius: 16px 16px 16px 4px; }
  /* Like a page: questions stand as headings above their answers. */
  :global(:root[data-messages='plain']) .question { align-items: flex-start; width: 100%; max-width: 100%; margin: 28px 0 0; padding-top: 24px; border-top: 1px solid var(--line); }
  :global(:root[data-messages='plain']) .question:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
  :global(:root[data-messages='plain']) .bubble { padding: 0; background: none; border-radius: 0; font-weight: 650; }
  :global(:root[data-messages='plain']) .under { flex-direction: row-reverse; margin-left: 0; }
</style>
