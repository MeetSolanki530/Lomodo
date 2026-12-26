<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Endpoint } from '../lib/backend/types.ts';
  import { example, languages, paths, type Language } from '../lib/examples.ts';
  import Icon from '../components/Icon.svelte';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.api;
  const s = $derived(app.settings);
  const base = $derived(`${app.status?.address}/v1`);
  const command = $derived(app.model ? `lomodo serve ${app.model.short}` : 'lomodo serve');
  let show = $state(false);
  let asking = $state(false);
  let portError = $state(false);
  let copied = $state('');
  let language = $state<Language>('Python');
  let endpoint = $state<Endpoint>('chat');
  const endpoints = $derived<Endpoint[]>(app.model?.embeds ? ['embeddings', 'models'] : app.model?.transcribes ? ['transcription', 'models'] : ['chat', 'responses', 'models', ...(app.model?.audioOut ? ['speech' as const] : []), ...(app.model?.audioIn ? ['transcription' as const] : [])]);
  $effect(() => { if (!endpoints.includes(endpoint)) endpoint = endpoints[0]!; });
  let answer = $state('');
  let failure = $state('');
  let testing = $state(false);

  const code = (key: string) => example(language, endpoint, base, key, app.model?.short ?? app.models[0]?.short ?? 'model-name');
  $effect(() => { void endpoint; answer = failure = ''; });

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

  async function test() {
    testing = true;
    answer = failure = '';
    try {
      const asked = endpoint;
      const text = await app.backend.tryApi(asked);
      if (asked === endpoint) answer = text;
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      testing = false;
    }
  }
</script>

{#snippet copier(what: string, name: string, value: string)}
  <button class="icon" aria-label={`${copied === what ? text.copied : text.copy}: ${name}`} title={copied === what ? text.copied : text.copy} onclick={() => copy(what, value)}><Icon name={copied === what ? 'check' : 'copy'} /></button>
{/snippet}

{#if s}
  <div class="scroll"><div class="page">
    <section>
      <h1>{text.title}</h1>
      <p class="muted">{app.ready ? text.works : text.off}</p>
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
      <div class="field short">
        <label for="port">{text.port}</label>
        <input id="port" inputmode="numeric" value={s.port} aria-invalid={portError} aria-describedby="port-error" onchange={(e) => port(e.currentTarget.value)} />
        <span id="port-error" class="error">{portError ? text.portError : ''}</span>
      </div>
      <div class="field">
        <label for="serve">{text.serve}</label>
        <div><input id="serve" readonly value={command} />{@render copier('serve', text.serve, command)}</div>
      </div>
      <label><input type="checkbox" checked={s.network} onchange={(e) => app.change({ network: e.currentTarget.checked })} />{text.network}</label>
    </section>

    <section class="try">
      <fieldset class="endpoints">
        <legend>{text.endpoint}</legend>
        {#each endpoints as name}
          <label><input type="radio" bind:group={endpoint} value={name} disabled={testing} /><span>{text[name]}</span><code data-content>{name === 'models' ? 'GET' : 'POST'} /v1{paths[name]}</code></label>
        {/each}
      </fieldset>
      <fieldset class="languages">
        <legend class="hidden-label">{text.language}</legend>
        {#each languages as name}<label><input type="radio" bind:group={language} value={name} />{name}</label>{/each}
      </fieldset>
      <pre data-content>{code('YOUR_API_KEY')}</pre>
      <div class="buttons">
        <button class="primary" disabled={!app.ready || testing} onclick={test}>{text.test}</button>
        <button onclick={() => copy('example', code(s.key))}>{copied === 'example' ? text.copied : text.copyExample}</button>
      </div>
      <div role="status">
        {#if failure}<p class="error">{failure}</p>
        {:else if answer}<h2>{text.answer}</h2><p class="answer" data-content>{answer}</p>
        {:else if testing}<p class="muted">{text.testing}</p>{/if}
      </div>
    </section>
  </div></div>
{/if}

<style>
  .scroll { flex: 1; }
  .page { max-width: 1160px; margin: 0 auto; padding: 16px 0; display: grid; grid-template-columns: minmax(300px, 420px) minmax(0, 1fr); align-content: start; }
  section { padding: 24px 32px; display: grid; gap: 18px; align-content: start; }
  h1 + p { margin-top: -10px; }
  .field { display: grid; gap: 5px; }
  .field > label { font-weight: 650; }
  .field > div { display: flex; gap: 8px; align-items: center; }
  .field input { flex: 1; min-width: 0; font-family: var(--mono); font-size: 13px !important; }
  .short input { width: 96px; }
  .under { margin-left: -14px; gap: 0 !important; }
  .ask { flex-wrap: wrap; }
  .ask p { width: 100%; }
  legend { font-weight: 650; padding: 0 0 6px; }
  .endpoints label { padding: 6px 10px; margin: 0 -10px; border-radius: 5px; }
  .endpoints label:hover { background: var(--ground); }
  .endpoints label:has(:checked) { background: var(--selected); }
  .endpoints code { margin-left: auto; color: var(--muted); }
  .languages { display: flex; flex-wrap: wrap; gap: 4px 18px; }
  .answer { white-space: pre-wrap; overflow-wrap: anywhere; }
  pre { margin: 0; padding: 16px; background: var(--code); border-radius: 5px; overflow-x: auto; line-height: 1.55; }
  .buttons { display: flex; gap: 8px; }
  @media (max-width: 860px) { .page { grid-template-columns: minmax(0, 1fr); } }
</style>
