<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { colour } from '../lib/code.ts';
  import { type Endpoint, can } from '../lib/endpoints.ts';
  import { example, languages, liveExample, type Body, type Language } from '../lib/examples.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import type { Tester } from '../lib/tester.svelte.ts';
  import { isOn, switchesFor, trialsFor, type Trial } from '../lib/trials.ts';
  import CallAnswer from './CallAnswer.svelte';
  import CopyButton from './CopyButton.svelte';
  import Install from './Install.svelte';

  /** One call of the API: the request to try on the left, and its code, fields or answer on the right. */
  let { app, tester, call, language = $bindable() }: { app: App; tester: Tester; call: Endpoint; language: Language } = $props();
  const text = strings.api;
  type Side = 'code' | 'fields' | 'answer';
  /** Nothing to write. The left side then shows the request as it goes out. */
  const bare = $derived(!call.body);
  const sides: Side[] = ['code', 'fields', 'answer'];
  let chosen = $state<Side | null>(null);
  const side = $derived(chosen ?? 'code');
  /** What is good to know, but too long for the line at the top. */
  const more = $derived((text.calls[call.id] as { more?: string }).more);
  const byId = $derived(call.path.includes(':id'));
  const model = $derived(tester.modelFor(call));
  const known = $derived(trialsFor(call.id, model ?? app.model));
  const switches = $derived(switchesFor(call.id, model ?? app.model));
  const picks = $derived(tester.picksOf(call));
  const draws = $derived(call.need === 'draws' ? tester.drawsFor(call) : null);
  const able = $derived(!call.need || (call.need === 'draws' ? draws !== null : model !== null));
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
  /** The address around the id. */
  const [before, after] = $derived(call.path.split(':id') as [string, string | undefined]);
  /** Why it cannot be sent, or what goes along. */
  const hint = $derived(!able ? text.needs[call.need!] : model && model !== app.model && call.need ? text.loads(model.name) : draws && draws.id !== app.drawing.loaded?.id ? text.loads(draws.name) : call.id === 'makeSkill' ? text.sampleSkill : call.id === 'editImage' && request?.image === 'data:image/png;base64,PICTURE' ? text.samplePicture : sample ? text.sample : '');
  const code = (key: string) => (!request ? '' : call.id === 'realtime' ? liveExample(language, app.status?.address ?? '', key, model?.short ?? 'model-name', request) : example(language, call.id, app.status?.address ?? '', key, id, request));

  /** To the models that can do it: those on this PC to load one, or the search when there is none. */
  function help() {
    const need = call.need!;
    if (need === 'draws') return app.visit('images');
    if (app.models.some((m) => can(need, m))) app.visit('downloads');
    else app.findModels(({ chats: 'chat', embeds: 'embeddings', decides: 'decisions', speaks: 'voices', talks: 'omni', hears: 'speech' } as const)[need]);
  }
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
  <div class="above">{@render languageBar()}</div>
  {#if call.id === 'realtime' && language === 'curl'}<p class="muted">{text.noCurl}</p>
  {:else}<Install code={code('')} {language} />
  <pre data-content>{@html colour(code('YOUR_API_KEY'), { Python: 'python', JavaScript: 'javascript', curl: 'bash' }[language])}</pre>{/if}
  <p class="muted small">{call.body ? text.same : ''} {text.withKey}</p>
  {#if more}<p class="muted small">{more}</p>{/if}
{/snippet}

<section class="call">
  <div class="title">
    <h1 class="hidden-label" data-content>{call.method} /v1{call.path}</h1>
    <!-- The same row for every call: the address, the id where one is needed, and the button that sends. -->
    <div class="row">
      <div class="address" data-content><span class={['method', call.method]}>{call.method}</span><span class="path">/v1{before}{#if byId}<b>{id}</b>{after}{/if}</span></div>
      {#if byId}<input id="call-id" aria-label={text.id} placeholder={id} spellcheck="false" value={tester.idOf(call)} oninput={(e) => (tester.ids[call.id] = e.currentTarget.value)} onkeydown={(e) => { if (e.key === 'Enter') send(); }} />{/if}
      {#if tester.running}<button class="send" onclick={() => tester.running?.abort()}>{text.stop}</button>
      {:else}<button class="send primary" disabled={!ready} title={able && byId && !ready ? text.needsId : call.body ? text.keys : undefined} onclick={send}>{text.send}</button>{/if}
    </div>
    <p class="muted"><span>{text.calls[call.id].about}</span>{#if hint}{#if able}<span class="hint">{hint}</span>{:else}<button class="hint link" onclick={help}>{hint}</button>{/if}{/if}</p>
  </div>

  <div class="halves">
    <div class="half" {@attach edge('api-request', { share: true })}>
      <!-- For every call at the same place and height, so that nothing jumps from one to the next. -->
      <div class="bar">
          {#if known.length > 1}<select aria-label={text.trial} value={tester.trialOf(call)} onchange={(e) => tester.choose(call, e.currentTarget.value as Trial)}>{#each known as trial}<option value={trial}>{text.trials[trial]}</option>{/each}</select>{/if}
          {#each picks as { field, options } (field)}
            {const value = $derived(String(tester.parsed(call)[field] ?? ''))}
            <select class="pick" aria-label={text.picks[field as keyof typeof text.picks][0]} {value} onchange={(e) => tester.pick(call, field, e.currentTarget.value)}>
              <option value="">{text.picks[field as keyof typeof text.picks][1]}</option>
              {#each options as [code, name] (code)}<option value={code}>{name}</option>{/each}
              {#if value && !options.some(([code]) => code === value)}<option {value}>{value}</option>{/if}
            </select>
          {/each}
          {#each switches as what}<label><input type="checkbox" checked={isOn(call.id, what, tester.parsed(call))} onchange={(e) => tester.flip(call, what, e.currentTarget.checked)} />{text.switches[what]}</label>{/each}
          {#if known.length < 2 && !switches.length && !picks.length}<span class="muted">{text.body}</span>{/if}
      </div>
      {#if bare}<div class="scroll wire"><p class="muted">{text.noBody}</p><pre data-content>Authorization: Bearer YOUR_API_KEY</pre></div>
      {:else}
        <textarea class="scroll" aria-label={text.body} spellcheck="false" value={tester.bodyOf(call)} oninput={(e) => (tester.bodies[call.id] = e.currentTarget.value)} onkeydown={key}></textarea>
      {/if}
    </div>

    <div class="half">
      <div class="bar">
        <div class="tabs" role="tablist" aria-label={text.about} tabindex="-1" onkeydown={move}>
          {#each sides as one}<button class="plain" role="tab" id={`tab-${one}`} aria-controls="side" aria-selected={side === one} tabindex={side === one ? 0 : -1} onclick={() => (chosen = one)}>{text.sides[one]}</button>{/each}
        </div>
      </div>
      <div class="scroll content" id="side" role="tabpanel" aria-labelledby={`tab-${side}`}>
        {#if side === 'code' && !request}<p class="muted">{text.broken}</p>
        {:else if side === 'code'}{@render program()}
        {:else if side === 'fields'}
          {#if !Object.keys(call.fields).length}<p class="muted">{text.noFields}</p>{/if}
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
  .call { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; container-type: inline-size; }
  .title { flex: none; height: 84px; padding: 12px 16px 0; }
  .row { display: flex; gap: 8px; }
  .address { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 12px; background: var(--ground); border: 1px solid var(--line); border-radius: 4px; font: 600 14px var(--mono); }
  .path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .path b { color: var(--action); }
  /* Half of the row, because a real id is long. */
  #call-id { flex: 1; min-width: 100px; height: 36px; font: 13px var(--mono); }
  .send { flex: none; width: 84px; min-height: 36px; }
  .title p { display: flex; gap: 16px; margin-top: 7px; font-size: 13px; }
  .title p span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .link { min-height: 0; padding: 0; border: 0; background: none; font-size: 13px; color: var(--action) !important; text-decoration: underline; text-underline-offset: 3px; overflow: hidden; text-overflow: ellipsis; }
  .hint { flex: none; max-width: 60%; margin-left: auto; color: var(--text); }
  .halves { flex: 1; min-height: 0; display: flex; border-top: 1px solid var(--line); }
  .half { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .half ~ .half { border-left: 1px solid var(--line); }
  .bar { flex: none; display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 10px 0 16px; overflow-x: auto; scrollbar-width: none; white-space: nowrap; font-size: 14px; border-bottom: 1px solid var(--line); }
  .languages { flex-wrap: wrap; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 4px; width: 100%; font-size: 13px; }
  .above { margin-bottom: 10px; }
  .bar select { flex: 0 1 auto; min-width: 110px; }
  /* Three of them share the line. */
  .bar select.pick:nth-last-of-type(n + 3), .bar select.pick:nth-last-of-type(n + 3) ~ select.pick { flex: 1 1 0; min-width: 84px; text-overflow: ellipsis; }
  .bar label { flex: none; }
  .languages > :global(.icon) { border-color: transparent; }
  .languages button { min-height: 24px; padding: 0 6px; font-size: 12px; }
  textarea { flex: 1; min-height: 120px; width: 100%; padding: 10px 16px; border: 0; background: none; resize: none; font: 13px/1.6 var(--mono); }
  textarea:focus-visible { outline-offset: -2px; }
  .tabs { display: flex; margin: 0 0 0 -8px; }
  .tabs button { position: relative; padding: 0 8px; border: 0; color: var(--muted); }
  .tabs [aria-selected='true'] { color: var(--text); font-weight: 600; }
  .tabs [aria-selected='true']::after { content: ''; position: absolute; inset: auto 8px 0; height: 2px; background: var(--action); }
  .content { flex: 1; padding: 10px 16px 20px; }
  pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  .wire { flex: 1; display: grid; align-content: start; gap: 8px; padding: 14px 16px; font-size: 13px; }
  .small { margin-top: 12px; font-size: 13px; }
  dl { margin: -8px 0 0; }
  dl > div { padding: 10px 0; }
  dl > div + div { border-top: 1px solid var(--line); }
  dt span { margin-left: 6px; font-size: 13px; }
  dd { margin: 3px 0 0; }
  /* Too narrow for two halves: one below the other, always with the same heights. */
  @container (max-width: 640px) {
    .title { height: 146px; }
    .row { flex-wrap: wrap; }
    .address { flex: 1 0 100%; }
    #call-id { flex: 1 1 100px; }
    .send { margin-left: auto; }
    .title p { flex-direction: column; gap: 0; }
    .hint { max-width: none; margin-left: 0; }
    .halves { flex-direction: column; overflow-y: auto; }
    .half { flex: 1 0 210px; }
    .half ~ .half { border-left: 0; border-top: 1px solid var(--line); }
    textarea { min-height: 0; }
  }
</style>
