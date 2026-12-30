<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model } from '../lib/backend/types.ts';
  import { gigabytes } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import ThinkingChoice from './ThinkingChoice.svelte';

  /** At the top left of a page: only models that fit it and the one in use, for the chat with how each one thinks. Without a page: all models, in the bar at the bottom. */
  let { app, of }: { app: App; of?: 'chat' | 'talk' } = $props();
  const chatting = $derived(of === 'chat');
  const fits = (m: Model) => !of || (m.chats && (of === 'chat' || m.audioIn));
  const text = strings.memory;
  const status = $derived(app.status);
  const models = $derived(app.models.filter((m) => fits(m) || m.id === status?.modelId));
  const label = $derived(
    app.loading ? (of ? app.loading.name : text.loading(app.loading.name)) : status?.state === 'failed' ? text.failed : app.model && fits(app.model) ? app.model.name : text.choose,
  );
  // A page can have two of them: one at its top, one in the bar at the bottom.
  const id = $derived(of ? `${of}-model-menu` : 'model-menu');
  let menu: HTMLElement;

  function pick(id: string) {
    menu.hidePopover();
    if (id !== status?.modelId) app.load(id);
  }
</script>

<button type="button" class={['plain', 'opener', { page: of }]} popovertarget={id}><span class="name" role={of ? undefined : 'status'}>{label}</span><Icon name="down" /></button>
<div {id} class={['menu', { page: of }]} popover aria-label={text.menu} bind:this={menu}>
    <ul data-content>
      {#each models as model (model.id)}
        {const on = $derived(model.id === status?.modelId)}
        {const choices = $derived(chatting ? app.effortsOf(model) : [])}
        {const warn = $derived(app.warnOf(model))}
        {const locked = $derived(app.loading !== null && !on)}
        <ThinkingChoice {choices} {locked} chosen={app.effortOf(model)} name={model.name} onpick={(choice) => { app.setEffort(model, choice); pick(model.id); }}>
          {#snippet row(attributes)}
            <button type="button" class="plain row" aria-current={on ? 'true' : undefined} aria-label={on ? model.name : `${text.load} ${model.name}${warn ? `, ${text.places[warn]}` : ''}`} disabled={locked} {...attributes} onclick={() => pick(model.id)}>
              <span class="icon">{#if on}<Icon name="check" />{/if}</span><span class="name">{model.name}{#if warn}<span class={['warn', warn]}>{text.places[warn]}</span>{/if}</span><span class="size">{gigabytes(model.bytes)} GB</span>{#if on || app.resting === model.id}<span class={['room', { wide: !on }]}></span>{/if}
              {#if chatting}<span class="icon more">{#if choices.length > 1}<Icon name="right" />{/if}</span>{/if}
            </button>
            {#if app.resting === model.id}<span class={['muted', 'unload', 'resting', { beside: chatting }]}>{text.resting}</span>{/if}
            {#if on}<button type="button" class={['plain', 'unload', { beside: chatting }]} onclick={() => { menu.hidePopover(); app.unload(); }}>{text.unload}</button>{/if}
          {/snippet}
        </ThinkingChoice>
      {:else}<li class="muted none">{text.empty}</li>{/each}
    </ul>
    <div class="foot">
      <button type="button" class="plain" onclick={() => { menu.hidePopover(); app.screen = 'models'; }}>{text.find}</button>
    </div>
</div>

<style>
  .menu { width: min(350px, calc(100vw - 20px)); }
  .menu.page[popover] { position-area: bottom span-right; margin: 6px 0; }
  .opener.page { min-width: 0; font-size: 16px; font-weight: 600; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul { list-style: none; margin: 0; padding: 0; max-height: 45vh; overflow-y: auto; scrollbar-width: thin; }
  .row .name { flex: 1; }
  .icon { display: grid; place-items: center; width: 16px; height: 16px; flex: none; color: var(--action); }
  .more { color: var(--muted); }
  .size { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
  .warn { display: block; margin-top: -2px; padding-bottom: 5px; color: var(--muted); font-size: 12px; line-height: 1.3; }
  /* A tortoise for the processor, a stop sign for what does not work. The words beside it say the same. */
  .warn::before { content: '🐢' / ''; margin-right: 6px; font-family: 'Segoe UI Emoji', sans-serif; font-size: 11px; }
  .warn.none::before { content: '⛔' / ''; }
  .row:has(.warn) { padding-top: 5px; }
  .none { padding: 8px 10px; }
  /* It lies over the row of the model in use, because a button cannot hold another one. */
  .room { width: 62px; flex: none; }
  .room.wide { width: 98px; }
  .resting { pointer-events: none; line-height: 28px; font-size: 13px; }
  .unload { position: absolute; top: 2px; right: 6px; min-height: 28px; padding: 0 10px; border: 0; color: var(--action); }
  .unload.beside { right: 32px; }
  .menu .unload:hover:not(:disabled) { background: var(--panel); }
  .foot { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--line); }
  .foot button { width: 100%; padding: 0 10px; text-align: left; }
</style>
