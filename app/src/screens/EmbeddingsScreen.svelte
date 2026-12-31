<script lang="ts">
  import CopyButton from '../components/CopyButton.svelte';
  import Halves from '../components/Halves.svelte';
  import Shares from '../components/Shares.svelte';
  import ToolCode from '../components/ToolCode.svelte';
  import Suggest from '../components/Suggest.svelte';
  import ToolModel from '../components/ToolModel.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { linesOf } from '../lib/similarity.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.embeddings;
  const own = $derived(app.models.filter((m) => m.embeds));
  const fits = $derived(Boolean(app.model?.embeds));
  const found = $derived(fits ? app.comparison : null);
  const canUse = $derived(app.usable && fits);
  const count = $derived(linesOf(app.texts).length);

  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.isComposing) return;
    event.preventDefault();
    app.compare();
  }
  function example() {
    app.question = text.example.question;
    app.texts = text.example.texts.join('\n');
  }
</script>

<Halves busy={app.comparing} onsubmit={() => app.compare()}>
  {#snippet input()}
    <ToolModel {app} models={own} kind="embeddings" none={text.none} />
    <div>
      <label class="name" for="question">{text.question}</label>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea id="question" bind:value={app.question} rows="1" autofocus onkeydown={key}></textarea>
    </div>
    <div class="grow">
      <label class="name" for="texts">{text.texts}</label>
      <textarea id="texts" class="scroll" bind:value={app.texts} placeholder={text.each} spellcheck="false"></textarea>
    </div>
  {/snippet}
  {#snippet foot()}
    <button class="primary" disabled={!canUse || app.comparing || !app.question.trim()}>{text.compare}</button>
    {#if !app.question && !app.texts}<button type="button" class="plain" onclick={example}>{text.fill}</button>
    {:else if count}<span class="muted">{text.count(count)}</span>{/if}
  {/snippet}
  {#snippet bar()}
    <span>{text.result}</span>{#if found}<span data-content>{text.facts(found.tokens, Math.max(1, Math.round(found.ms)))}</span>{/if}
  {/snippet}
  {#snippet code()}<ToolCode {app} id="embeddings" body={{ model: app.model?.embeds ? app.model.short : own[0]?.short ?? 'all-minilm-l6-v2', input: [app.question.trim() || text.example.question, ...linesOf(app.texts).slice(0, 3)] }} />{/snippet}
  {#snippet result()}
    {#if found}
      <h1 data-content>{found.question}</h1>
      {#if found.matches.length}
        <div class="head"><h2>{text.closest}</h2><span>{text.score}</span></div>
        <Shares rows={found.matches.map(({ text: name, score }) => ({ name, value: score.toFixed(2), share: score }))} best={found.matches[0]!.text} />
      {/if}
      <div class="head"><h2>{text.numbers(found.numbers.length)}</h2><CopyButton label={text.copy} value={JSON.stringify(found.numbers)} /></div>
      <code data-content>{found.numbers.slice(0, 24).map((n) => n.toFixed(4)).join(', ')}, …</code>
    {:else}
      <p class="muted hint">{text.how}</p>{#if app.status && !own.length}<div class="some"><Suggest {app} ids={['minilm', 'embedgemma']} /></div>{/if}
    {/if}
  {/snippet}
</Halves>

<style>
  h1 { overflow-wrap: anywhere; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 32px; margin: 18px 0 2px; font-size: 13px; color: var(--muted); }
  .head :global(button) { border-color: transparent; margin-right: -8px; }
  h2 { font-size: 13px; font-weight: 400; }
  code { display: block; padding: 12px 14px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; overflow-wrap: anywhere; line-height: 1.6; }
</style>
