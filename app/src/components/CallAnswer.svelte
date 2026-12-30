<script lang="ts">
  import { colour } from '../lib/code.ts';
  import { strings } from '../lib/strings.ts';
  import type { Tester } from '../lib/tester.svelte.ts';
  import Formatted from './Formatted.svelte';
  import SoundPlayer from './SoundPlayer.svelte';

  let { tester }: { tester: Pick<Tester, 'answer' | 'failure' | 'running'> } = $props();
  const text = strings.api;
  const answer = $derived(tester.answer);
  /** An answer in JSON is shown letter by letter as it came. */
  const isJson = (words: string) => /^\s*[{[]/.test(words);
  /** Follows the end of a growing text. */
  const follow = (box: HTMLElement) => { $effect(() => { void answer?.raw; if (tester.running) box.scrollTop = box.scrollHeight; }); };
</script>

<div class="result" role="status" aria-busy={tester.running !== null}>
  {#if tester.failure}<p class="error">{tester.failure}</p>
  {:else if answer}
    <h3 class={answer.status < 400 ? 'muted' : 'error'}><span class="hidden-label">{`${text.answer}: `}</span><span>{text.result(answer.status, answer.ms, answer.first, answer.events)}</span></h3>
    {#if answer.error}<p class="error" data-content>{answer.error}</p>{/if}
    {#if answer.thinking}<div class="read muted" data-content><Formatted source={answer.thinking} live={tester.running !== null} /></div>{/if}
    {#if answer.text}
      {#if isJson(answer.text)}<p class="read plain-text" data-content>{answer.text}</p>
      {:else}<div class="read" data-content><Formatted source={answer.text} live={tester.running !== null} /></div>{/if}
    {/if}
    {#each answer.tools as tool}<code class="read" data-content>{tool.name}({tool.input})</code>{/each}
    {#if answer.sound}<SoundPlayer src={answer.sound} />{/if}
    {#if answer.raw}<h4>{text.raw}</h4><pre class="scroll answer" data-content {@attach follow}>{#if !tester.running && answer.raw.length < 20_000 && isJson(answer.raw)}{@html colour(answer.raw, 'json')}{:else}{answer.raw}{/if}</pre>{/if}
  {:else if tester.running}<p class="muted">{text.testing}</p>{/if}
</div>

<style>
  h3 { font-size: 13px; font-weight: 400; margin: 0; }
  h4 { font-size: 13px; font-weight: 400; color: var(--muted); margin: 6px 0 -4px; }
  .result { display: grid; gap: 10px; }
  .read { --size: 15px; max-width: 75ch; overflow-wrap: anywhere; line-height: 1.6; }
  .plain-text, code.read { white-space: pre-wrap; }
  h3 span { font-variant-numeric: tabular-nums; }
  pre { margin: 0; padding: 12px 14px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; line-height: 1.55; }
  .answer { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
