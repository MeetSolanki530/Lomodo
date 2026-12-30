<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { colour } from '../lib/code.ts';
  import type { Endpoint } from '../lib/endpoints.ts';
  import { example, languages, type Body, type Language } from '../lib/examples.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import type { Tester } from '../lib/tester.svelte.ts';
  import { isOn, switchesFor, trialsFor, type Trial } from '../lib/trials.ts';
  import CallAnswer from './CallAnswer.svelte';
  import CopyButton from './CopyButton.svelte';

  /** One call of the API: the request to try on the left, and its code, fields or answer on the right. */
  let { app, tester, call, language = $bindable() }: { app: App; tester: Tester; call: Endpoint; language: Language } = $props();
  const text = strings.api;
  type Side = 'code' | 'fields' | 'answer';
  /** Nothing to write, so the code takes the left side, and the answer has the right one for itself. */
  const bare = $derived(!call.body);
  const sides = $derived<Side[]>(bare ? ['answer', ...(Object.keys(call.fields).length ? ['fields' as const] : [])] : [...(call.id === 'realtime' ? [] : ['code' as const]), ...(Object.keys(call.fields).length ? ['fields' as const] : []), 'answer']);
  let chosen = $state<Side | null>(null);
  const side = $derived(chosen && sides.includes(chosen) ? chosen : sides[0]!);
  const byId = $derived(call.path.includes(':id'));
  const model = $derived(tester.modelFor(call));
  const known = $derived(trialsFor(call.id, model ?? app.model));
  const switches = $derived(switchesFor(call.id, model ?? app.model));
  const able = $derived(!call.need || model !== null);
  const ready = $derived(able && (!byId || tester.idOf(call).trim() !== ''));
  const sample = $derived(['transcription', 'upload'].includes(call.id) || ['spoken', 'recording'].includes(tester.trialOf(call) ?? ''));
  /** The request as it stands on the left. Null while its JSON is not complete. */
  const request = $derived.by(() => {
    if (!call.body) return {};
    try {
      const body: unknown = JSON.parse(tester.bodyOf(call));
      return body && typeof body === 'object' && !Array.isArray(body) ? (body as Body) : null;
    } catch { return null; }
  });
  const id = $derived(tester.idOf(call).trim() || (call.path.startsWith('/files/') ? 'file_id' : call.path.startsWith('/skills/') ? 'skill-name' : call.path.startsWith('/runs/') ? 'run_id' : call.path.startsWith('/agents/') ? 'agent-name' : call.path.startsWith('/characters/') ? 'character-name' : 'resp_id'));
  const code = (key: string) => (call.id === 'realtime' || !request ? '' : example(language, call.id, app.status?.address ?? '', key, id, request));

  function send() {
    if (!ready || tester.running) return;
    chosen = 'answer';
    void tester.send(call);
  }
  function key(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !event.ctrlKey) return;
    event.preventDefault();
    send();
  }
  /** The arrows move between the tabs. */
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    chosen = sides[(sides.indexOf(side) + step + sides.length) % sides.length]!;
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`#tab-${chosen}`)?.focus();
  }
</script>

{#snippet languageBar()}
  <span class="languages">
    <span class="segments" role="radiogroup" aria-label={text.language}>
      {#each languages as option}<button class="plain" role="radio" aria-checked={language === option} data-content onclick={() => (language = option)}>{option}</button>{/each}
    </span>
    {#if request}<CopyButton label={text.example} value={code(app.settings!.key)} />{/if}
  </span>
{/snippet}
{#snippet program()}
  <pre data-content>{@html colour(code('YOUR_API_KEY'), { Python: 'python', JavaScript: 'javascript', curl: 'bash' }[language])}</pre>
  <p class="muted small">{call.body ? text.same : ''} {text.withKey}</p>
{/snippet}

<section class="call">
  <div class="title">
    <h1 data-content><span class={['method', call.method]}>{call.method}</span> /v1{call.path}</h1>
    <p class="muted">{text.calls[call.id].about}</p>
  </div>

  <div class="halves">
    <div class="half" {@attach edge('api-request', { share: true })}>
      {#if known.length > 1 || switches.length}
        <div class="bar">
          {#if known.length > 1}<select aria-label={text.trial} value={tester.trialOf(call)} onchange={(e) => tester.choose(call, e.currentTarget.value as Trial)}>{#each known as trial}<option value={trial}>{text.trials[trial]}</option>{/each}</select>{/if}
          {#each switches as what}<label><input type="checkbox" checked={isOn(call.id, what, tester.parsed(call))} onchange={(e) => tester.flip(call, what, e.currentTarget.checked)} />{text.switches[what]}</label>{/each}
        </div>
      {/if}
      {#if byId}
        <div class="id"><label for="call-id">{text.id}</label><input id="call-id" spellcheck="false" value={tester.idOf(call)} oninput={(e) => (tester.ids[call.id] = e.currentTarget.value)} onkeydown={(e) => { if (e.key === 'Enter') send(); }} /></div>
      {/if}
      {#if bare}<div class="bar">{@render languageBar()}</div><div class="scroll content">{@render program()}</div>
      {:else}
        <textarea class="scroll" aria-label={text.body} spellcheck="false" value={tester.bodyOf(call)} oninput={(e) => (tester.bodies[call.id] = e.currentTarget.value)} onkeydown={key}></textarea>
      {/if}
      <div class="foot">
        {#if tester.running}<button onclick={() => tester.running?.abort()}>{text.stop}</button>
        {:else}<button class="primary" disabled={!ready} title={call.body ? text.keys : undefined} onclick={send}>{text.send}</button>{/if}
        {#if !able}<span class="muted">{text.needs[call.need!]}</span>{:else if model && model !== app.model && call.need}<span class="muted">{text.loads(model.name)}</span>{:else if call.id === 'makeSkill'}<span class="muted">{text.sampleSkill}</span>{:else if sample}<span class="muted">{text.sample}</span>{/if}
      </div>
    </div>

    <div class="half">
      <div class="bar">
        <div class="tabs" role="tablist" aria-label={text.about} tabindex="-1" onkeydown={move}>
          {#each sides as one}<button class="plain" role="tab" id={`tab-${one}`} aria-controls="side" aria-selected={side === one} tabindex={side === one ? 0 : -1} onclick={() => (chosen = one)}>{text.sides[one]}</button>{/each}
        </div>
        {#if side === 'code'}{@render languageBar()}{/if}
      </div>
      <div class="scroll content" id="side" role="tabpanel" aria-labelledby={`tab-${side}`}>
        {#if side === 'code' && !request}<p class="muted">{text.broken}</p>
        {:else if side === 'code'}{@render program()}
        {:else if side === 'fields'}
          <dl data-content>
            {#each Object.entries(call.fields) as [field, type] (field)}
              {const plain = $derived(field.replace('*', ''))}
              <div><dt><code>{plain}</code> <span class="muted">{type}{field.endsWith('*') ? `, ${text.required}` : ''}</span></dt><dd>{text.calls[call.id].fields[plain]}</dd></div>
            {/each}
          </dl>
        {:else if !tester.answer && !tester.running && !tester.failure}<p class="muted">{text.before}</p>{/if}
        <div hidden={side !== 'answer'}><CallAnswer {tester} /></div>
      </div>
    </div>
  </div>
</section>

<style>
  .call { flex: 1; min-width: 0; display: flex; flex-direction: column; container-type: inline-size; }
  .title { flex: none; padding: 10px 16px 9px; }
  h1 { font: 600 16px/1.4 var(--mono); overflow-wrap: anywhere; }
  h1 span { margin-right: 4px; }
  .title p { margin-top: 1px; max-width: 100ch; font-size: 14px; }
  .halves { flex: 1; min-height: 0; display: flex; border-top: 1px solid var(--line); }
  .half { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .half ~ .half { border-left: 1px solid var(--line); }
  .bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; min-height: 40px; padding: 3px 10px 3px 16px; border-bottom: 1px solid var(--line); }
  .languages { flex-wrap: wrap; min-width: 0; display: flex; align-items: center; gap: 4px; margin-left: auto; font-size: 13px; }
  .languages > :global(.icon) { border-color: transparent; }
  .languages button { min-height: 24px; padding: 0 6px; font-size: 12px; }
  textarea { flex: 1; min-height: 120px; width: 100%; padding: 10px 16px; border: 0; background: none; resize: none; font: 13px/1.6 var(--mono); }
  textarea:focus-visible { outline-offset: -2px; }
  .id { flex: 0 0 auto; display: grid; gap: 6px; align-content: start; padding: 16px 20px; }
  .id input { font-family: var(--mono); font-size: 13px; }
  .foot { flex: none; display: flex; align-items: center; gap: 14px; min-height: 46px; padding: 6px 16px; border-top: 1px solid var(--line); font-size: 13px; }
  .foot button { min-width: 84px; font-size: 15px; }
  .tabs { display: flex; margin: 0 0 0 -8px; }
  .tabs button { position: relative; padding: 0 8px; border: 0; color: var(--muted); }
  .tabs [aria-selected='true'] { color: var(--text); font-weight: 600; }
  .tabs [aria-selected='true']::after { content: ''; position: absolute; inset: auto 8px 0; height: 2px; background: var(--action); }
  .content { flex: 1; padding: 10px 16px 20px; }
  pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  .small { margin-top: 14px; font-size: 13px; }
  dl { margin: -8px 0 0; }
  dl > div { padding: 10px 0; }
  dl > div + div { border-top: 1px solid var(--line); }
  dt span { margin-left: 6px; font-size: 13px; }
  dd { margin: 3px 0 0; }
  /* Too narrow for two halves: one below the other, and the page scrolls. */
  @container (max-width: 640px) {
    .halves { display: block; overflow-y: auto; }
    .half ~ .half { border-left: 0; border-top: 1px solid var(--line); }
    textarea { min-height: 210px; }
  }
</style>
