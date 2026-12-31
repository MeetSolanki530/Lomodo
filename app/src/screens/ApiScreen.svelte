<script lang="ts">
  import Calls from '../components/api/Calls.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Language } from '../lib/examples.ts';

  /** Every call of the API, and what another app needs to use it. The tools have tabs of their own in the Playground. */
  let { app }: { app: App } = $props();
  let language = $state<Language>('Python');
</script>

{#if app.settings}
  <div class="api">
    <div class="work"><Calls {app} bind:language /></div>
  </div>
{/if}

<style>
  .api { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
  @media (max-width: 760px) { .work { flex-direction: column; } }
</style>
