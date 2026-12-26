<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { ApiAnswer } from '../lib/backend/types.ts';
  import { can, groups, type Endpoint, type EndpointId } from '../lib/endpoints.ts';
  import { example, languages, type Language } from '../lib/examples.ts';
  import Icon from '../components/Icon.svelte';
  import SoundPlayer from '../components/SoundPlayer.svelte';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.api;
  const s = $derived(app.settings);
  const address = $derived(app.status?.address ?? '');
  const base = $derived(`${address}/v1`);
  const name = $derived(app.model?.short ?? app.models[0]?.short ?? 'model-name');
  const command = $derived(app.model ? `lomodo serve ${app.model.short}` : 'lomodo serve');
  let show = $state(false);
  let asking = $state(false);
  let portError = $state(false);
  let copied = $state('');
  let language = $state<Language>('Python');
  let chosen = $state<EndpointId | 'errors' | '' | null>(null);
  /** Starts with a call that the loaded model can answer. */
  const opened = $derived(chosen ?? groups.flatMap((g) => g.endpoints).find((c) => c.need && can(c.need, app.model))?.id ?? 'chat');
  /** What the reader changed, for each call. */
  let bodies = $state<Partial<Record<EndpointId, string>>>({});
  let ids = $state<Partial<Record<EndpointId, string>>>({});
  let lastResponse = $state('');
  let answer = $state<ApiAnswer | null>(null);
  let failure = $state('');
  let testing = $state(false);

  const bodyOf = (call: Endpoint) => bodies[call.id] ?? (call.body ? JSON.stringify(call.body(name), null, 2) : '');
  const idOf = (call: Endpoint) => ids[call.id] ?? (call.id === 'model' ? name : lastResponse);
  const code = (call: Endpoint, key: string) => (call.id === 'realtime' ? '' : example(language, call.id, address, key, call.path.startsWith('/responses/') ? idOf(call) || 'resp_id' : call.id === 'model' ? idOf(call) : name));

  function open(id: EndpointId | 'errors') {
    chosen = opened === id ? '' : id;
    answer = null;
    failure = '';
  }

  async function copy(what: string, value: string) {
    await navigator.clipboard.writeText(value);
    copied = what;
    setTimeout(() => { if (copied === what) copied = ''; }, 1500);
  }

  function port(value: string) {
    const number = Number(value);
    portError = !Number.isInteger(number) || number < 1024 || number > 65535;
    if (!portError) app.change({ port: number });
  }

  async function generate() {
    asking = false;
    await app.attempt(async () => app.change({ key: await app.backend.newKey() }));
  }

  async function send(call: Endpoint) {
    testing = true;
    answer = null;
    failure = '';
    try {
      const got = await app.backend.tryApi({ method: call.method, path: `/v1${call.path.replace(':id', encodeURIComponent(idOf(call).trim()))}`, body: call.body && bodyOf(call) });
      if (call.id === 'responses' && got.status === 200) lastResponse = /"id":\s*"(resp_[\w-]+)"/.exec(got.text)?.[1] ?? lastResponse;
      if (opened === call.id) answer = got;
    } catch (error) {
      if (opened === call.id) failure = error instanceof Error ? error.message : String(error);
    } finally {
      testing = false;
    }
  }
</script>

{#snippet copier(what: string, label: string, value: string)}
  <button class="icon" aria-label={`${copied === what ? text.copied : text.copy}: ${label}`} title={copied === what ? text.copied : text.copy} onclick={() => copy(what, value)}><Icon name={copied === what ? 'check' : 'copy'} /></button>
{/snippet}

{#snippet details(call: Endpoint)}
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
    {#if call.id !== 'realtime'}
      <div class="sides">
        <div class="side">
          {#if call.path.includes(':id')}
            <label for="call-id">{text.id}</label>
            <input id="call-id" spellcheck="false" value={idOf(call)} oninput={(e) => (ids[call.id] = e.currentTarget.value)} />
          {:else if call.body}
            <label for="call-body">{text.body}</label>
            <textarea id="call-body" spellcheck="false" value={bodyOf(call)} oninput={(e) => (bodies[call.id] = e.currentTarget.value)}></textarea>
            {#if call.id === 'transcription'}<p class="muted">{text.sample}</p>{/if}
          {/if}
          <button class="primary" disabled={testing || !can(call.need, app.ready ? app.model : undefined) || (call.path.includes(':id') && !idOf(call).trim())} onclick={() => send(call)}>{text.send}</button>
        </div>
        <div class="side">
          <div class="tabs">
            <fieldset><legend class="hidden-label">{text.language}</legend>
              {#each languages as option}<label><input type="radio" bind:group={language} value={option} />{option}</label>{/each}
            </fieldset>
            {@render copier('example', text.example, code(call, s!.key))}
          </div>
          <pre class="scroll" data-content>{code(call, 'YOUR_API_KEY')}</pre>
          <p class="muted">{text.withKey}</p>
        </div>
      </div>
      <div role="status">
        {#if failure}<p class="error">{failure}</p>
        {:else if answer}
          <h3>{text.answer} <span class={answer.status < 400 ? 'muted' : 'error'}>{text.result(answer.status, answer.ms)}</span></h3>
          {#if answer.sound}<SoundPlayer src={answer.sound} />{:else}<pre class="scroll answer" data-content>{answer.text}</pre>{/if}
        {:else if testing}<p class="muted">{text.testing}</p>{/if}
      </div>
    {/if}
  </div>
{/snippet}

{#if s}
  <div class="scroll"><div class="page">
    <h1>{text.title}</h1>
    <p class="muted">{app.ready ? text.works : text.off}</p>
    <section class="connect">
      <div class="field">
        <label for="address">{text.address}</label>
        <div><input id="address" readonly value={base} />{@render copier('address', text.address, base)}</div>
      </div>
      <div class="field">
        <label for="key">{text.key}</label>
        <div>
          <input id="key" readonly type={show ? 'text' : 'password'} value={s.key} />
          {@render copier('key', text.key, s.key)}
        </div>
        {#if asking}
          <div class="ask"><p>{text.sure}</p><button class="danger" onclick={generate}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></div>
        {:else}
          <div class="under"><button class="plain" onclick={() => (show = !show)}>{show ? text.hide : text.show}</button><button class="plain" onclick={() => (asking = true)}>{text.generate}</button></div>
        {/if}
      </div>
      <div class="field">
        <label for="serve">{text.serve}</label>
        <div><input id="serve" readonly value={command} />{@render copier('serve', text.serve, command)}</div>
      </div>
      <div class="field">
        <label for="port">{text.port}</label>
        <div><input id="port" class="number" inputmode="numeric" value={s.port} aria-invalid={portError} aria-describedby="port-error" onchange={(e) => port(e.currentTarget.value)} />
          <label class="network"><input type="checkbox" checked={s.network} onchange={(e) => app.change({ network: e.currentTarget.checked })} />{text.network}</label></div>
        <span id="port-error" class="error">{portError ? text.portError : ''}</span>
      </div>
    </section>

    {#each groups as group (group.id)}
      <h2>{text.groups[group.id]}</h2>
      <ul>
        {#each group.endpoints as call (call.id)}
          <li>
            <button class="plain call" aria-expanded={opened === call.id} onclick={() => open(call.id)}>
              <code class={call.method.toLowerCase()} data-content>{call.method}</code><code class="path" data-content>/v1{call.path}</code><span>{text.calls[call.id].name}</span><Icon name={opened === call.id ? 'down' : 'right'} />
            </button>
            {#if opened === call.id}{@render details(call)}{/if}
          </li>
        {/each}
      </ul>
    {/each}
    <h2>{text.problems}</h2>
    <ul><li>
      <button class="plain call" aria-expanded={opened === 'errors'} onclick={() => open('errors')}><span class="first">{text.codes}</span><Icon name={opened === 'errors' ? 'down' : 'right'} /></button>
      {#if opened === 'errors'}<div class="details">
        <p>{text.errorForm}</p>
        <table><tbody data-content>{#each text.errors as [status, codeName, meaning] (codeName)}<tr><td>{status}</td><td><code>{codeName}</code></td><td>{meaning}</td></tr>{/each}</tbody></table>
      </div>{/if}
    </li></ul>
  </div></div>
{/if}

<style>
  .scroll { flex: 1; }
  .page { max-width: 1040px; margin: 0 auto; padding: 28px 32px 48px; }
  h1 + p { margin-top: 6px; }
  h2 { font-size: 18px; margin: 30px 0 8px; }
  h3 { font-size: 15px; font-weight: 650; margin-bottom: 8px; }
  h3 span { font-weight: 400; margin-left: 8px; font-variant-numeric: tabular-nums; }
  .connect { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 32px; margin-top: 22px; }
  .field { display: grid; gap: 5px; align-content: start; }
  .field > label, .side > label { font-weight: 650; }
  .field > div { display: flex; gap: 8px; align-items: center; }
  .field input:not([type='checkbox']) { flex: 1; min-width: 0; font-family: var(--mono); font-size: 13px; }
  .field input.number { flex: none; width: 84px; margin-right: 8px; }
  .network { min-width: 0; }
  .under { margin-left: -14px; gap: 0 !important; }
  .ask { flex-wrap: wrap; }
  .ask p { width: 100%; }
  ul { list-style: none; margin: 0; padding: 0; border-bottom: 1px solid var(--line); }
  li { border-top: 1px solid var(--line); }
  .call { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 44px; padding: 6px 10px; border-radius: 0; text-align: left; }
  .call:focus-visible { outline-offset: -2px; }
  .call[aria-expanded='true'] { background: var(--ground); }
  .call > code:first-child { width: 56px; flex: none; font-weight: 700; }
  .call .path { flex: 1; min-width: 0; overflow-wrap: anywhere; white-space: normal; }
  .call .first { flex: 1; }
  .call span { color: var(--muted); }
  .post { color: var(--action); }
  .delete { color: var(--danger); }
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
  .answer { max-height: 360px; white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (max-width: 860px) { .sides, .connect { grid-template-columns: minmax(0, 1fr); } .page { padding: 20px; } .call span:not(.first) { display: none; } }
</style>
