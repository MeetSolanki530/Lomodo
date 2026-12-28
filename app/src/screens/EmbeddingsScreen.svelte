<script lang="ts">
  import ModelStart from '../components/ModelStart.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.embeddings;
  const found = $derived(app.comparison);
  const own = $derived(app.models.filter((m) => m.embeds));
  const fits = $derived(Boolean(app.model?.embeds));
  const canUse = $derived(app.ready && fits);
  let copied = $state(false);

  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    app.compare();
  }
  async function copy() {
    await navigator.clipboard.writeText(JSON.stringify(found!.numbers));
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="texts">
  <label for="texts">{text.texts}</label>
  <textarea id="texts" class="scroll" bind:value={app.texts} placeholder={text.each} spellcheck="false"></textarea>
</div>
<section>
  <div class="view scroll"><div class="column" role="status" aria-busy={app.comparing}>
    {#if fits && found}
      <h1 data-content>{found.question}</h1>
      <p class="muted" data-content>{text.facts(found.matches.length + 1, found.tokens, Math.max(1, Math.round(found.ms)))}</p>
      {#if found.matches.length}
        <div class="head"><h2>{text.closest}</h2><span class="muted">{text.score}</span></div>
        <ol data-content>
          {#each found.matches as match (match.text)}
            <li>
              <p>{match.text}</p><span class="score">{match.score.toFixed(2)}</span>
              <span class="bar" aria-hidden="true"><span style:width={`${Math.max(0, match.score) * 100}%`}></span></span>
            </li>
          {/each}
        </ol>
      {/if}
      <div class="head"><h2>{text.numbers(found.numbers.length)}</h2><button onclick={copy}>{copied ? text.copied : text.copy}</button></div>
      <code data-content>{found.numbers.slice(0, 24).map((n) => n.toFixed(4)).join(', ')}, …</code>
    {:else}
      <ModelStart {app} {text} models={own} kind="embeddings" />
    {/if}
  </div></div>
  <form onsubmit={(e) => { e.preventDefault(); app.compare(); }}>
    <!-- svelte-ignore a11y_autofocus -->
    <textarea bind:value={app.question} rows="2" aria-label={text.question} placeholder={text.question} autofocus onkeydown={key}></textarea>
    <button class="primary" disabled={!canUse || app.comparing || !app.question.trim()}>{text.compare}</button>
  </form>
</section>

<style>
  .texts { width: 320px; flex: none; display: flex; flex-direction: column; gap: 8px; padding: 18px 14px 18px 20px; background: var(--ground); }
  .texts label, h2 { font-weight: 650; }
  textarea { padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--surface); resize: none; }
  textarea:focus-visible { outline-offset: -1px; }
  .texts textarea { flex: 1; line-height: 1.6; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .view { flex: 1; }
  .column { max-width: 740px; margin: 0 auto; padding: 26px 24px; }
  h1 { overflow-wrap: anywhere; }
  h1 + p { margin-top: 6px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 32px; margin: 24px 0 6px; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 1fr auto; gap: 6px 20px; padding: 10px 0; }
  li p { min-width: 0; overflow-wrap: anywhere; }
  .score { font-variant-numeric: tabular-nums; }
  .bar { grid-column: 1 / -1; height: 4px; background: var(--hover); }
  .bar span { display: block; height: 100%; background: var(--action); }
  code { display: block; padding: 12px 14px; background: var(--code); border-radius: 5px; overflow-wrap: anywhere; line-height: 1.6; }
  form { display: flex; align-items: flex-end; gap: 10px; width: 100%; max-width: 740px; margin: 0 auto; padding: 10px 24px 18px; }
  form textarea { flex: 1; min-width: 0; field-sizing: content; min-height: 52px; max-height: 160px; font-size: 16px; }
  @media (max-width: 760px) { .texts { width: 230px; padding: 14px 10px; } }
</style>
