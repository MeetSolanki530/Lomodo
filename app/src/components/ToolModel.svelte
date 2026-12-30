<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model, Repo } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Loading from './Loading.svelte';

  /** The model of a tool, chosen where its input is. */
  let { app, models, kind, none }: { app: App; models: Model[]; kind: NonNullable<Repo['kind']>; none: string } = $props();
  const id = $props.id();
  const sorted = $derived([...models].sort((a, b) => a.name.localeCompare(b.name)));
  const now = $derived(models.find((m) => m.id === (app.loading?.id ?? app.model?.id))?.id ?? '');
</script>

<div class="model">
  <label class="name" for={id}>{strings.tool.model}</label>
  {#if models.length}
    <select {id} value={now} onchange={(e) => { if (e.currentTarget.value) void app.load(e.currentTarget.value); }}>
      {#if !now}<option value="">{strings.memory.choose}</option>{/if}
      {#each sorted as model (model.id)}{const warn = $derived(app.warnOf(model))}<option value={model.id}>{model.name}{warn ? `, ${strings.memory.places[warn].toLowerCase()}` : ''}</option>{/each}
    </select>
    {#if app.loading && now}<Loading {app} slim />{/if}
  {:else}<p>{none}. <button type="button" onclick={() => app.findModels(kind)}>{strings.chat.find}</button></p>{/if}
</div>

<style>
  .model { position: relative; padding-bottom: 14px; }
  select { width: calc(100% - 40px); margin: 6px 20px 0; }
  p { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 6px 20px 0; }
</style>
