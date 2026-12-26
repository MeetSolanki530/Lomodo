<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Download, Model } from '../lib/backend/types.ts';
  import { gigabytes, thousands, timeLeft } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.downloads;
  /** A finished download is a model, and shows in that list. */
  const unfinished = $derived(app.downloads.filter((d) => d.state !== 'done'));
  const fresh = $derived(app.downloads.filter((d) => d.state === 'done').map((d) => d.modelId));
  const models = $derived([...app.models].sort((a, b) => Number(fresh.includes(b.id)) - Number(fresh.includes(a.id))));
  let opened = $state('');
  let asking = $state(false);
  let naming = $state(false);

  function progress(item: Download): string {
    if (item.state === 'checking' || item.state === 'failed') return text[item.state];
    if (!item.speed) return '';
    const left = timeLeft(item.total - item.done, item.speed)!;
    const time = left.hours ? text.hours(left.hours, left.minutes) : left.minutes > 1 ? text.minutes(left.minutes) : text.soon;
    return `${text.speed((item.speed / 1e6).toFixed(1))}, ${time[0]!.toLowerCase()}${time.slice(1)}`;
  }
  function open(id: string) {
    opened = opened === id ? '' : id;
    asking = naming = false;
  }
  const reads = (model: Model) => [...(model.transcribes ? [] : [text.text]), ...(model.vision ? [text.images] : []), ...(model.audioIn ? [text.sound] : [])].join(', ').replace(/^./, (c) => c.toUpperCase());

  const select = (input: HTMLInputElement) => { input.focus(); input.select(); };
  function saveName(id: string, name: string) {
    if (!naming) return;
    naming = false;
    app.nameModel(id, name);
  }
  function nameKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }, id: string) {
    if (event.key === 'Enter') saveName(id, event.currentTarget.value);
    else if (event.key === 'Escape') naming = false;
  }
</script>

<div class="scroll"><div class="page">
  {#if unfinished.length}
    <h2 class="title">{text.running}</h2>
    <ul class="running" data-content>
      {#each unfinished as item (item.id)}
        <li>
          <div class="top"><h3>{item.name}</h3><span class="amount">{text.amount(gigabytes(item.done), gigabytes(item.total))}</span></div>
          {#if item.state !== 'failed'}<progress value={item.done} max={item.total} aria-label={item.name}></progress>{/if}
          <div class="under">
            <p class={item.state === 'failed' ? 'error' : 'muted'}>{progress(item)}{item.error ? `. ${item.error}` : ''}</p>
            {#if item.state === 'failed'}<button onclick={() => app.download(item.repo, item.file, item.withHelper)}>{text.again}</button>{/if}
            <button class="plain" onclick={() => app.attempt(() => app.backend.cancelDownload(item.id))}>{item.state === 'failed' ? text.clear : text.cancel}</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="heading">
    <h2 class="title">{text.local}</h2>
    <button class="plain" onclick={() => app.attempt(() => app.backend.openFolder())}>{text.folder}</button>
  </div>
  {#if models.length}
    <ul data-content>
      {#each models as model (model.id)}
        {const used = $derived(app.status?.modelId === model.id)}
        <li class="model">
          <div class="row">
            <button class="plain name" aria-expanded={opened === model.id} onclick={() => open(model.id)}><Icon name={opened === model.id ? 'down' : 'right'} /><span>{model.name}</span></button>
            <span class="amount muted">{used ? (app.status?.state === 'loading' ? text.loading : text.inUse) : `${gigabytes(model.bytes)} GB`}</span>
            {#if used}<button aria-label={`${text.unload}: ${model.name}`} onclick={() => app.unload()}>{text.unload}</button>
            {:else}<button aria-label={`${text.load}: ${model.name}`} disabled={app.status?.state === 'loading'} onclick={() => app.use(model.id)}>{text.load}</button>{/if}
          </div>
          {#if opened === model.id}
            <dl>
              <dt>{text.short}</dt>
              <dd class="short">
                {#if naming}
                  <input aria-label={text.short} aria-describedby="short-help" maxlength="40" spellcheck="false" value={model.short} {@attach select} onkeydown={(e) => nameKey(e, model.id)} onblur={(e) => saveName(model.id, e.currentTarget.value)} />
                  <span id="short-help" class="muted">{text.shortHelp}</span>
                {:else}<code>{model.short}</code><button class="plain icon" aria-label={text.change} title={text.change} onclick={() => (naming = true)}><Icon name="edit" /></button>{/if}
              </dd>
              <dt>{text.size}</dt><dd>{gigabytes(model.bytes)} GB</dd>
              <dt>{text.reads}</dt><dd>{reads(model)}</dd>
              {#if model.audioOut || model.embeds || model.transcribes || model.decides}<dt>{text.answers}</dt><dd>{model.embeds ? text.embeddings : model.transcribes ? text.written : model.decides ? text.decisions(model.chats) : text.speech}</dd>{/if}
              {#if model.contextMax}<dt>{text.context}</dt><dd>{thousands(model.contextMax)} tokens</dd>{/if}
              {#if model.quant}<dt>{text.compression}</dt><dd>{model.quant}</dd>{/if}
              {#if model.licence}<dt>{text.licence}</dt><dd>{model.licence}</dd>{/if}
            </dl>
            <div class="under remove">
              {#if asking}
                <p>{text.sure}</p>
                <button class="danger" onclick={() => { asking = false; app.attempt(() => app.backend.removeModel(model.id)); }}>{text.yes}</button>
                <button onclick={() => (asking = false)}>{text.keep}</button>
              {:else}<button class="plain danger" onclick={() => (asking = true)}>{text.remove}</button>{/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="muted">{text.none}</p>
    <button class="primary find" onclick={() => (app.screen = 'models')}>{text.find}</button>
  {/if}
</div></div>

<style>
  .scroll { flex: 1; }
  .page { max-width: 820px; margin: 0 auto; padding: 24px 32px 32px; }
  .heading { display: flex; align-items: center; justify-content: space-between; min-height: 40px; }
  .heading button { color: var(--muted); margin-right: -14px; }
  .title { font-size: 18px; }
  .find { margin-top: 14px; }
  ul { list-style: none; margin: 0; padding: 0; }
  .running { margin-bottom: 26px; }
  .running li { padding: 14px 0 8px; border-bottom: 1px solid var(--line); }
  .top { display: flex; align-items: baseline; justify-content: space-between; gap: 24px; }
  h3 { font-size: 15px; font-weight: 650; min-width: 0; overflow-wrap: anywhere; }
  .amount { flex: none; font-variant-numeric: tabular-nums; }
  progress { display: block; width: 100%; margin: 12px 0 0; }
  .under { display: flex; align-items: center; gap: 8px; min-height: 32px; margin-top: 8px; }
  .under p { flex: 1; min-width: 0; font-variant-numeric: tabular-nums; }
  .model { border-top: 1px solid var(--line); }
  .model:last-child { border-bottom: 1px solid var(--line); }
  .row { display: flex; align-items: center; gap: 16px; min-height: 52px; }
  .row > button:last-child { min-width: 84px; }
  .name { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; text-align: left; padding: 4px 8px; margin-left: -8px; font-weight: 600; white-space: normal; overflow-wrap: anywhere; }
  .name :global(svg) { flex: none; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 28px; margin: 6px 0 0 26px; }
  dt { color: var(--muted); }
  dd { margin: 0; }
  .short { display: flex; align-items: center; flex-wrap: wrap; gap: 0 10px; min-height: 32px; margin: -4px 0; }
  .short input { width: 240px; font-family: var(--mono); }
  .remove { margin: 8px 0 14px 26px; }
  .remove p { flex: none; margin-right: 8px; }
  .remove > .plain { margin-left: -14px; }
  @media (max-width: 760px) { .page { padding: 16px 20px; } }
</style>
