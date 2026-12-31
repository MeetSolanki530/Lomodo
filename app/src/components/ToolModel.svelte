<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model, Repo } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';

  /** The model of a tool, chosen where its input is. */
  let { app, models, kind, none }: { app: App; models: Model[]; kind: NonNullable<Repo['kind']>; none: string } = $props();
  const id = $props.id();
  const sorted = $derived([...models].sort((a, b) => a.name.localeCompare(b.name)));
  const now = $derived(models.find((m) => m.id === (app.loading?.id ?? app.model?.id))?.id ?? '');
</script>

<div class="model">
  <label class="name" for={id}>{strings.tool.model}</label>
  {#if models.length}
    <div class="line"><select {id} value={now} onchange={(e) => { if (e.currentTarget.value) void app.load(e.currentTarget.value); }}>
      {#if !now}<option value="">{strings.memory.choose}</option>{/if}
      {#each sorted as model (model.id)}{const fit = $derived(app.fitOf(model))}<option value={model.id}>{model.name}{fit && fit !== 'gpu' ? `, ${strings.fit[fit][0].toLowerCase()}` : ''}</option>{/each}
    </select>
    <button type="button" class="plain" onclick={() => app.findModels(kind)}>{strings.tool.others}</button>
    </div>
  {:else}<div class="line"><span>{none}</span><button type="button" onclick={() => app.findModels(kind)}>{strings.tool.find}</button></div>{/if}
</div>

<style>
  .model { position: relative; padding-bottom: 14px; }
  .line { display: flex; align-items: center; gap: 8px; min-height: 32px; margin: 6px 20px 0; }
  .line > :first-child { flex: 1; min-width: 0; }
</style>
