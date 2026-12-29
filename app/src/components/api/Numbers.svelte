<script lang="ts">
  import type { Body } from '../../lib/examples.ts';
  import type { Once, Request } from '../../lib/playground.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import CallAnswer from '../CallAnswer.svelte';
  import Fold from './Fold.svelte';

  /** Embeddings of several texts. */
  let { once, request = $bindable() }: { once: Once; request: Request | null } = $props();
  const text = strings.api.play;
  let wanted = $state('');
  let length = $state<number | null>(null);
  let coded = $state(false);
  let texts = $state<string>(text.samples.texts);
  const all = $derived(once.models('embeds'));
  const model = $derived(once.pick('embeds', wanted));
  const able = $derived(model !== null && ((once.app.usable && model.id === once.app.model?.id) || once.app.settings?.autoLoad === true));
  const lines = $derived(texts.split('\n').map((l) => l.trim()).filter(Boolean));
  const body = $derived<Body>({ model: model?.short ?? '', input: lines, ...(length ? { dimensions: length } : {}), ...(coded ? { encoding_format: 'base64' } : {}) });
  $effect(() => { request = { id: 'embeddings', body }; });
</script>

<div class="settings scroll">
  <Fold title={text.model}>
    <label class="line">{text.name}<select value={model?.short ?? ''} onchange={(e) => (wanted = e.currentTarget.value)}>{#each all as one (one.id)}<option value={one.short}>{one.name}</option>{:else}<option value="">{text.noModels}</option>{/each}</select></label>
    <label class="line">{text.dimensions}<input type="number" min="1" placeholder={text.all} title={strings.api.calls.embeddings.fields.dimensions} value={length ?? ''} oninput={(e) => (length = Number.isNaN(e.currentTarget.valueAsNumber) ? null : e.currentTarget.valueAsNumber)} /></label>
    <label class="line">{text.base64}<input type="checkbox" role="switch" bind:checked={coded} /></label>
  </Fold>
</div>
<div class="main"><div class="scroll result">
  <label class="field">{text.texts}<textarea class="text" bind:value={texts}></textarea></label>
  <div class="send">
    {#if once.running}<button onclick={() => once.close()}>{strings.api.stop}</button>{:else}<button class="primary" disabled={!able || !lines.length} onclick={() => once.send('/embeddings', $state.snapshot(body))}>{strings.api.send}</button>{/if}
    <span class="muted">{!able ? strings.api.needs.embeds : model!.id !== once.app.model?.id || !once.app.usable ? strings.api.loads(model!.name) : ''}</span>
  </div>
  <CallAnswer tester={once} />
</div></div>
