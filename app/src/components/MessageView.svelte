<script lang="ts">
  import type { Message } from '../lib/backend/types.ts';
  import { seconds } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  interface Props { message: Message; live?: boolean; last?: boolean; canSpeak?: boolean; speaking?: boolean; onretry: () => void; onspeak: () => void; waiting?: string }
  let { message, live = false, last = false, canSpeak = false, speaking = false, onretry, onspeak, waiting }: Props = $props();
  const text = strings.chat;
  let copied = $state(false);

  async function copy() {
    await navigator.clipboard.writeText(message.text);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

{#if message.role === 'user'}
  <div class="question" data-content>
    {#each message.images ?? [] as image}<img src={image} alt={text.attached} />{/each}
    {#each message.audio ?? [] as sound}<div class="sound"><SoundPlayer src={sound} /></div>{/each}
    {#if message.text}<p class="bubble">{message.text}</p>{/if}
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
        {#if message.end === 'stopped'}<span>{text.stopped}</span>{/if}
        {#if message.stats}<span class="speed"><span>{text.speed(message.stats.perSecond.toFixed(1))}</span>, <span>{text.tokens(message.stats.tokens)}</span></span>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .question { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; width: fit-content; max-width: 80%; margin: 32px 0 0 auto; }
  .question:first-child { margin-top: 0; }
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
