<script lang="ts">
  import Halves from '../components/Halves.svelte';
  import ImageFinder from '../components/ImageFinder.svelte';
  import Pictures from '../components/Pictures.svelte';
  import Progress from '../components/Progress.svelte';
  import ToolCode from '../components/ToolCode.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { type Shape, SHAPES, sizeOf } from '../lib/drawing.svelte.ts';
  import { strings } from '../lib/strings.ts';

  /** Makes images from words, or from words and a picture. They are kept in the library. */
  let { app }: { app: App } = $props();
  const text = strings.images;
  const draw = $derived(app.drawing);
  const recipe = $derived(draw.model?.recipe ?? null);
  const shapes = [...Object.keys(SHAPES), 'own'] as Shape[];
  const nameOf = (shape: Shape) => (shape === 'own' || !recipe ? text.shapes[shape] : `${text.shapes[shape]}, ${sizeOf(shape, recipe).join(' × ')}`);
  const finding = $derived(draw.finding || (app.imagesKnown && !draw.model));
  /** What another app makes is not shown here as if it were for this page. */
  const now = $derived(draw.busy ? draw.making : null);
  const slow = $derived(now?.on === 'cpu');
  const body = $derived({ model: draw.model?.short ?? 'image-model', ...draw.ask, prompt: draw.ask.prompt || text.example });
  let picker = $state<HTMLInputElement>();
  let view = $state<'words' | 'more'>('words');
  /** Settings of the other view that are not the usual ones, so that none is forgotten there. */
  const changed = $derived([draw.not.trim() !== '', draw.steps !== null, draw.guidance !== null, draw.count > 1, draw.seed !== null].filter(Boolean).length);
</script>

{#snippet code()}<ToolCode {app} id={draw.start ? 'editImage' : 'image'} {body} />{/snippet}
<Halves busy={false} still turned={draw.finding} code={finding ? undefined : code} onsubmit={() => void draw.go()}>
  {#snippet input()}
    <!-- Two views instead of a long list, so that nothing has to be scrolled. -->
    <div class="views"><span class="segments" role="radiogroup" aria-label={text.views}>{#each ['words', 'more'] as const as one}<button type="button" class="plain" role="radio" aria-checked={view === one} onclick={() => (view = one)}>{one === 'more' ? text.more(changed) : text.words}</button>{/each}</span></div>
    {#if view === 'words'}
      <div class="set">
        <label class="name wide" for="image-model">{text.model}</label>
        <span class="pick"><select id="image-model" value={draw.model?.id ?? ''} disabled={!draw.models.length} onchange={(e) => draw.choose(e.currentTarget.value)}>
          {#each draw.models as one (one.id)}<option value={one.id}>{one.name}</option>{:else}<option value="">{text.noModel}</option>{/each}
        </select><button type="button" class="plain" aria-pressed={finding} onclick={() => (draw.finding = !draw.finding)}>{strings.tool.others}</button></span>
        <label class="name wide" for="image-shape">{text.shape}</label>
        <select id="image-shape" class="wide" bind:value={draw.shape}>{#each shapes as one}<option value={one}>{nameOf(one)}</option>{/each}</select>
        {#if draw.shape === 'own'}
          <label class="name" for="image-width">{text.width}</label><label class="name" for="image-height">{text.height}</label>
          <input id="image-width" type="number" min="64" max="3840" step={recipe?.multiple ?? 16} bind:value={draw.own.width} /><input id="image-height" type="number" min="64" max="3840" step={recipe?.multiple ?? 16} bind:value={draw.own.height} />
        {/if}
      </div>
      <div class="grow"><label class="name" for="image-prompt">{text.prompt}</label><textarea id="image-prompt" placeholder={text.hint} bind:value={draw.prompt}></textarea></div>
      <div class="from">
        <input class="hidden-label" type="file" tabindex="-1" aria-hidden="true" accept="image/png,image/jpeg,image/webp" bind:this={picker} onchange={(e) => { void draw.take(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
        {#if draw.start}<img src={draw.start.address} alt={draw.start.name} /><span class="file" data-content>{draw.start.name}</span><button type="button" onclick={() => (draw.start = null)}>{text.drop}</button>
        {:else}<button type="button" onclick={() => picker?.click()}>{text.start}</button>{/if}
      </div>
    {:else}
      <div class="set">
        <label class="name wide" for="image-not">{text.not}</label><input id="image-not" class="wide" type="text" bind:value={draw.not} />
        <label class="name" for="image-steps">{text.steps}</label><label class="name" for="image-guidance">{text.guidance}</label>
        <input id="image-steps" type="number" min="1" max="100" step="1" placeholder={String(recipe?.steps ?? '')} bind:value={draw.steps} /><input id="image-guidance" type="number" min="0" max="30" step="0.5" placeholder={String(recipe?.guidance ?? '')} bind:value={draw.guidance} />
        <label class="name" for="image-count">{text.count}</label><label class="name" for="image-seed">{text.seed}</label>
        <select id="image-count" bind:value={draw.count}>{#each Array.from({ length: 10 }, (_, i) => i + 1) as one}<option value={one}>{one}</option>{/each}</select><input id="image-seed" title={text.seedHelp} type="number" min="0" max="2147483647" step="1" placeholder={text.random} bind:value={draw.seed} />
        {#if draw.start && !recipe?.edits}<label class="name wide" for="image-strength">{text.strength(Math.round(draw.strength * 100))}</label><input id="image-strength" class="wide" type="range" min="0.05" max="1" step="0.05" bind:value={draw.strength} />{/if}
      </div>
    {/if}
  {/snippet}
  {#snippet foot()}
    {#if draw.busy}<button type="button" onclick={() => draw.stop()}>{text.stop}</button>
    {:else}<button class="primary" disabled={!draw.model || !draw.prompt.trim() || Boolean(draw.wrong)}>{text.go}</button>
      {#if !draw.prompt}<button type="button" class="plain" onclick={() => (draw.prompt = text.example)}>{text.fill}</button>{/if}{/if}
    {#if draw.wrong}<span class="error" role="status">{draw.wrong}</span>{/if}
  {/snippet}
  {#snippet bar()}<span>{finding ? text.finder : text.result}</span>{/snippet}
  {#snippet result()}
    {#if !draw.busy && draw.making}<p class="muted other" role="status">{text.other}{draw.making.of ? ` ${text.step(draw.making.done ?? 0, draw.making.of)}` : ''}</p>{/if}
    {#if draw.busy}
      <div class="making">
        {#if draw.coming}<p>{text.getting}</p><Progress value={draw.coming.done} max={draw.coming.total} label={text.getting} moves={true} />
        {:else if now?.of}<p>{text.step(now.done ?? 0, now.of)}</p><Progress value={now.done ?? 0} max={now.of} label={text.making} moves={true} />
        {:else}<p class="muted">{now?.state === 'working' ? (now.stage === 'vae_decode' ? text.last : text.reading) : now ? text.loading : text.waiting}</p>{/if}
        {#if slow}<p class="cpu">{text.onCpu}</p>{/if}
        {#if now?.preview}<img class="early" src={now.preview} alt={text.early} />{/if}
      </div>
    {:else if finding}<ImageFinder {app} />
    {:else}
      {#if draw.problem}<p class="error" role="alert">{draw.problem}</p>{/if}
      <!-- An older image beside an error would look like its result. -->
      {#if draw.made && !draw.problem}<Pictures {app} made={draw.made} />
      {:else if !draw.problem && draw.model}<p class="muted">{text.how}</p>{/if}
    {/if}
  {/snippet}
</Halves>

<style>
  .views { padding: 7px 20px; }
  .views .segments { width: fit-content; }
  .set { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; padding: 0 20px 14px; align-items: end; }
  .set .name { padding: 12px 0 0 !important; }
  .wide, .pick { grid-column: 1 / -1; }
  .pick { display: flex; gap: 8px; }
  .pick select { flex: 1; min-width: 0; }
  .set input:not([type='range']), .set select { width: 100%; min-width: 0; }
  /* The usual slider lies over the line of a sound. This one stands by itself. */
  .set input[type='range'] { position: static; height: 24px; }
  .set input[type='range']::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: var(--line-strong); }
  .set input[type='range']::-webkit-slider-thumb { width: 16px; height: 16px; margin-top: -6px; }
  .from { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 20px; }
  .from img { width: 36px; height: 36px; object-fit: cover; border-radius: 4px; }
  .file { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .making { display: grid; gap: 12px; }
  .other { margin-bottom: 14px; }
  .cpu { color: var(--spill-text); }
  /* As large as the free height allows, so that the whole image is seen at once. */
  .early { max-width: 100%; max-height: calc(100cqh - 90px); border-radius: 6px; }
</style>
