<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Model } from '../lib/backend/types.ts';
  import { gigabytes } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import FitTag from './FitTag.svelte';
  import Icon from './Icon.svelte';
  import VoiceTag from './VoiceTag.svelte';

  /** At the top left of a page: only models that fit it and the one in use, for the chat with how each one thinks. Without a page: all models, in the bar at the bottom. */
  let { app, of }: { app: App; of?: 'chat' | 'talk' } = $props();
  const chatting = $derived(of === 'chat');
  const fits = (m: Model) => !of || (m.chats && (of === 'chat' || m.audioIn));
  const text = strings.memory;
  const status = $derived(app.status);
  const models = $derived(app.models.filter((m) => !m.reads && (fits(m) || m.id === status?.modelId)).sort((a, b) => (of === 'talk' ? Number(b.audioOut) - Number(a.audioOut) : 0)));
  const voices = $derived(app.models.filter((m) => m.reads));
  /** What a voice needs on the graphics card (bridge/engine/voice.ts). */
  const roomy = $derived(!!status?.memoryTotal && status.memoryTotal - status.memoryUsed > 1.7e9);
  /** The models for images. They are loaded with the first image, and leave by themselves a while after the last one. */
  const draw = $derived(app.drawing);
  const drawn = $derived(of ? null : draw.models.find((m) => m.id === draw.loaded?.id));
  const drawnNext = $derived(of || draw.making?.state !== 'loading' || draw.making.modelId === draw.loaded?.id ? null : draw.models.find((m) => m.id === draw.making!.modelId));
  const label = $derived(
    app.loading ? (of ? app.loading.name : text.loading(app.loading.name)) : status?.state === 'failed' ? text.failed : app.model && fits(app.model) ? app.model.name : drawnNext ? text.loading(drawnNext.name) : drawn ? drawn.name : text.choose,
  );
  // A page can have two of them: one at its top, one in the bar at the bottom.
  const id = $derived(of ? `${of}-model-menu` : 'model-menu');
  let menu: HTMLElement;

  /** How the model in use can think. */
  const choices = $derived(chatting && app.model ? app.effortsOf(app.model) : []);
  /** The arrows move between the levels. */
  function turn(event: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const all = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role=radio]')];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length]!.focus();
  }
  function pick(id: string) {
    menu.hidePopover();
    if (id !== status?.modelId) app.load(id);
  }
</script>

<button type="button" class={['plain', 'opener', { page: of }]} popovertarget={id}><span class="name" role={of ? undefined : 'status'}>{label}</span><Icon name="down" /></button>
<div {id} class={['menu', { page: of, voices: of === 'talk' }]} popover aria-label={text.menu} bind:this={menu}>
    <!-- Every row has the same columns, whatever its state is, so that nothing moves when a model is loaded or stopped. -->
    <ul data-content>
      {#each models as model (model.id)}
        {const on = $derived(model.id === status?.modelId)}
        {const fit = $derived(app.fitOf(model))}
        {const locked = $derived(app.loading !== null && !on)}
        <li>
          <button type="button" class="plain row" aria-current={on ? 'true' : undefined} aria-label={on ? model.name : `${text.load} ${model.name}${fit && fit !== 'gpu' ? `, ${strings.fit[fit][0]}` : ''}`} disabled={locked} onclick={() => pick(model.id)}>
            <span class="icon">{#if on}<Icon name="check" />{/if}</span>
            <span class="name" title={model.name}>{model.name}{#if app.resting === model.id}<span class="below">{text.resting}</span>{/if}</span>
            {#if of === 'talk'}<span>{#if fits(model)}<VoiceTag own={model.audioOut} />{/if}</span>{/if}
            <span>{#if fit}<FitTag {fit} />{/if}</span>
            <span class="size">{gigabytes(model.bytes)} GB</span>
            <span class="act">{on ? '' : text.load}</span>
          </button>
          {#if on}<button type="button" class="plain unload" onclick={() => { menu.hidePopover(); app.unload(); }}>{text.unload}</button>{/if}
        </li>
      {:else}<li class="muted none">{text.empty}</li>{/each}
      <!-- A voice runs beside the model in use, and has its own place in the memory. -->
      {#each of ? [] : voices as voice, i (voice.id)}
        {const on = $derived(app.reader?.id === voice.id)}
        <li class={{ reader: !i }}>
          <button type="button" class="plain row" aria-current={on ? 'true' : undefined} aria-label={on ? voice.name : `${text.load} ${voice.name}`} disabled={status?.voice?.state === 'starting'} onclick={() => { if (on) { menu.hidePopover(); app.visit('speech'); } else void app.loadVoice(voice.id); }}>
            <span class="icon">{#if on}<Icon name="check" />{/if}</span>
            <span class="name" title={voice.name}>{voice.name}<span class="below">{on && status?.voice?.state === 'starting' ? text.starts : text.reads}</span></span>
            <span><FitTag fit={on ? (status?.voice?.place === 'cpu' ? 'split' : 'gpu') : roomy ? 'gpu' : 'split'} /></span>
            <span class="size">{gigabytes(voice.bytes)} GB</span>
            <span class="act">{on ? '' : text.load}</span>
          </button>
          {#if on}<button type="button" class="plain unload" aria-label={`${text.unload}: ${voice.name}`} onclick={() => app.stopVoice()}>{text.unload}</button>{/if}
        </li>
      {/each}
      {#each of ? [] : draw.models as one, i (one.id)}
        {const on = $derived(one.id === drawn?.id)}
        {const busy = $derived(draw.making?.modelId === one.id)}
        <li class={{ reader: !i }}>
          <button type="button" class="plain row" aria-current={on ? 'true' : undefined} aria-label={on ? one.name : `${text.open} ${one.name}`} onclick={() => { menu.hidePopover(); draw.choose(one.id); app.visit('images'); }}>
            <span class="icon">{#if on}<Icon name="check" />{/if}</span>
            <span class="name" title={one.name}>{one.name}<span class="below">{one === drawnNext ? text.starts : busy ? text.drawing : text.draws}</span></span>
            <span>{#if on}<FitTag fit={draw.loaded!.on === 'gpu' ? 'gpu' : 'split'} />{/if}</span>
            <span class="size">{gigabytes(one.bytes)} GB</span>
            <span class="act">{on ? '' : text.open}</span>
          </button>
          {#if on && !busy}<button type="button" class="plain unload" aria-label={`${text.unload}: ${one.name}`} onclick={() => draw.unload()}>{text.unload}</button>{/if}
        </li>
      {/each}
    </ul>
    {#if chatting && app.model}
      {const able = $derived(choices.length > 1)}
      <!-- svelte-ignore a11y_interactive_supports_focus (its buttons get the focus) -->
      <div class="think" role="radiogroup" aria-label={strings.thinking.of(app.model.name)} onkeydown={turn}>
        <span class="muted">{able ? strings.thinking.label : strings.thinking.cannot}</span>
        <span class="segments">{#each able ? choices : ['on', 'off'] as choice (choice)}<button type="button" class="plain" role="radio" disabled={!able} aria-checked={able ? choice === app.effortOf(app.model) : choice === 'off'} onclick={() => app.setEffort(app.model!, choice)}>{strings.thinking.levels[choice] ?? choice}</button>{/each}</span>
      </div>
    {/if}
    <div class="foot">
      <button type="button" class="plain" onclick={() => { menu.hidePopover(); app.screen = 'models'; }}>{text.find}</button>
    </div>
</div>

<style>
  .menu { width: min(420px, calc(100vw - 20px)); }
  .menu.voices { width: min(540px, calc(100vw - 20px)); }
  .menu.page[popover] { position-area: bottom span-right; margin: 6px 0; }
  .opener.page { min-width: 0; font-size: 16px; font-weight: 600; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  ul { list-style: none; margin: 0; padding: 0; max-height: 45vh; overflow-y: auto; scrollbar-gutter: stable; }
  li { position: relative; }
  .row { display: grid; grid-template-columns: 16px minmax(0, 1fr) 50px 58px 44px; align-items: center; gap: 8px; width: 100%; min-height: 40px; padding: 3px 10px; text-align: left; }
  .voices .row { grid-template-columns: 16px minmax(0, 1fr) 118px 50px 58px 44px; }
  .icon { display: grid; place-items: center; width: 16px; height: 16px; color: var(--action); }
  .size { color: var(--muted); text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
  .act { text-align: right; font-size: 14px; color: var(--action); }
  .below { display: block; margin-top: -1px; color: var(--muted); font-size: 12px; line-height: 1.3; }
  .none { padding: 8px 10px; }
  .reader { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--line); }
  .icon :global(svg) { width: 16px; height: 16px; }
  /* It lies over the place of Load in the row, because a button cannot hold another one. */
  .unload { position: absolute; top: 50%; right: 4px; transform: translateY(-50%); min-height: 28px; padding: 0 6px; border: 0; font-size: 14px; color: var(--action); }
  .menu .unload:hover:not(:disabled) { background: var(--panel); }
  .think { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; margin-top: 4px; padding: 8px 10px 4px 34px; border-top: 1px solid var(--line); font-size: 14px; }
  .foot { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--line); }
  .foot button { width: 100%; padding: 0 10px; text-align: left; }
</style>
