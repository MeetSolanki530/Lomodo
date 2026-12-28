<script lang="ts">
  import type { Message } from '../lib/backend/types.ts';
  import { seconds } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  interface Props { message: Message; live?: boolean; last?: boolean; canSpeak?: boolean; speaking?: boolean; onretry: () => void; onspeak: () => void }
  let { message, live = false, last = false, canSpeak = false, speaking = false, onretry, onspeak }: Props = $props();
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
    {#if message.text}<p>{message.text}</p>{/if}
  </div>
{:else}
  <div class="answer" data-content>
    {#if message.thinking}
      <details open={live && !message.text}>
        <summary>{message.thinkingMs === undefined ? text.thinking : text.thought(seconds(message.thinkingMs))}</summary>
        <div class="thought"><Formatted source={message.thinking} {live} /></div>
      </details>
    {:else if live && !message.text}<p class="muted">{text.reading}</p>{/if}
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
        {#if message.stats}<span class="speed">{text.speed(message.stats.perSecond.toFixed(1))}</span><span class="count">{text.tokens(message.stats.tokens)}</span>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .question { width: fit-content; max-width: 80%; margin: 28px 0 0 auto; padding: 10px 14px; background: var(--selected); border-radius: 10px 10px 2px 10px; }
  .question:first-child { margin-top: 0; }
  .question p { font-size: 16px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  img { display: block; max-width: 100%; max-height: 220px; border-radius: 4px; margin: 2px 0 8px; }
  img:last-child { margin-bottom: 2px; }
  .sound + :is(p, .sound) { margin-top: 10px; }
  .answer { min-width: 0; margin-right: 8%; padding-top: 18px; }
  details { margin-bottom: 10px; color: var(--muted); }
  summary { cursor: pointer; width: fit-content; }
  .thought { --text: 15px; padding: 10px 14px; margin-top: 6px; background: var(--ground); border-radius: 5px; }
  .after { display: flex; align-items: center; gap: 6px; min-height: 32px; margin: 6px 0 0 -8px; font-size: 13px; color: var(--muted); }
  .note { font-size: 13px; margin-top: 8px; }
  .speed { margin-left: 8px; }
  .speed, .count { font-variant-numeric: tabular-nums; }
</style>
