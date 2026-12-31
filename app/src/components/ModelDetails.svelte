<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model } from '../lib/backend/types.ts';
  import { fitOf, thousands } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { app, model, onclose }: { app: App; model: Model; onclose: () => void } = $props();
  const text = strings.downloads;
  let asking = $state(false);
  let naming = $state(false);
  const fit = $derived(app.status && fitOf(model.bytes, app.status.memoryTotal, app.status.ramTotal));
  const reads = $derived([...(model.transcribes ? [] : [text.text]), ...(model.vision ? [text.images] : []), ...(model.audioIn ? [text.sound] : [])].join(', ').replace(/^./, (c) => c.toUpperCase()));
  const answers = $derived(model.embeds ? text.embeddings : model.transcribes ? text.written : model.reads ? text.spoken : model.decides ? text.decisions(model.chats) : model.audioOut ? text.speech : text.text);

  const select = (input: HTMLInputElement) => { input.focus(); input.select(); };
  function save(name: string) {
    if (!naming) return;
    naming = false;
    app.nameModel(model.id, name);
  }
  function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === 'Enter') save(event.currentTarget.value);
    else if (event.key === 'Escape') {
      // Only the change is given up, not the whole panel.
      event.preventDefault();
      naming = false;
    }
  }
</script>

<aside class="scroll" aria-label={text.details} {@attach edge('model', { side: 'left', least: 260 })}>
  <div class="top"><h2 data-content>{model.name}</h2><button class="plain icon" aria-label={text.close} title={text.close} onclick={onclose}><Icon name="close" /></button></div>
  <dl>
    <dt>{text.short}</dt>
    <dd class="short">
      {#if naming}
        <input aria-label={text.short} aria-describedby="short-help" maxlength="40" spellcheck="false" value={model.short} {@attach select} onkeydown={key} onblur={(e) => save(e.currentTarget.value)} />
        <span id="short-help" class="muted">{text.shortHelp}</span>
      {:else}<code>{model.short}</code><button class="plain icon" aria-label={text.change} title={text.change} onclick={() => (naming = true)}><Icon name="edit" /></button>{/if}
    </dd>
    {#if fit}<dt>{text.runs}</dt><dd class={fit === 'none' ? 'error' : undefined}>{text.fit[fit]}</dd>{/if}
    <dt>{text.reads}</dt><dd>{reads}</dd>
    <dt>{text.answers}</dt><dd>{answers}</dd>
    {#if model.contextMax}<dt>{text.context}</dt><dd>{thousands(model.contextMax)} tokens</dd>{/if}
    {#if model.licence}<dt>{text.licence}</dt><dd>{model.licence}</dd>{/if}
  </dl>
  {#if model.chats}<div class="start"><label>{text.atStart}<input type="checkbox" role="switch" aria-describedby="start-help" checked={app.settings?.startModel === model.id} onchange={(e) => app.change({ startModel: e.currentTarget.checked ? model.id : '' })} /></label><p id="start-help" class="muted">{text.atStartHelp}</p></div>{/if}
  <div class="remove">
    {#if asking}
      <p>{text.sure}</p>
      <button class="danger" onclick={async () => { asking = false; const { id, name } = model; if (await app.attempt(() => app.backend.removeModel(id))) app.toasts.tell(strings.toasts.removed(name)); }}>{text.yes}</button>
      <button onclick={() => (asking = false)}>{text.keep}</button>
    {:else}<button class="danger" disabled={model.needed} aria-describedby={model.needed ? 'needed' : undefined} onclick={() => (asking = true)}>{text.remove}</button>{#if model.needed}<p id="needed" class="muted">{text.needed}</p>{/if}{/if}
  </div>
</aside>

<style>
  aside { flex: none; width: 300px; padding: 20px; border-left: 1px solid var(--line); }
  .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .top button { flex: none; margin: -3px -8px 0 0; }
  h2 { font-size: 20px; line-height: 1.3; overflow-wrap: anywhere; }
  dl { display: grid; gap: 2px; margin: 18px 0 22px; }
  dt { font-size: 13px; color: var(--muted); }
  dd { margin: 0 0 12px; overflow-wrap: anywhere; }
  .short { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; min-height: 32px; margin: -5px 0 7px; }
  .short:has(input) { margin-top: 3px; }
  .short input { width: 100%; font-family: var(--mono); font-size: 13px; }
  .short span { margin-top: 4px; font-size: 13px; }
  .start { margin-bottom: 22px; padding: 12px 0; border-block: 1px solid var(--line); }
  .start label { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .start p { margin-top: 4px; font-size: 13px; }
  .remove { display: flex; flex-wrap: wrap; gap: 8px; }
  .remove p { width: 100%; }
</style>
