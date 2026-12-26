<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { can, groups, type EndpointId } from '../lib/endpoints.ts';
  import type { Language } from '../lib/examples.ts';
  import ApiCall from '../components/ApiCall.svelte';
  import CopyButton from '../components/CopyButton.svelte';
  import Icon from '../components/Icon.svelte';
  import { strings } from '../lib/strings.ts';
  import { Tester } from '../lib/tester.svelte.ts';

  let { app }: { app: App } = $props();
  const text = strings.api;
  // svelte-ignore state_referenced_locally
  const tester = new Tester(app);
  onDestroy(() => tester.close());
  const s = $derived(app.settings);
  const base = $derived(`${app.status?.address ?? ''}/v1`);
  const command = $derived(app.model ? `lomodo serve ${app.model.short}` : 'lomodo serve');
  let show = $state(false);
  let asking = $state(false);
  let portError = $state(false);
  let language = $state<Language>('Python');
  let chosen = $state<EndpointId | 'errors' | '' | null>(null);
  /** Starts with a call that the loaded model can answer. */
  const opened = $derived(chosen ?? groups.flatMap((g) => g.endpoints).find((c) => c.need && can(c.need, app.model))?.id ?? 'chat');

  function open(id: EndpointId | 'errors') {
    chosen = opened === id ? '' : id;
    tester.close();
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
</script>

{#if s}
  <div class="scroll"><div class="page">
    <h1>{text.title}</h1>
    <p class="muted">{app.ready ? text.works : s.autoLoad && app.models.length ? text.offAuto : text.off}</p>
    <section class="connect">
      <div class="field">
        <label for="address">{text.address}</label>
        <div><input id="address" readonly value={base} /><CopyButton label={text.address} value={base} /></div>
      </div>
      <div class="field">
        <label for="key">{text.key}</label>
        <div>
          <input id="key" readonly type={show ? 'text' : 'password'} value={s.key} />
          <CopyButton label={text.key} value={s.key} />
        </div>
        {#if asking}
          <div class="ask"><p>{text.sure}</p><button class="danger" onclick={generate}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></div>
        {:else}
          <div class="under"><button class="plain" onclick={() => (show = !show)}>{show ? text.hide : text.show}</button><button class="plain" onclick={() => (asking = true)}>{text.generate}</button></div>
        {/if}
      </div>
      <div class="field">
        <label for="serve">{text.serve}</label>
        <div><input id="serve" readonly value={command} /><CopyButton label={text.serve} value={command} /></div>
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
            {#if opened === call.id}<ApiCall {app} {tester} {call} bind:language />{/if}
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
  .connect { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 32px; margin-top: 22px; }
  .field { display: grid; gap: 5px; align-content: start; }
  .field > label { font-weight: 650; }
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
  td { padding: 6px 20px 6px 0; vertical-align: top; border-bottom: 1px solid var(--line); }
  td:first-child, td:nth-child(2) { white-space: nowrap; }
  @media (max-width: 860px) { .connect { grid-template-columns: minmax(0, 1fr); } .page { padding: 20px; } .call span:not(.first) { display: none; } }
</style>
