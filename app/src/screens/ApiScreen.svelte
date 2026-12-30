<script lang="ts">
  import Calls from '../components/api/Calls.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Language } from '../lib/examples.ts';
  import { strings } from '../lib/strings.ts';

  /** Every call of the API, and what another app needs to use it. The tools have tabs of their own in the Playground. */
  let { app }: { app: App } = $props();
  const text = strings.api;
  let language = $state<Language>('Python');
</script>

{#if app.settings}
  <div class="api">
    {#if app.status?.paused}<p class="state paused" role="status"><span>{text.paused}</span><button onclick={() => app.attempt(() => app.backend.pauseApi(false))}>{strings.tray.resume}</button></p>
    {:else if !app.usable && !(app.settings.autoLoad && app.models.length)}<p class="muted state">{text.off}</p>{/if}
    <div class="work"><Calls {app} bind:language /></div>
  </div>
{/if}

<style>
  .api { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .state { padding: 8px 20px; border-bottom: 1px solid var(--line); }
  .paused { display: flex; align-items: center; gap: 14px; }
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
</style>
