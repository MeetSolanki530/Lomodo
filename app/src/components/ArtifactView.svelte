<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { endingOf, lookOf, pageOf, rowsOf, svgAddress, wantsNet } from '../lib/artifacts.ts';
  import { colour } from '../lib/code.ts';
  import { strings } from '../lib/strings.ts';
  import type { Snippet } from 'svelte';
  import type { Part } from '../lib/rewrite.ts';
  import Blocks from './Blocks.svelte';

  /** How an artifact looks. A page of a model runs locked up, in a frame without the internet and without this app. */
  let { app, name, text: source, code = false, marked = null, bar, onmark }: { app: App; name: string; text: string; /** Shows what the model wrote. */ code?: boolean; /** The part that is being changed, with the bar for it. */ marked?: Part | null; bar?: Snippet; /** Words that were marked in a web page, and where. */ onmark?: (words: string, x: number, y: number) => void } = $props();
  const text = strings.artifacts;
  /** More would only make the app slow. The file has all of them. */
  const ROWS = 500;
  const look = $derived(code ? 'code' : lookOf(name));
  const rows = $derived(look === 'table' ? rowsOf(source) : []);
  let frame = $state<HTMLIFrameElement>();
  let address = $state('');
  let failure = $state('');
  let broken = $state(false);
  $effect(() => {
    [address, failure] = ['', ''];
    if (look !== 'page') return;
    let here = true;
    app.backend.preview(pageOf(name, source)).then((to) => { if (here) address = to; }, (error) => { if (here) failure = (error as Error).message; });
    return () => { here = false; };
  });
  $effect(() => { void source; broken = false; });
  /** The page tells its own mistakes and what was marked in it. Nothing else of it is listened to. */
  function told({ source: from, data }: MessageEvent) {
    if (!frame || from !== frame.contentWindow) return;
    if (data?.lomodo === 'marked') return onmark?.(String(data.words).slice(0, 20_000), frame.offsetLeft + (Number(data.x) || 0), frame.offsetTop + (Number(data.y) || 0));
    if (data?.lomodo !== 'error' || failure) return;
    failure = text.failed(String(data.message).slice(0, 300), Number(data.line) || 0);
  }
</script>

<svelte:window onmessage={told} />
{#if look === 'page' && wantsNet(source)}<p class="note muted">{text.offline}</p>{/if}
{#if failure}<p class="note error" role="alert">{failure}</p>{/if}
{#if look === 'page'}{#if address}<iframe bind:this={frame} title={text.page(name)} src={address} sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>{/if}
{:else if look === 'picture' && !broken}<div class="board scroll"><img src={svgAddress(source)} alt={name} onerror={() => (broken = true)} /></div>
{:else if look === 'words'}<div class="paper scroll" data-content><div class="column"><Blocks {source} {marked} {bar} /></div></div>
{:else if look === 'table'}
  <div class="sheet scroll" data-content>
    <table><thead><tr>{#each rows[0] ?? [] as cell}<th scope="col">{cell}</th>{/each}</tr></thead>
      <tbody>{#each rows.slice(1, ROWS + 1) as row}<tr>{#each rows[0]! as _, i}<td>{row[i] ?? ''}</td>{/each}</tr>{/each}</tbody></table>
    {#if rows.length > ROWS + 1}<p class="muted">{text.rows(ROWS, rows.length - 1)}</p>{/if}
  </div>
{:else}
  {#if broken}<p class="note error" role="alert">{text.noPicture}</p>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (so that the keys can scroll it) -->
  <pre class="scroll" tabindex="0" data-content data-source>{@html colour(source, look === 'plain' ? '' : endingOf(name))}</pre>
{/if}

<style>
  .note { flex: none; padding: 8px 16px; font-size: 13px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
  iframe { flex: 1; min-height: 0; width: 100%; border: 0; background: #fff; color-scheme: light; }
  .scroll { flex: 1; min-height: 0; overflow: auto; }
  /* Most drawings expect white paper. */
  .board { display: grid; place-items: safe center; padding: 20px; background: #fff; }
  img { max-width: 100%; height: auto; }
  .paper { padding: 28px 32px 48px; }
  .column { max-width: 760px; margin: 0 auto; }
  .sheet { padding: 0 0 16px; }
  table { border-collapse: collapse; min-width: 100%; font-variant-numeric: tabular-nums; }
  th { position: sticky; top: 0; background: var(--ground); font-weight: 600; }
  :is(th, td) { max-width: 420px; padding: 7px 14px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  .sheet p { padding: 12px 14px 0; font-size: 13px; }
  pre { margin: 0; padding: 14px 16px; background: var(--code); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
  pre:focus-visible { outline-offset: -2px; }
</style>
