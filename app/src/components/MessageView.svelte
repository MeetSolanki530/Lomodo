<script lang="ts">
  import type { Message } from '../lib/backend/types.ts';
  import { seconds } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  interface Props { message: Message; live?: boolean; last?: boolean; canSpeak?: boolean; speaking?: boolean; onretry: () => void; onspeak: () => void; waiting?: string;
    /** Something was said after the answer to this question. */ later?: boolean; canAsk?: boolean; onask: (words: string, apart: boolean) => void; onbranch: () => void }
  let { message, live = false, last = false, canSpeak = false, speaking = false, onretry, onspeak, waiting, later = false, canAsk = false, onask, onbranch }: Props = $props();
  const text = strings.chat;
  let copied = $state(false);
  /** The question while it is being changed. */
  let words = $state<string | null>(null);
  const empty = $derived(!words?.trim() && !message.images?.length && !message.audio?.length);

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
      {#if canAsk}<button class="plain icon change" aria-label={text.edit} title={text.edit} onclick={() => (words = message.text)}><Icon name="edit" /></button>{/if}
    {/if}
  </div>
{:else}
  <div class="answer" data-content>
    {#if message.thinking}
      <details open={live && !message.text}>
        <summary><Icon name="right" />{message.thinkingMs === undefined ? text.thinking : text.thought(seconds(message.thinkingMs))}</summary>
        <div class="thought"><Formatted source={message.thinking} {live} /></div>
      </details>
    {:else if live && !message.text}<p class="muted">{waiting ?? text.reading}</p>{/if}
    <Formatted source={message.text} {live} />
    {#if message.error}<p class="error" role="alert">{message.error}</p>{/if}
    {#if message.shortened && !live}<p class="muted note">{text.shortened}</p>{/if}
    {#if message.end === 'full'}<p class="muted note">{text.full}</p>{/if}
    {#if !live || message.stats}
      <div class="after">
        {#if message.text && !live}<button class="plain icon" aria-label={copied ? text.copied : text.copy} title={copied ? text.copied : text.copy} onclick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>{/if}
        {#if canSpeak && message.text && !live}<button class="plain icon" aria-label={speaking ? text.silence : text.speak} title={speaking ? text.silence : text.speak} aria-pressed={speaking} onclick={onspeak}><Icon name={speaking ? 'square' : 'speaker'} /></button>{/if}
        {#if last && !live}<button class="plain icon" aria-label={text.retry} title={text.retry} onclick={onretry}><Icon name="retry" /></button>{/if}
        {#if message.text && canAsk}<button class="plain icon" aria-label={text.branch} title={text.branch} onclick={onbranch}><Icon name="branch" /></button>{/if}
        {#if message.end === 'stopped'}<span>{text.stopped}</span>{/if}
        {#if message.stats}<span class="speed"><span>{text.speed(message.stats.perSecond.toFixed(1))}</span>, <span>{text.tokens(message.stats.tokens)}</span></span>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .question { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; width: fit-content; max-width: 80%; margin: 32px 0 0 auto; }
  .question:first-child { margin-top: 0; }
  .question.editing { width: 100%; }
  .change { margin: -4px 0 -10px; color: var(--muted); }
  @media (hover: hover) { .change { opacity: 0; } .question:hover .change, .change:focus-visible { opacity: 1; } }
  form { display: grid; gap: 10px; width: 100%; padding: 14px 16px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--surface); }
  form:focus-within { border-color: var(--action); }
  textarea { width: 100%; padding: 0; border: 0; background: none; resize: none; outline: none; field-sizing: content; max-height: 300px; font-size: 16px; line-height: 1.5; }
  form p { font-size: 13px; }
  .choices { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .bubble { padding: 10px 16px; background: var(--hover); border-radius: 8px; font-size: 16px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  img { display: block; max-width: 100%; max-height: 180px; border-radius: 4px; }
  .answer { min-width: 0; padding-top: 16px; }
  details { margin-bottom: 12px; color: var(--muted); }
  summary { display: flex; align-items: center; gap: 8px; width: fit-content; padding: 4px 0; list-style: none; cursor: pointer; }
  summary :global(svg) { transition: transform 120ms; }
  details[open] summary :global(svg) { transform: rotate(90deg); }
  .thought { --text: 15px; padding: 2px 0 4px 24px; }
  .after { display: flex; align-items: center; gap: 2px; min-height: 34px; margin: 10px 0 0 -8px; font-size: 13px; color: var(--muted); }
  .note { font-size: 13px; margin-top: 8px; }
  .speed { margin-left: auto; font-variant-numeric: tabular-nums; }
</style>
