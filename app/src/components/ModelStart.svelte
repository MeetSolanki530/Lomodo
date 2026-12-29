<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model, Repo } from '../lib/backend/types.ts';
  import Loading from './Loading.svelte';
  import ModelChoice from './ModelChoice.svelte';

  type Named = (name: string) => string;
  interface Props {
    app: App; models: Model[]; kind: NonNullable<Repo['kind']>;
    text: { ready: Named; loading: Named; how: string; idle: string; none: string; what: string; load: Named; pick: string; find: string };
  }
  let { app, models, kind, text }: Props = $props();
  const loads = $derived(app.loading !== null && models.some((m) => m.id === app.loading!.id));
  const fits = $derived(models.some((m) => m.id === app.model?.id));
</script>

<!-- The empty state of a page: its model is ready, or can be loaded right here. -->
<div class={{ wide: loads }}>
  {#if loads}<Loading {app} />
  {:else if fits}
    <h1>{app.usable ? text.ready(app.model!.name) : text.loading(app.model!.name)}</h1>
    <p class="muted">{text.how}</p>
  {:else if app.status}
    <h1>{models.length ? text.idle : text.none}</h1>
    <p class="muted">{text.what}</p>
    <div class="choices">
      {#if models.length}<ModelChoice {app} {models} label={text.load} hint={text.pick} disabled={app.status.state === 'loading'} onpick={(id) => app.load(id)} />
      {:else}<button class="primary" onclick={() => app.findModels(kind)}>{text.find}</button>{/if}
    </div>
  {/if}
</div>

<style>
  .wide { width: 100%; }
  h1 { overflow-wrap: anywhere; }
  p { margin-top: 6px; }
  .choices { margin-top: 18px; }
</style>
