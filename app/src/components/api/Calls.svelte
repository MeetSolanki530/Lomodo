<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { App } from '../../lib/app.svelte.ts';
  import { type EndpointId, can, groups } from '../../lib/endpoints.ts';
  import type { Language } from '../../lib/examples.ts';
  import { edge } from '../../lib/edge.ts';
  import { strings } from '../../lib/strings.ts';
  import Sign from '../Sign.svelte';
  import { Tester } from '../../lib/tester.svelte.ts';
  import ApiCall from '../ApiCall.svelte';
  import ApiConnection from '../ApiConnection.svelte';

  /** Every call of the API with its address, its fields, and a request to change and send. */
  let { app, language = $bindable() }: { app: App; language: Language } = $props();
  const text = strings.api;
  /** The sign of the page that does the same in the app. */
  const SIGNS = { text: 'chat', anthropic: 'chat', agents: 'agents', numbers: 'embeddings', decisions: 'decisions', sound: 'speech', images: 'images', characters: 'characters', skills: 'skills', files: 'settings/apps', list: 'downloads' } as const;
  // svelte-ignore state_referenced_locally
  const tester = new Tester(app);
  onDestroy(() => tester.close());
  const calls = groups.flatMap((group) => group.endpoints);
  let chosen = $state<EndpointId | 'errors' | null>(null);
  /** Starts with a call that the loaded model can answer. */
  const opened = $derived(chosen ?? calls.find((c) => c.need && can(c.need, app.model))?.id ?? 'chat');
  const call = $derived(calls.find((c) => c.id === opened));
  function open(id: EndpointId | 'errors') {
    if (opened !== id) tester.close();
    chosen = id;
  }
</script>

<section class="list" aria-label={text.list} {@attach edge('api-list', { least: 270 })}>
  <ApiConnection {app} />
  <div class="scroll all">
    {#each groups as group (group.id)}
      <h2><Sign of={SIGNS[group.id]} size={16} />{text.groups[group.id]}</h2>
      {#each group.endpoints as one (one.id)}
        <button class="plain call" title={text.calls[one.id].name} aria-current={opened === one.id ? 'true' : undefined} onclick={() => open(one.id)}>
          <code class={['method', one.method]} data-content>{one.method === 'DELETE' ? 'DEL' : one.method}</code> <code class="path" data-content>{one.path}</code>
        </button>
      {/each}
    {/each}
    <h2>{text.problems}</h2><button class="plain call" aria-current={opened === 'errors' ? 'true' : undefined} onclick={() => open('errors')}><span>{text.codes}</span></button>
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
  .list { flex: none; width: 330px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  .all { flex: 1; padding: 0 6px 12px; }
  h2 { display: flex; align-items: center; gap: 7px; padding: 11px 8px 3px; font-size: 12px; font-weight: 400; color: var(--muted); }
  .call { display: flex; align-items: baseline; gap: 8px; width: 100%; min-height: 26px; padding: 2px 8px; border: 0; text-align: left; }
  .call[aria-current], .call[aria-current]:hover { background: var(--selected); }
  .call .method { flex: none; width: 34px; font-size: 12px; }
  .call .path { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 13px; }
  .call:focus-visible { outline-offset: -2px; }
  .errors { flex: 1; padding: 20px 24px; }
  .errors p { max-width: 75ch; margin-bottom: 14px; }
  table { border-collapse: collapse; width: 100%; max-width: 900px; }
  td { padding: 8px 20px 8px 0; vertical-align: top; border-bottom: 1px solid var(--line); }
  td:first-child { font-variant-numeric: tabular-nums; }
  @media (max-width: 1100px) { .list { width: 292px; } }
  /* Too narrow for two columns: the list stands above the call. */
  @media (max-width: 760px) { .list { width: 100%; height: 58%; min-height: 290px; border-right: 0; border-bottom: 1px solid var(--line); } }
</style>
