<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import Progress from '../components/Progress.svelte';
  import Sign from '../components/Sign.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { PastDownload } from '../lib/backend/types.ts';
  import { progressOf } from '../lib/coming.ts';
  import { age, clockTime, date, size, partOf } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  /** Everything that was downloaded, the newest first, with what is on its way at the top. Clearing it never deletes a file. */
  let { app }: { app: App } = $props();
  const text = strings.history;
  let past = $state.raw<PastDownload[]>([]);
  let wanted = $state('');
  const running = $derived(app.downloads.filter((d) => d.state === 'downloading' || d.state === 'checking'));
  // One that ends moves from the running ones to the past.
  const count = $derived(running.map((d) => d.id).join());
  $effect(() => { void count; void app.backend.downloadHistory().then((all) => (past = all), () => {}); });
  const found = $derived(past.filter((d) => `${d.name} ${d.repo}`.toLowerCase().includes(wanted.trim().toLowerCase())));
  const days = $derived.by(() => {
    const groups: { name: string; all: PastDownload[] }[] = [];
    for (const one of found) { const when = age(one.at); const name = when === 'older' ? date(one.at) : strings.chats[when]; if (groups.at(-1)?.name === name) groups.at(-1)!.all.push(one); else groups.push({ name, all: [one] }); }
    return groups;
  });
  const forImages = (one: PastDownload) => one.modelId.startsWith('Images/');
  const there = (one: PastDownload) => (forImages(one) ? app.imageModels : app.models).some((m) => m.id === one.modelId);
  async function forget(id: number | null) { if (await app.attempt(() => app.backend.forgetDownload(id))) past = id === null ? [] : past.filter((d) => d.id !== id); }
  const link = (repo: string) => `https://huggingface.co/${repo}`;
</script>

<div class="page">
  <header>
    <h1>{strings.nav.history}</h1>
    {#if past.length}<input type="search" aria-label={text.search} placeholder={text.search} bind:value={wanted} /><button onclick={() => forget(null)}>{text.clear}</button>{/if}
  </header>
  {#if !running.length && !past.length}
    <div class="centre"><Sign of="history" size={44} /><h2>{text.none}</h2><p class="muted">{text.what}</p><button class="primary" onclick={() => app.findModels('chat')}>{strings.memory.find}</button></div>
  {:else}
    <div class="scroll"><div class="column">
      {#if running.length}
        <section><h2>{text.now}</h2>
          {#each running as one (one.id)}
            <div class="card" data-content>
              <span class="sign busy"><Icon name="downloads" /></span>
              <div class="words"><span class="name">{one.name}</span><span class="muted">{one.repo.split('/')[0]}</span>
                <Progress value={one.done} max={one.total} label={one.name} moves={one.speed > 0} high={4} />
                <span class="muted ends"><span>{partOf(one.done, one.total)}</span><span>{progressOf(one)}</span></span></div>
              <button onclick={() => app.attempt(() => app.backend.cancelDownload(one.id))}>{strings.downloads.cancel}</button>
            </div>
          {/each}
        </section>
      {/if}
      {#each days as day (day.name)}
        <section><h2>{day.name}</h2>
          {#each day.all as one (one.id)}
            {const here = $derived(there(one))}
            {const gone = $derived(one.state === 'done' && !here)}
            <div class={['card', { gone }]} data-content>
              <span class={['sign', one.state === 'failed' ? 'bad' : { good: here }]}><Icon name={one.state === 'done' ? (gone ? 'remove' : 'check') : one.state === 'failed' ? 'warning' : 'close'} /></span>
              <div class="words"><span class="name"><span>{one.name}</span>{#if gone}<span class="state">{text.deleted}</span>{:else if one.state !== 'done'}<span class={['state', { error: one.state === 'failed' }]}>{text.states[one.state]}</span>{/if}</span>
                <span class="muted">{one.repo.split('/')[0]}, {size(one.bytes)}, {clockTime(one.at)}</span>{#if one.error}<span class="error">{one.error}</span>{/if}</div>
              {#if here && one.state === 'done'}<button onclick={() => { if (forImages(one)) app.drawWith(one.modelId); else app.use(one.modelId); }}>{forImages(one) ? strings.images.use : strings.downloads.load}</button>
              {:else}<button onclick={() => app.attempt(() => forImages(one) ? app.backend.downloadImage(one.repo, one.file) : app.backend.download(one.repo, one.file, one.withHelper))}>{text.again}</button>{/if}
              <a class="plain icon" href={link(one.repo)} target="_blank" rel="noopener noreferrer" aria-label={strings.models.page} title={strings.models.page}><Icon name="globe" /></a>
              <button class="plain icon" aria-label={text.forget(one.name)} title={text.forgetOne} onclick={() => forget(one.id)}><Icon name="close" /></button>
            </div>
          {/each}
        </section>
      {:else}{#if wanted}<p class="muted">{strings.chats.nothing}</p>{/if}{/each}
    </div></div>
  {/if}
</div>

<style>
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 10px 16px 10px 20px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; }
  header input { flex: 0 1 320px; min-width: 0; }
  .scroll { flex: 1; min-height: 0; }
  .column { max-width: 820px; margin: 0 auto; padding: 20px 24px 40px; }
  section + section { margin-top: 26px; }
  h2 { margin-bottom: 8px; font-size: 14px; font-weight: 400; color: var(--muted); }
  .centre h2 { margin: 0; font-size: 28px; font-weight: 600; color: var(--text); }
  .card { display: flex; align-items: center; gap: 8px; min-height: 66px; padding: 10px 10px 10px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
  .card + .card { margin-top: 8px; }
  .sign { flex: none; display: grid; margin-right: 8px; color: var(--muted); }
  .sign :global(svg) { width: 20px; height: 20px; }
  .good, .busy { color: var(--action); }
  .bad { color: var(--danger); }
  .words { flex: 1; min-width: 0; display: grid; gap: 1px; }
  .name { display: flex; gap: 10px; font-weight: 600; }
  .name > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gone .name > span:first-child { color: var(--muted); text-decoration: line-through; }
  .state { flex: none; font-weight: 400; font-size: 14px; color: var(--muted); }
  .muted, .error { font-size: 13px; font-variant-numeric: tabular-nums; }
  .words :global(.bar) { margin: 5px 0 3px; }
  .ends { display: flex; justify-content: space-between; gap: 12px; }
  .card > :is(button, a) { flex: none; }
  .card a { display: grid; place-items: center; width: 34px; height: 32px; color: var(--muted); }
  .card .icon { color: var(--muted); }
  @media (max-width: 860px) { header { flex-wrap: wrap; } .card { flex-wrap: wrap; } .words { flex: 1 1 200px; } }
</style>
