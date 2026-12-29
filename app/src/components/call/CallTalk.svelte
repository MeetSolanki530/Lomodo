<script lang="ts">
  import type { Call } from '../../lib/call/call.svelte.ts';
  import { heardOf } from '../../lib/call/view.ts';
  import { strings } from '../../lib/strings.ts';
  import Waves from './Waves.svelte';

  /** What was said so far. Follows the talk, unless the reader has scrolled up. */
  let { call }: { call: Call } = $props();
  const text = strings.talk;
  let log = $state<HTMLElement>();
  let follow = true;
  $effect(() => {
    void [call.turns.length, call.turns.at(-1)?.heard];
    if (follow) log?.scrollTo({ top: log.scrollHeight });
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<ol class="scroll" role="log" tabindex="0" aria-label={text.transcript} data-content bind:this={log} onscroll={() => (follow = log!.scrollHeight - log!.scrollTop - log!.clientHeight < 40)}>
  {#each call.turns as turn (turn.id)}
    <li class={turn.who}>
      {#if turn.who === 'you' && turn.text}<p class="typed">{turn.text}</p>
      {:else if turn.who === 'you'}
        <span class="hidden-label">{text.you(turn.seconds.toFixed(1))}</span><Waves loud={turn.loud ?? []} /><span class="muted length" aria-hidden="true">{text.length(turn.seconds.toFixed(1))}</span>
      {:else}
        {const { said, coming } = $derived(heardOf(turn))}
        <p>{said}<span class="coming">{coming}</span></p>
        <p class="facts muted">{#if turn.wait}<span>{text.wait(turn.wait)}</span>{/if}{#if turn.end}<span>{text.end[turn.end]}</span>{/if}</p>
      {/if}
    </li>
  {/each}
</ol>

<style>
  ol { flex: 1; min-height: 0; margin: 0; padding: 16px 20px; list-style: none; display: flex; flex-direction: column; gap: 14px; }
  /* Short talks stand at the bottom, where the eyes are. */
  li:first-child { margin-top: auto; }
  li { overflow-wrap: anywhere; }
  .you { align-self: flex-end; display: flex; align-items: center; gap: 10px; max-width: 90%; }
  .typed { padding: 7px 12px; background: var(--hover); border-radius: 8px; }
  .length, .facts { font-size: 13px; font-variant-numeric: tabular-nums; }
  .model p { white-space: pre-wrap; }
  .coming { color: var(--muted); }
  .facts { display: flex; gap: 14px; }
</style>
