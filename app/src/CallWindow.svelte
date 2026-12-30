<script lang="ts">
  import { onMount } from 'svelte';
  import { dress, paint } from './lib/accent.ts';
  import CallCard from './components/call/CallCard.svelte';
  import { FarCall } from './lib/call/window.svelte.ts';
  import { strings } from './lib/strings.ts';

  /** The page of the small window over other programs. It has no call of its own: the page of the app does everything. */
  const call = new FarCall();
  onMount(() => () => call.close());
  const theme = new URLSearchParams(location.search).get('theme') ?? localStorage.getItem('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  paint(localStorage.getItem('accent') ?? 'green', localStorage.getItem('tint') ?? 'normal');
  try { dress(JSON.parse(localStorage.getItem('look') ?? '{}')); } catch { dress({}); }
</script>

<svelte:head><title>{strings.talk.pop}</title></svelte:head>
<svelte:document oncontextmenu={(e) => e.preventDefault()} />
<main aria-label={strings.talk.pop} data-tauri-drag-region>
  {#if call.now}<CallCard {call} name={call.now.name} seconds={call.now.seconds} said={call.now.said} coming={call.now.coming} onmute={() => call.mute()} oninterrupt={() => call.interrupt()} onhangup={() => call.hangUp()} onback={() => call.show()} />{/if}
</main>

<style>
  /* Everything but the buttons moves the window. */
  main :global(*) { pointer-events: none; }
  main :global(:is(button, button *)) { pointer-events: auto; }
  main { height: 100%; display: grid; align-content: center; gap: 10px; padding: 10px; background: var(--ground); user-select: none; overflow: hidden; }
</style>
