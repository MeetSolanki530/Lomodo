<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { can, type Endpoint } from '../lib/endpoints.ts';
  import { example, languages, type Language } from '../lib/examples.ts';
  import { strings } from '../lib/strings.ts';
  import type { Tester } from '../lib/tester.svelte.ts';
  import { isOn, switchesFor, trialsFor, type Trial } from '../lib/trials.ts';
  import CallAnswer from './CallAnswer.svelte';
  import CopyButton from './CopyButton.svelte';

  /** One call of the API: its fields, a request to try, and example code. */
  let { app, tester, call, language = $bindable() }: { app: App; tester: Tester; call: Endpoint; language: Language } = $props();
  const text = strings.api;
  const code = (key: string) => (call.id === 'realtime' ? '' : example(language, call.id, app.status?.address ?? '', key, call.path.startsWith('/responses/') ? tester.idOf(call) || 'resp_id' : call.path.startsWith('/files/') ? tester.idOf(call) || 'file_id' : call.id === 'model' ? tester.idOf(call) : tester.name));
</script>

  <div class="details">
    <p>{text.calls[call.id].about}</p>
    {#if call.need && !can(call.need, app.ready ? app.model : undefined)}<p class="muted">{text.needs[call.need]}</p>{/if}
    {#if Object.keys(call.fields).length}
      <table>
        <thead><tr><th>{text.field}</th><th>{text.type}</th><th>{text.meaning}</th></tr></thead>
        <tbody data-content>
          {#each Object.entries(call.fields) as [field, type] (field)}
            {const plain = $derived(field.replace('*', ''))}
            <tr><td><code>{plain}</code></td><td class="muted">{type}{field.endsWith('*') ? `, ${text.required}` : ''}</td><td>{text.calls[call.id].fields[plain]}</td></tr>
          {/each}
        </tbody>
      </table>
    {/if}
      <div class={['sides', { alone: call.id === 'realtime' }]}>
        <div class="side">
          {#if call.path.includes(':id')}
            <label for="call-id">{text.id}</label>
            <input id="call-id" spellcheck="false" value={tester.idOf(call)} oninput={(e) => (tester.ids[call.id] = e.currentTarget.value)} />
          {:else if call.body}
            {const known = $derived(trialsFor(call.id, app.model))}
            {const switches = $derived(switchesFor(call.id, app.model))}
            {#if known.length || switches.length}
              <div class="options">
                {#if known.length > 1}<span class="pick"><label for="call-trial">{text.trial}</label><select id="call-trial" value={tester.trialOf(call)} onchange={(e) => tester.choose(call, e.currentTarget.value as Trial)}>{#each known as trial}<option value={trial}>{text.trials[trial]}</option>{/each}</select></span>{/if}
                {#each switches as what}<label><input type="checkbox" checked={isOn(call.id, what, tester.parsed(call))} onchange={(e) => tester.flip(call, what, e.currentTarget.checked)} />{text.switches[what]}</label>{/each}
              </div>
            {/if}
            <label for="call-body">{text.body}</label>
            <textarea id="call-body" spellcheck="false" value={tester.bodyOf(call)} oninput={(e) => (tester.bodies[call.id] = e.currentTarget.value)}></textarea>
            {#if ['transcription', 'upload'].includes(call.id) || ['spoken', 'recording'].includes(tester.trialOf(call) ?? '')}<p class="muted">{text.sample}</p>{/if}
          {/if}
          {#if tester.running}<button onclick={() => tester.running?.abort()}>{text.stop}</button>
          {:else}<button class="primary" disabled={!can(call.need, app.ready ? app.model : undefined) || (call.path.includes(':id') && !tester.idOf(call).trim())} onclick={() => tester.send(call)}>{text.send}</button>{/if}
        </div>
        {#if call.id !== 'realtime'}<div class="side">
          <div class="tabs">
            <fieldset><legend class="hidden-label">{text.language}</legend>
              {#each languages as option}<label><input type="radio" bind:group={language} value={option} />{option}</label>{/each}
            </fieldset>
            <CopyButton label={text.example} value={code(app.settings!.key)} />
          </div>
          <pre class="scroll" data-content>{code('YOUR_API_KEY')}</pre>
          <p class="muted">{text.withKey}</p>
        </div>{/if}
      </div>
      <CallAnswer {tester} />
  </div>

<style>
  .options { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; min-height: 34px; }
  .pick { display: flex; align-items: center; gap: 10px; }
  .alone { grid-template-columns: minmax(0, 1fr) !important; }
  .details { display: grid; gap: 14px; padding: 14px 10px 26px; }
  .details > p { max-width: 75ch; }
  table { border-collapse: collapse; width: 100%; }
  th { text-align: left; font-weight: 650; }
  :is(th, td) { padding: 6px 20px 6px 0; vertical-align: top; border-bottom: 1px solid var(--line); }
  td:first-child, td:nth-child(2) { white-space: nowrap; }
  .sides { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 28px; margin-top: 6px; }
  .side { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
  .side > :is(textarea, input, pre) { width: 100%; }
  .side input:not([type='radio']), textarea { font-family: var(--mono); font-size: 13px; line-height: 1.55; }
  textarea { flex: 1; min-height: 210px; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 5px; resize: vertical; }
  .tabs { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 24px; }
  .tabs fieldset { display: flex; flex-wrap: wrap; gap: 4px 18px; }
  pre { margin: 0; padding: 14px; background: var(--code); border-radius: 5px; overflow: auto; line-height: 1.55; }
  .side > label { font-weight: 650; }
  @media (max-width: 860px) { .sides { grid-template-columns: minmax(0, 1fr); } }
</style>
