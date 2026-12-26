<script module lang="ts">
  /** Only one sound plays at a time. */
  let playing: HTMLAudioElement | null = null;
</script>

<script lang="ts">
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  // Our own controls, because each browser draws <audio controls> differently.
  let { src }: { src: string } = $props();
  const text = strings.sound;
  let audio: HTMLAudioElement;
  let paused = $state(true);
  let time = $state(0);
  let duration = $state(0);
  let broken = $state(false);
  const length = $derived(Number.isFinite(duration) ? duration : 0);

  // A very short sound is not "0:00" long.
  const total = $derived(clock(length && Math.max(1, length)));

  async function toggle() {
    if (!paused) return audio.pause();
    if (playing !== audio) playing?.pause();
    playing = audio;
    await audio.play().catch((error) => { if (error.name !== 'AbortError') broken = true; });
  }
</script>

<div class="player" role="group" aria-label={text.name}>
  <audio bind:this={audio} {src} preload="metadata" bind:paused bind:currentTime={time} bind:duration onerror={() => (broken = true)}></audio>
  <button type="button" class="primary icon" aria-label={paused ? text.play : text.pause} title={paused ? text.play : text.pause} disabled={broken} onclick={toggle}><Icon name={paused ? 'play' : 'pause'} /></button>
  {#if broken}<span class="error" role="status">{text.broken}</span>
  {:else}
    <span class="seek">
      <span class="done" style:width={`${length ? Math.min(100, (time / length) * 100) : 0}%`}></span>
      <input type="range" min="0" max={length || 1} step="0.01" value={time} aria-label={text.position} aria-valuetext={text.at(clock(time), total)} disabled={!length} oninput={(e) => (time = Number(e.currentTarget.value))} />
    </span>
    <span class="time">{clock(time)} / {total}</span>
  {/if}
</div>

<style>
  .player { display: flex; align-items: center; gap: 12px; width: 280px; max-width: 100%; }
  button { flex: none; }
  .seek { position: relative; flex: 1; min-width: 60px; height: 24px; }
  .seek::before, .done { content: ''; position: absolute; left: 0; top: 10px; height: 4px; border-radius: 2px; background: var(--line-strong); }
  .seek::before { width: 100%; opacity: 0.45; }
  .done { background: var(--action); }
  .time { flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
</style>
