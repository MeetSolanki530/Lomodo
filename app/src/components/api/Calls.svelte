<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { App } from '../../lib/app.svelte.ts';
  import { type EndpointId, can, groups } from '../../lib/endpoints.ts';
  import type { Language } from '../../lib/examples.ts';
  import { strings } from '../../lib/strings.ts';
  import { Tester } from '../../lib/tester.svelte.ts';
  import ApiCall from '../ApiCall.svelte';

  /** Every call of the API with its address, its fields, and a request to change and send. */
  let { app, language = $bindable() }: { app: App; language: Language } = $props();
  const text = strings.api;
  // svelte-ignore state_referenced_locally
  const tester = new Tester(app);
  onDestroy(() => tester.close());
  const calls = groups.flatMap((group) => group.endpoints);
  let chosen = $state<EndpointId | 'errors' | null>(null);
  /** Starts with a call that the loaded model can answer. */
  const opened = $derived(chosen ?? calls.find((c) => c.need && can(c.need, app.model))?.id ?? 'chat');
  let wanted = $state('');
  const call = $derived(calls.find((c) => c.id === opened));
  const shown = $derived(groups.map((g) => ({ ...g, endpoints: g.endpoints.filter((e) => `${e.method} ${e.path} ${e.path.replace(/\W+/g, ' ')} ${text.calls[e.id].name} ${text.groups[g.id]}`.toLowerCase().includes(wanted.trim().toLowerCase())) })).filter((g) => g.endpoints.length));
  function open(id: EndpointId | 'errors') {
    if (opened !== id) tester.close();
    chosen = id;
  }
</script>

<section class="list" aria-label={text.list}>
  <div class="search"><input type="search" aria-label={text.play.search} placeholder={text.play.search} bind:value={wanted} /></div>
  <div class="scroll all">
    {#each shown as group (group.id)}
      <h2>{text.groups[group.id]}</h2>
      {#each group.endpoints as one (one.id)}
        {const able = $derived(!one.need || tester.modelFor(one) !== null)}
        <button class={['plain', 'call', { unable: !able }]} title={able ? undefined : text.needs[one.need!]} aria-current={opened === one.id ? 'true' : undefined} onclick={() => open(one.id)}>
          <code class={['method', one.method]} data-content>{one.method === 'DELETE' ? 'DEL' : one.method}</code> <span>{text.calls[one.id].name}</span><code class="path" aria-hidden="true" data-content>{one.path}</code>
        </button>
      {/each}
    {:else}<p class="muted">{strings.chats.nothing}</p>{/each}
    {#if !wanted}<h2>{text.problems}</h2><button class="plain call" aria-current={opened === 'errors' ? 'true' : undefined} onclick={() => open('errors')}><span>{text.codes}</span></button>{/if}
  </div>
</section>
{#if call}{#key call.id}<ApiCall {app} {tester} {call} bind:language />{/key}
{:else}
  <section class="errors scroll">
    <p>{text.errorForm}</p>
    <table><tbody data-content>{#each text.errors as [status, codeName, meaning] (codeName)}<tr><td>{status}</td><td><code>{codeName}</code></td><td>{meaning}</td></tr>{/each}</tbody></table>
  </section>
{/if}

<style>
  .list { flex: none; width: 380px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  .search { flex: none; padding: 12px 14px 4px; }
  .search input { width: 100%; }
  .all { flex: 1; padding: 0 6px 16px; }
  .all p { padding: 12px; }
  h2 { padding: 12px 10px 4px; font-size: 13px; font-weight: 400; color: var(--muted); }
  .call { display: flex; align-items: baseline; gap: 10px; width: 100%; min-height: 30px; padding: 4px 10px; border: 0; text-align: left; }
  .call[aria-current], .call[aria-current]:hover { background: var(--selected); }
  .call code { flex: none; width: 34px; font-size: 12px; }
  .call .path { width: auto; margin-left: auto; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
  .call span { flex: none; }
  .unable span { color: var(--muted); }
  .call:focus-visible { outline-offset: -2px; }
  .errors { flex: 1; padding: 20px 24px; }
  .errors p { max-width: 75ch; margin-bottom: 14px; }
  table { border-collapse: collapse; width: 100%; max-width: 900px; }
  td { padding: 8px 20px 8px 0; vertical-align: top; border-bottom: 1px solid var(--line); }
  td:first-child { font-variant-numeric: tabular-nums; }
  @media (max-width: 1100px) { .list { width: 200px; } .call .path { display: none; } .call span { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; } }
</style>
