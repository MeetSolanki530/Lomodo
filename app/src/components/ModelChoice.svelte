<script lang="ts">
  import type { Model } from '../lib/backend/types.ts';
  import { size } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  interface Props { models: Model[]; label: (name: string) => string; hint: string; disabled?: boolean; onpick: (id: string) => void }
  let { models, label, hint, disabled = false, onpick }: Props = $props();
</script>

{#if models.length === 1}
  <button class="primary" {disabled} onclick={() => onpick(models[0]!.id)}>{label(models[0]!.name)}</button>
{:else}
  <div class="choice">
    <p class="muted">{hint}</p>
    <ul class="scroll" data-content>
      {#each models as model (model.id)}
        <li><button class="plain" aria-label={label(model.name)} {disabled} onclick={() => onpick(model.id)}><span class="name">{model.name}</span><span class="size">{size(model.bytes)}</span><span class="load">{strings.memory.load}</span></button></li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  /* One block, so the hint stays above the list on every page. */
  .choice { display: grid; gap: 12px; width: 100%; }
  /* Half a row shows at the end, so it is clear that there is more. */
  ul { list-style: none; margin: 0; padding: 0; width: 100%; max-height: 294px; border-block: 1px solid var(--line); }
  li + li { border-top: 1px solid var(--line); }
  button.plain { display: flex; align-items: baseline; gap: 16px; width: 100%; min-height: 44px; padding: 10px 12px; text-align: left; border: 0; border-radius: 0; }
  button.plain:focus-visible { outline-offset: -2px; }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .name { font-weight: 600; }
  .load { color: var(--action); font-weight: 600; }
  .size { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
</style>
