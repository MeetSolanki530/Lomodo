<script lang="ts">
  import ModelStart from '../components/ModelStart.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { bestOf, kinds, questionFrom, sharesOf } from '../lib/decisions.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.decisions;
  const found = $derived(app.decision);
  const shares = $derived(found ? sharesOf(found.answer, text) : []);
  const own = $derived(app.models.filter((m) => m.decides));
  const fits = $derived(Boolean(app.model?.decides));
  const canUse = $derived(app.ready && fits);
  const draft = $derived(app.deciding);
  const question = $derived(questionFrom(draft.kind, draft.question, draft.answers));
  const percent = (share: number) => `${(share * 100).toFixed(share > 0.0995 && share < 0.9995 ? 0 : 1)}%`;

  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    app.decide();
  }
</script>

<div class="about">
  <label for="state">{text.state}</label>
  <textarea id="state" class="scroll" bind:value={draft.state} placeholder={text.example} spellcheck="false"></textarea>
</div>
<section>
  <div class="view scroll"><div class="column" role="status" aria-busy={app.busyDeciding}>
    {#if fits && found}
      <h1 data-content>{found.question}</h1>
      <p class="muted" data-content>{text.facts(found.tokens, Math.max(1, Math.round(found.ms)))}</p>
      <p class="best" data-content>{bestOf(shares).name}</p>
      <ol data-content>
        {#each shares as { name, share } (name)}
          <li>
            <p>{name}</p><span class="score">{percent(share)}</span>
            <span class="bar" aria-hidden="true"><span style:width={`${share * 100}%`}></span></span>
          </li>
        {/each}
      </ol>
    {:else}
      <ModelStart {app} {text} models={own} kind="decisions" />
    {/if}
  </div></div>
  <form onsubmit={(e) => { e.preventDefault(); app.decide(); }}>
    <div class="kind" role="radiogroup" aria-label={text.kind}>
      {#each kinds as kind}<label><input type="radio" name="kind" value={kind} bind:group={draft.kind} />{text.kinds[kind]}</label>{/each}
    </div>
    {#if draft.kind !== 'noul'}<textarea bind:value={draft.answers} rows="3" aria-label={text.answers} placeholder={text.each[draft.kind]} spellcheck="false"></textarea>{/if}
    <div class="line">
      <!-- svelte-ignore a11y_autofocus -->
      <textarea bind:value={draft.question} rows="2" aria-label={text.question} placeholder={text.question} autofocus onkeydown={key}></textarea>
      <button class="primary" disabled={!canUse || app.busyDeciding || !question || !draft.state.trim()}>{text.decide}</button>
    </div>
  </form>
</section>

<style>
  .about { width: 320px; flex: none; display: flex; flex-direction: column; gap: 8px; padding: 18px 14px 18px 20px; background: var(--ground); }
  .about label { font-weight: 650; }
  textarea { padding: 10px 12px; border: 1px solid var(--line-strong); border-radius: 5px; background: var(--surface); resize: none; }
  textarea:focus-visible { outline-offset: -1px; }
  .about textarea { flex: 1; line-height: 1.6; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .view { flex: 1; }
  .column { max-width: 740px; margin: 0 auto; padding: 26px 24px; }
  h1 { overflow-wrap: anywhere; }
  h1 + p { margin-top: 6px; }
  .best { margin: 22px 0 8px; font-size: 18px; font-weight: 650; overflow-wrap: anywhere; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { display: grid; grid-template-columns: 1fr auto; gap: 6px 20px; padding: 10px 0; }
  li p { min-width: 0; overflow-wrap: anywhere; }
  .score { font-variant-numeric: tabular-nums; }
  .bar { grid-column: 1 / -1; height: 4px; background: var(--hover); }
  .bar span { display: block; height: 100%; background: var(--action); }
  form { display: flex; flex-direction: column; gap: 10px; width: 100%; max-width: 740px; margin: 0 auto; padding: 10px 24px 18px; }
  form textarea { field-sizing: content; max-height: 160px; }
  .kind { display: flex; flex-wrap: wrap; gap: 6px 20px; }
  .line { display: flex; align-items: flex-end; gap: 10px; }
  .line textarea { flex: 1; min-width: 0; min-height: 52px; font-size: 16px; }
  @media (max-width: 760px) { .about { width: 230px; padding: 14px 10px; } }
</style>
