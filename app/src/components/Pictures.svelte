<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Made } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';

  /** The images of one try, as large as the free room allows, so that all of them are seen at once and nothing has to be scrolled. */
  let { app, made }: { app: App; made: Made } = $props();
  const text = strings.images;
  const columns = $derived(Math.ceil(Math.sqrt(made.files.length)));
  const rows = $derived(Math.ceil(made.files.length / columns));
  const facts = (i: number) => text.facts(made, i);
</script>

<div class="room">
  <div class={['all', { one: columns === 1, many: columns > 2 }]} style:--columns={columns} style:--rows={rows}>
    {#each made.files as file, i (file.path)}<figure>
      <img src={`/app/made/${made.id}/${file.path}`} alt={made.prompt} />
      <figcaption>{#if columns < 3}<span class="muted" title={facts(i)}>{facts(i)}</span>{/if}<button type="button" class="plain" onclick={() => app.saveImage(made, file.path)}>{text.save}</button></figcaption>
    </figure>{/each}
  </div>
</div>

<style>
  .room { container-type: size; width: 100%; height: 100%; min-height: 200px; overflow: clip; }
  .all { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: 10px 14px; }
  figure { margin: 0; min-width: 0; }
  /* One image is shown at most this large, whatever its size is. Its size stands below, and the saved file has all of it. */
  .one { max-width: 560px; }
  /* A line below each image is 36 px high, and 10 px are between the rows. */
  img { display: block; max-width: 100%; max-height: calc((100cqh - 10px * (var(--rows) - 1)) / var(--rows) - 37px); border-radius: 6px; }
  figcaption { display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 32px; margin-top: 4px; font-size: 13px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .muted { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  button { flex: none; }
  .one figcaption { justify-content: flex-start; }
  .many button { margin-left: -15px; }
</style>
