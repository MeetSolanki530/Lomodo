<script lang="ts">
  import { onDestroy } from 'svelte';
  import ApiCall from '../components/ApiCall.svelte';
  import ApiConnection from '../components/ApiConnection.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { can, groups, type EndpointId } from '../lib/endpoints.ts';
  import type { Language } from '../lib/examples.ts';
  import { strings } from '../lib/strings.ts';
  import { Tester } from '../lib/tester.svelte.ts';

  let { app }: { app: App } = $props();
  const text = strings.api;
  // svelte-ignore state_referenced_locally
  const tester = new Tester(app);
  onDestroy(() => tester.close());
  const calls = groups.flatMap((group) => group.endpoints);
  let language = $state<Language>('Python');
  let chosen = $state<EndpointId | 'errors' | null>(null);
  /** Starts with a call that the loaded model can answer. */
  const opened = $derived(chosen ?? calls.find((c) => c.need && can(c.need, app.model))?.id ?? 'chat');
  const call = $derived(calls.find((c) => c.id === opened));

  function open(id: EndpointId | 'errors') {
    if (opened !== id) tester.close();
    chosen = id;
  }
</script>

{#if app.settings}
  <div class="api">
    <ApiConnection {app} />
    {#if !app.usable}<p class="muted state">{app.settings.autoLoad && app.models.length ? text.offAuto : text.off}</p>{/if}
    <div class="work">
      <section class="list scroll" aria-label={text.list}>
        {#each groups as group (group.id)}
          <h2>{text.groups[group.id]}</h2>
          {#each group.endpoints as one (one.id)}
            {const able = $derived(can(one.need, app.model))}
            <button class={['plain', 'call', { unable: !able }]} title={able ? undefined : text.needs[one.need!]} aria-current={opened === one.id ? 'true' : undefined} onclick={() => open(one.id)}>
              <code class={['method', one.method]} data-content>{one.method === 'DELETE' ? 'DEL' : one.method}</code> <span>{text.calls[one.id].name}</span>
            </button>
          {/each}
        {/each}
        <h2>{text.problems}</h2>
        <button class="plain call" aria-current={opened === 'errors' ? 'true' : undefined} onclick={() => open('errors')}><span>{text.codes}</span></button>
      </section>
      {#if call}{#key call.id}<ApiCall {app} {tester} {call} bind:language />{/key}
      {:else}
        <section class="errors scroll">
          <p>{text.errorForm}</p>
          <table><tbody data-content>{#each text.errors as [status, codeName, meaning] (codeName)}<tr><td>{status}</td><td><code>{codeName}</code></td><td>{meaning}</td></tr>{/each}</tbody></table>
        </section>
      {/if}
    </div>
  </div>
{/if}

<style>
  .api { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .state { padding: 8px 16px; border-bottom: 1px solid var(--line); }
  .work { flex: 1; min-height: 0; display: flex; }
  .list { flex: none; width: 212px; padding: 4px 4px 16px; border-right: 1px solid var(--line); }
  h2 { padding: 12px 10px 4px; font-size: 13px; font-weight: 400; color: var(--muted); }
  .call { display: flex; align-items: baseline; gap: 8px; width: 100%; min-height: 28px; padding: 3px 10px; border: 0; text-align: left; }
  .call[aria-current], .call[aria-current]:hover { background: var(--selected); }
  .call code { flex: none; width: 34px; font-size: 12px; }
  .call span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .unable span { color: var(--muted); }
  .call:focus-visible { outline-offset: -2px; }
  .errors { flex: 1; padding: 20px 24px; }
  .errors p { max-width: 75ch; margin-bottom: 14px; }
  table { border-collapse: collapse; width: 100%; max-width: 900px; }
  td { padding: 8px 20px 8px 0; vertical-align: top; border-bottom: 1px solid var(--line); }
  td:first-child { font-variant-numeric: tabular-nums; }
  @media (max-width: 1000px) { .list { width: 172px; } }
</style>
