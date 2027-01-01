<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Made } from '../lib/backend/types.ts';
  import { endingOf, lookOf, rowsOf, svgAddress } from '../lib/artifacts.ts';
  import { colour } from '../lib/code.ts';
  import Formatted from './Formatted.svelte';

  /** A small picture of something in the library. It is only made when it comes into sight, and nothing in it runs. */
  let { app, made }: { app: App; made: Made }  = $props();
  const file = $derived(made.files.at(-1)!);
  const look = $derived(made.kind === 'image' ? 'image' : lookOf(file.name ?? ''));
  let seen = $state(false);
  let text = $state('');
  function watch(area: HTMLElement) {
    const eye = new IntersectionObserver(([one]) => { if (one!.isIntersecting) { seen = true; eye.disconnect(); } }, { rootMargin: '200px' });
    eye.observe(area);
    return () => eye.disconnect();
  }
  $effect(() => {
    if (!seen || look === 'image' || look === 'page') return;
    let here = true;
    app.backend.madeText(made.id, file.path).then((all) => { if (here) text = look === 'picture' ? all : all.slice(0, 1800); }, () => {});
    return () => { here = false; };
  });
</script>

<div class="thumb" aria-hidden="true" {@attach watch}>
  {#if !seen}{:else if look === 'image'}<img class="whole" src={`/app/made/${made.id}/${made.files[0]!.path}`} alt="" />
  {:else if look === 'page'}<iframe src={`/app/thumb/${made.id}?${made.files.length}`} sandbox="" tabindex="-1" title="" referrerpolicy="no-referrer"></iframe>
  {:else if !text}{:else if look === 'picture'}<img class="drawing" src={svgAddress(text)} alt="" />
  {:else if look === 'words'}<div class="small paper" inert><Formatted source={text} /></div>
  {:else if look === 'table'}<div class="small" inert><table><tbody>{#each rowsOf(text).slice(0, 14) as row}<tr>{#each row.slice(0, 7) as cell}<td>{cell}</td>{/each}</tr>{/each}</tbody></table></div>
  {:else}<pre class="small" inert>{@html colour(text, look === 'plain' ? '' : endingOf(file.name ?? ''))}</pre>{/if}
</div>

<style>
  .thumb { position: relative; overflow: hidden; background: var(--surface); pointer-events: none; user-select: none; }
  /* Drawn at the size of a real page, and then made small. */
  iframe { position: absolute; top: 0; left: 0; width: 400%; height: 400%; border: 0; transform: scale(0.25); transform-origin: 0 0; background: #fff; color-scheme: light; }
  .small { position: absolute; top: 0; left: 0; width: 200%; height: 200%; margin: 0; overflow: hidden; transform: scale(0.5); transform-origin: 0 0; }
  .paper { padding: 26px 30px; }
  pre { padding: 20px 24px; background: var(--code); line-height: 1.5; white-space: pre; }
  table { width: 100%; border-collapse: collapse; }
  td { max-width: 220px; padding: 7px 14px; border-bottom: 1px solid var(--line); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  tr:first-child td { font-weight: 600; background: var(--ground); }
  img { position: absolute; inset: 0; width: 100%; height: 100%; }
  .whole { object-fit: cover; }
  .drawing { object-fit: contain; padding: 10px; background: #fff; }
</style>
