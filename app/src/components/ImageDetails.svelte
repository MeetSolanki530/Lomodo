<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { ImageModel } from '../lib/backend/types.ts';
  import { fitOf } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** More about an image model on this PC, as ModelDetails does for the others. */
  let { app, model, onclose }: { app: App; model: ImageModel; onclose: () => void } = $props();
  const text = strings.downloads;
  let asking = $state(false);
  const fit = $derived(app.status && fitOf(model.bytes, app.status.memoryTotal, app.status.ramTotal));
</script>

<aside class="scroll" aria-label={text.details} {@attach edge('model', { side: 'left', least: 260 })}>
  <div class="top"><h2 data-content>{model.name}</h2><button class="plain icon" aria-label={text.close} title={text.close} onclick={onclose}><Icon name="close" /></button></div>
  <dl>
    <dt>{text.short}</dt><dd><code>{model.short}</code></dd>
    {#if fit}<dt>{text.runs}</dt><dd class={fit === 'none' ? 'error' : undefined}>{text.fit[fit]}</dd>{/if}
    <dt>{strings.images.kind}</dt><dd>{model.family}</dd>
    <dt>{strings.images.usual}</dt><dd>{strings.images.recipe(model.recipe)}</dd>
  </dl>
  {#if asking}<p>{text.sure}</p><span class="keys"><button class="danger" onclick={async () => { asking = false; const { id, name } = model; if (await app.attempt(() => app.backend.removeImageModel(id))) { app.toasts.tell(strings.toasts.removed(name)); onclose(); } }}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></span>
  {:else}<button class="danger" onclick={() => (asking = true)}>{text.remove}</button>{/if}
</aside>

<style>
  aside { flex: none; width: 300px; padding: 20px; border-left: 1px solid var(--line); }
  .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .top button { flex: none; margin: -3px -8px 0 0; }
  h2 { font-size: 20px; line-height: 1.3; overflow-wrap: anywhere; }
  dl { display: grid; gap: 2px; margin: 18px 0 22px; }
  dt { font-size: 13px; color: var(--muted); }
  dd { margin: 0 0 12px; overflow-wrap: anywhere; }
  .keys { display: flex; gap: 8px; margin-top: 10px; }
</style>
