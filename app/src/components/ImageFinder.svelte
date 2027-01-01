<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { ImageRepo, ImageRepoFile } from '../lib/backend/types.ts';
  import { count, fitOf, size } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import FitTag from './FitTag.svelte';
  import Icon from './Icon.svelte';

  /** Image models: those on this PC, and those of Hugging Face that run here. */
  let { app, query }: { app: App; /** Given on the page Find models, which has the search at its top and shows what is on this PC elsewhere. */ query?: string } = $props();
  const text = strings.images;
  let typed = $state('');
  const wanted = $derived(query ?? typed);
  let found = $state.raw<ImageRepo[] | null>(null);
  let problem = $state('');
  let opened = $state('');
  let files = $state.raw<ImageRepoFile[] | null>(null);
  let asking = $state('');
  const gpu = $derived(app.status?.memoryTotal ?? 0);
  const ram = $derived(app.status?.ramTotal ?? 0);
  const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const coming = (repo: string, path: string) => app.downloads.find((d) => d.id === `${repo}/${path}` && (d.state === 'downloading' || d.state === 'checking'));
  const here = (repo: string, path: string) => app.imageModels.find((m) => !m.missing && m.id === `Images/${repo.split('/')[1]}/${path.split('/').at(-1)}`);

  $effect(() => {
    const words = wanted;
    const soon = setTimeout(() => {
      found = null; problem = '';
      app.backend.imageRepos(words).then((all) => { if (words === wanted) found = all; }, (error: unknown) => { if (words === wanted) problem = message(error); });
    }, words ? 400 : 0);
    return () => clearTimeout(soon);
  });
  function open(repo: string) {
    files = null; problem = '';
    opened = opened === repo ? '' : repo;
    if (opened) app.backend.imageFiles(repo).then((all) => { if (opened === repo) files = all; }, (error: unknown) => { if (opened === repo) problem = message(error); });
  }
</script>

{#if query === undefined && app.imageModels.length}
  <h3>{text.here}</h3>
  <ul>{#each app.imageModels as one (one.id)}<li data-content>
    <span class="words"><span class="name">{one.name}</span><span class="muted">{one.family}, {size(one.bytes)}{one.missing ? `, ${text.part}` : ''}</span></span>
    {#if asking === one.id}<span class="sure"><span>{strings.downloads.sure}</span><button onclick={() => (asking = '')}>{strings.downloads.keep}</button><button class="danger" onclick={() => { asking = ''; void app.attempt(() => app.backend.removeImageModel(one.id)); }}>{strings.downloads.yes}</button></span>
    {:else}<button class="plain icon" aria-label={text.remove(one.name)} title={strings.downloads.remove} onclick={() => (asking = one.id)}><Icon name="remove" /></button>{/if}
  </li>{/each}</ul>
{/if}
{#if query === undefined}<input class="search" type="search" aria-label={strings.models.search} placeholder={strings.models.search} bind:value={typed} />{/if}
{#if problem}<p class="error" role="alert">{problem}</p>
{:else if !found}<p class="muted">{strings.models.searching}</p>
{:else if !found.length}<p class="muted">{strings.models.none}</p>{/if}
<ul>{#each found ?? [] as repo (repo.id)}<li class="repo" data-content>
  <button class="plain line" aria-expanded={opened === repo.id} onclick={() => open(repo.id)}>
    <span class="words"><span class="name">{repo.name}</span><span class="muted">{repo.publisher}, {repo.family}, {strings.models.downloads(count(repo.downloads))}</span></span>
    <span class="muted">{text.from(size(repo.smallest))}</span>
  </button>
  {#if opened === repo.id}
    <div class="files">
      <p class="muted">{repo.licence ? `${strings.downloads.licence}: ${repo.licence}. ` : ''}<a href={`https://huggingface.co/${repo.id}`} target="_blank" rel="noopener noreferrer">{strings.models.page}</a></p>
      {#if !files}<p class="muted">{strings.models.loading}</p>{/if}
      {#each files ?? [] as file (file.path)}
        {const fit = $derived(fitOf(file.bytes + file.extra, gpu, ram))}
        <div class="file"><span class="words"><span class="name">{file.path.split('/').at(-1)}</span><span class="muted">{size(file.bytes)}{file.extra ? `, ${text.extra(size(file.extra))}` : ''}</span></span>
          {#if app.status}<FitTag {fit} />{/if}
          {#if here(repo.id, file.path)}<button onclick={() => app.drawWith(here(repo.id, file.path)!.id)}>{text.use}</button>
          {:else if coming(repo.id, file.path)}<button onclick={() => app.visit('history')}>{strings.models.show}</button>
          {:else}<button disabled={fit === 'none'} onclick={() => app.attempt(() => app.backend.downloadImage(repo.id, file.path))}>{strings.models.download}</button>{/if}
        </div>
      {/each}
    </div>
  {/if}
</li>{/each}</ul>

<style>
  h3 { margin: 0 0 4px; font-size: 13px; font-weight: 400; color: var(--muted); }
  ul { margin: 0 0 18px; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 10px; min-height: 52px; border-bottom: 1px solid var(--line); }
  li.repo { display: block; }
  .search { width: 100%; margin-bottom: 8px; }
  .words { flex: 1; min-width: 0; display: grid; text-align: left; }
  .words > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name { font-weight: 600; }
  .words .muted { font-size: 13px; }
  .line { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; padding: 6px 8px; margin: 0; border-radius: 0; }
  .line > .muted { flex: none; font-size: 13px; }
  .files { padding: 4px 8px 12px 20px; }
  .files p { font-size: 13px; margin-bottom: 4px; }
  .file { display: flex; align-items: center; gap: 12px; min-height: 48px; }
  .file .name { font-weight: 400; }
  .sure { display: flex; align-items: center; gap: 8px; }
</style>
