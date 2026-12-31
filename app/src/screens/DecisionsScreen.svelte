<script lang="ts">
  import Halves from '../components/Halves.svelte';
  import Shares from '../components/Shares.svelte';
  import ToolCode from '../components/ToolCode.svelte';
  import Suggest from '../components/Suggest.svelte';
  import ToolModel from '../components/ToolModel.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { bestOf, kinds, questionFrom, sharesOf } from '../lib/decisions.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.decisions;
  const own = $derived(app.models.filter((m) => m.decides));
  const fits = $derived(Boolean(app.model?.decides));
  const found = $derived(fits ? app.decision : null);
  const shares = $derived(found ? sharesOf(found.answer, text) : []);
  const best = $derived(found ? bestOf(shares).name : '');
  const canUse = $derived(app.usable && fits);
  const draft = $derived(app.deciding);
  const question = $derived(questionFrom(draft.kind, draft.question, draft.answers));
  const percent = (share: number) => `${(share * 100).toFixed(share > 0.0995 && share < 0.9995 ? 0 : 1)}%`;

  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.isComposing) return;
    event.preventDefault();
    app.decide();
  }
  function example() {
    const { state, questions } = text.example;
    app.deciding = { ...draft, state, ...questions[draft.kind] };
  }
</script>

<Halves busy={app.busyDeciding} onsubmit={() => app.decide()}>
  {#snippet input()}
    <ToolModel {app} models={own} kind="decisions" none={text.none} />
    <div class="kind">
      <span class="segments" role="radiogroup" aria-label={text.kind}>
        {#each kinds as kind}<button type="button" class="plain" role="radio" aria-checked={draft.kind === kind} onclick={() => (draft.kind = kind)}>{text.kinds[kind]}</button>{/each}
      </span>
    </div>
    <div>
      <label class="name" for="question">{text.question}</label>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea id="question" bind:value={draft.question} rows="1" autofocus onkeydown={key}></textarea>
    </div>
    {#if draft.kind !== 'noul'}
      <div>
        <label class="name" for="answers">{text.answers}</label>
        <textarea id="answers" class="scroll" bind:value={draft.answers} rows="3" placeholder={text.each[draft.kind]} spellcheck="false"></textarea>
      </div>
    {/if}
    <div class="grow">
      <label class="name" for="state">{text.state}</label>
      <textarea id="state" class="scroll" bind:value={draft.state} placeholder={text.each.state} spellcheck="false"></textarea>
    </div>
  {/snippet}
  {#snippet foot()}
    <button class="primary" disabled={!canUse || app.busyDeciding || !question || !draft.state.trim()}>{text.decide}</button>
    {#if !draft.state && !draft.question && !draft.answers}<button type="button" class="plain" onclick={example}>{text.fill}</button>{/if}
  {/snippet}
  {#snippet bar()}
    <span>{text.result}</span>{#if found}<span data-content>{text.facts(found.tokens, Math.max(1, Math.round(found.ms)))}</span>{/if}
  {/snippet}
  {#snippet code()}<ToolCode {app} id="decide" body={{ model: app.model?.decides ? app.model.short : own[0]?.short ?? 'd1', state: draft.state.trim() || text.example.state, questions: { it: question ?? questionFrom(draft.kind, text.example.questions[draft.kind].question, text.example.questions[draft.kind].answers) } }} />{/snippet}
  {#snippet result()}
    {#if found}
      <h1 data-content>{found.question}</h1>
      <p class="best" data-content>{best}</p>
      <Shares rows={shares.map(({ name, share }) => ({ name, value: percent(share), share }))} {best} />
    {:else}
      <p class="muted hint">{text.how}</p>{#if app.status && !own.length}<div class="some"><Suggest {app} ids={['decide']} /></div>{/if}
    {/if}
  {/snippet}
</Halves>

<style>
  h1 { font-size: 15px; font-weight: 400; color: var(--muted); overflow-wrap: anywhere; }
  .best { margin: 6px 0 14px; font-size: 28px; font-weight: 650; line-height: 1.25; overflow-wrap: anywhere; }
  .kind { display: flex; padding: 10px 20px; }
  /* In a narrow column the words of a choice go to a second line. */
  .kind .segments { max-width: 100%; }
  .kind button { min-width: 0; white-space: normal; }
</style>
