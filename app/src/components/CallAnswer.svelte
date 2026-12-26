<script lang="ts">
  import { strings } from '../lib/strings.ts';
  import type { Tester } from '../lib/tester.svelte.ts';
  import SoundPlayer from './SoundPlayer.svelte';

  let { tester }: { tester: Tester } = $props();
  const text = strings.api;
  const answer = $derived(tester.answer);
  /** Follows the end of a growing text. */
  const follow = (box: HTMLElement) => { $effect(() => { void answer?.raw; if (tester.running) box.scrollTop = box.scrollHeight; }); };
</script>

<div class="result" role="status" aria-busy={tester.running !== null}>
  {#if tester.failure}<p class="error">{tester.failure}</p>
  {:else if answer}
    <h3>{text.answer} <span class={answer.status < 400 ? 'muted' : 'error'}>{text.result(answer.status, answer.ms, answer.first, answer.events)}</span></h3>
    {#if answer.error}<p class="error" data-content>{answer.error}</p>{/if}
    {#if answer.thinking}<p class="read muted" data-content>{answer.thinking}</p>{/if}
    {#if answer.text}<p class="read" data-content>{answer.text}</p>{/if}
    {#each answer.tools as tool}<code class="read" data-content>{tool.name}({tool.input})</code>{/each}
    {#if answer.sound}<SoundPlayer src={answer.sound} />{/if}
    {#if answer.raw}<h4>{text.raw}</h4><pre class="scroll answer" data-content {@attach follow}>{answer.raw}</pre>{/if}
  {:else if tester.running}<p class="muted">{text.testing}</p>{/if}
</div>

<style>
  h3 { font-size: 15px; font-weight: 650; margin: 0; }
  h4 { font-size: 13px; font-weight: 400; color: var(--muted); margin: 6px 0 -4px; }
  .result { display: grid; gap: 10px; }
  .read { max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  h3 span { font-weight: 400; margin-left: 8px; font-variant-numeric: tabular-nums; }
  pre { margin: 0; padding: 14px; background: var(--code); border-radius: 5px; overflow: auto; line-height: 1.55; }
  .answer { max-height: 360px; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
