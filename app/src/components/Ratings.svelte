<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Rating } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** What was rated, so that one can look at it and forget it. */
  let { app }: { app: App } = $props();
  const text = strings.ratings;
  let all = $state.raw<Rating[] | null>(null);
  let place = $state('');
  const load = () => app.attempt(async () => { all = await app.backend.ratings(); });
  void load();
  async function forget(id: string) {
    await app.attempt(() => app.backend.removeRating(id));
    const open = app.chat?.messages.find((m) => m.id === id);
    if (open) open.rated = undefined;
    await load();
  }
  const about = (r: Rating) => [...r.reasons.map((one) => text.reasons[one]), r.note].filter(Boolean).join('. ');
</script>

{#if all?.length}
  <details>
    <summary>{text.list(all.length)}</summary>
    <ul class="scroll" data-content>
      {#each all as one (one.id)}
        <li><Icon name={one.good ? 'good' : 'bad'} /><span class="what"><span>{one.question}</span>{#if !one.good}<span class="muted">{one.all ? text.forAll : text.forLike}{about(one) ? `: ${about(one)}` : ''}</span>{/if}</span>
          <button class="plain icon" aria-label={text.remove(one.question)} title={text.remove(one.question)} onclick={() => forget(one.id)}><Icon name="close" /></button></li>
      {/each}
    </ul>
    <button onclick={() => app.attempt(async () => { place = await app.backend.exportRatings(); })}>{text.export}</button>
    <p class="muted" role="status">{place ? text.exported(place) : text.exportHelp}</p>
  </details>
{:else if all}<p class="muted">{text.none}</p>{/if}

<style>
  details, p { padding: 12px 0 0; border-top: 1px solid var(--line); }
  summary { width: fit-content; cursor: pointer; }
  ul { max-height: 360px; list-style: none; margin: 10px 0 12px; padding: 0; }
  li { display: flex; align-items: center; gap: 12px; min-height: 46px; border-top: 1px solid var(--line); }
  li > :global(svg) { flex: none; color: var(--muted); }
  .what { flex: 1; min-width: 0; display: grid; }
  .what > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .muted { font-size: 13px; }
  details p { padding: 6px 0 0; border: 0; }
</style>
