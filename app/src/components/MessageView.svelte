<script lang="ts">
  import { untrack } from 'svelte';
  import type { Character, Complaint, Message } from '../lib/backend/types.ts';
  import Face from './Face.svelte';
  import ChatStep from './ChatStep.svelte';
  import MadeFile from './MadeFile.svelte';
  import Rate from './Rate.svelte';
  import { seconds, sentAt } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  interface Props { message: Message; live?: boolean; last?: boolean; canSpeak?: boolean; speaking?: boolean; onretry: () => void; onspeak: () => void; waiting?: string;
    /** Something was said after the answer to this question. */ later?: boolean; canAsk?: boolean; onask: (words: string, apart: boolean) => void; onbranch: () => void;
    /** Shows when it was sent. */ times?: boolean; /** Who answers. */ character?: Character | null; /** Letters of a file that is being written. */ writing?: number; onrate?: (good: boolean | null, why?: { reasons: Complaint[]; note: string; all: boolean }) => void; onsave?: (file: { name: string; text: string }) => Promise<string | null>;
    /** The part of a long result that is read now. */ partly?: { part: number; of: number } | null; /** Whether a tool may run, and with its name for the whole chat. */ onallow?: (yes: boolean, key?: string) => void }
  let { message, live = false, last = false, canSpeak = false, speaking = false, onretry, onspeak, waiting, later = false, canAsk = false, onask, onbranch, times = false, character = null, writing = 0, onrate, onsave, partly = null, onallow }: Props = $props();
  const text = strings.chat;
  let copied = $state(false);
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

  /** Thoughts pass by in a low panel, until a person opens it. */
  const thinks = $derived(live && !message.text && !message.error && !message.steps?.some((s) => s.state === 'asks'));
  /** Not the text itself, or each new word would start the clock again. */
  const ticks = $derived(thinks && Boolean(message.thinking));
  let whole = $state(false);
  /** While it passes by, one flowing text, because lists and headings would tear a low panel apart. */
  const flowing = $derived((message.thinking ?? '').replace(/[*`#]+|^\s*[-+]\s+/gm, '').replace(/\s+/g, ' ').trim());
  /** The panel follows the newest words, unless a person scrolled up to read. */
  let panel = $state<HTMLElement>();
  let follows = true;
  $effect(() => {
    void message.thinking;
    void whole;
    if (thinks && panel && follows) panel.scrollTop = panel.scrollHeight;
  });
  let reached = 0;
  function scrolled() {
    const { scrollTop: at, scrollHeight, clientHeight } = panel!;
    // The first small step up is still near the end.
    if (at < reached - 1) follows = false; else if (scrollHeight - at - clientHeight < 24) follows = true;
    reached = at;
  }
  /** Seconds of thinking so far, without the time in which a tool works or asks. */
  let passed = $state(0);
  $effect(() => {
    if (!ticks) return;
    const began = Date.now() - untrack(() => passed) * 1000;
    const timer = setInterval(() => (passed = Math.floor((Date.now() - began) / 1000)), 1000);
    return () => clearInterval(timer);
  });
  function unfold(event: Event) {
    if (!thinks) return;
    event.preventDefault();
    whole = !whole;
    follows = true;
  }

  /** The answer in the order in which it came: words, a tool, and the words after it. */
  const order = $derived.by(() => {
    let from = 0;
    const parts = (message.steps ?? []).map((step) => { const words = message.text.slice(from, Math.max(from, step.at ?? 0)); from += words.length; return { step, words }; });
    return { parts, rest: message.text.slice(from) };
  });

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
    {#if message.skills?.length}<p class="muted used"><Icon name="skills" />{strings.skills.used(message.skills)}</p>{/if}
    {#if message.thinking}
      <details open={thinks || whole} class={{ thinks, passes: thinks && !whole }}>
        <summary onclick={unfold}>{#if thinks}<Mark size={20} does="thinks" />{:else}<Icon name="right" />{/if}<span>{message.thinkingMs === undefined ? text.thinking : text.thought(seconds(message.thinkingMs))}</span>{#if thinks && passed}<span class="time">{text.thinkingFor(passed)}</span>{/if}{#if thinks}<span class="all">{whole ? text.thinkingLess : text.thinkingAll}<Icon name="down" /></span>{/if}</summary>
        <div class="thought scroll" bind:this={panel} onwheel={(e) => { if (e.deltaY < 0) follows = false; }} onscroll={scrolled}>{#if thinks && !whole}<p>{flowing}</p>{:else}<Formatted source={message.thinking} {live} />{/if}</div>
      </details>
    {:else if live && !message.text && !message.steps?.some((s) => s.state === 'asks' || s.state === 'runs') && !partly}<p class="muted waits"><Mark size={20} does="thinks" />{waiting ?? text.reading}</p>{/if}
    {#each order.parts as { step, words: said }, i}
      {#if said.trim()}<Formatted source={said} />{/if}
      {#if step.tool !== 'create_file'}<ChatStep {step} {onallow} partly={live && i === message.steps!.length - 1 ? partly : null} />
      {:else}<details class="step">
        <summary><Icon name="right" /><span>{text.usedTool(step.tool, seconds(step.ms))}</span></summary>
        <div class="call"><p>{text.toolSent}</p><pre class="scroll">{step.input}</pre><p class={{ error: !step.file }}>{step.file ? text.toolMade(step.file.name, step.file.lines) : text.toolFailed}</p></div>
      </details>{/if}
    {/each}
    <Formatted source={order.rest} {live} />
    {#each message.made ?? [] as file}<MadeFile {file} onsave={onsave!} />{/each}
    {#if writing}<p class="muted waits" role="status"><Mark size={20} does="thinks" />{text.writingFile(writing)}</p>{/if}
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
  .bubble { padding: 10px 16px; background: var(--hover); border-radius: 8px; font-size: calc(16px * var(--scale, 1)); line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  img { display: block; max-width: 100%; max-height: 180px; border: 1px solid var(--line); border-radius: 4px; }
  .answer { min-width: 0; padding-top: 16px; }
  .played { position: relative; margin-top: 12px; padding-top: 5px; padding-left: 46px; }
  .of { position: absolute; top: 0; left: 0; }
  .used { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; padding: 4px 0; }
  .used :global(svg) { width: 16px; height: 16px; }
  .given { max-width: 100%; margin: 0; }
  .given summary { padding: 5px 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; color: var(--text); font-size: 13px; }
  .given[open] summary :global(svg) { transform: none; }
  .given pre { max-height: 260px; margin: 6px 0 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); }
  details { margin-bottom: 12px; color: var(--muted); }
  summary { display: flex; align-items: center; gap: 8px; width: fit-content; padding: 4px 0; list-style: none; cursor: pointer; }
  summary :global(svg) { transition: transform 120ms; }
  details[open]:not(.thinks) summary :global(svg) { transform: rotate(90deg); }
  .call { display: grid; gap: 6px; padding: 2px 0 4px 24px; font-size: 13px; }
  .call pre { max-height: 260px; margin: 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); }
  .time { font-variant-numeric: tabular-nums; }
  .waits { display: flex; align-items: center; gap: 10px; min-height: 28px; }
  /* It folds up smoothly once the answer begins. */
  details { interpolate-size: allow-keywords; }
  details::details-content { height: 0; overflow: clip; transition: height 260ms ease, content-visibility 260ms allow-discrete; }
  details[open]::details-content { height: auto; }
  /* The newest line is at the bottom, and older ones leave at the top. */
  .passes .thought { max-height: 104px; mask-image: linear-gradient(transparent, #000 34px); }
  .passes .thought p { margin: 0; padding-top: 14px; }
  .all { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; color: var(--action); }
  summary .all :global(svg) { transition: none; }
  details:not(.passes) .all :global(svg) { transform: rotate(180deg); }
  .thought { max-height: min(420px, 50vh); --size: 15px; padding: 2px 0 4px 24px; }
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
