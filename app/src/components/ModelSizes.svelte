<script lang="ts">
  import { onMount } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Repo, RepoFiles } from '../lib/backend/types.ts';
  import { count, fitOf, size } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import { bestFile } from '../lib/suggested.ts';
  import Icon from './Icon.svelte';

  /** The files of one page, and which of them fits this PC. */
  let { app, repo, onclose }: { app: App; repo: Repo; onclose: () => void } = $props();
  const text = strings.models;
  let details = $state<RepoFiles | null>(null);
  let problem = $state('');
  let path = $state('');
  let best = $state('');
  let withHelper = $state(true);

  const gpu = $derived(app.status?.memoryTotal ?? 0);
  const ram = $derived(app.status?.ramTotal ?? 0);
  const extra = $derived(withHelper || details?.transcribes || details?.reads ? (details?.helper?.bytes ?? 0) : 0);
  const file = $derived(details?.files.find((f) => f.path === path));
  const fit = $derived(file ? fitOf(file.bytes + extra, gpu, ram) : null);
  const download = $derived(app.downloads.find((d) => d.id === `${repo.id}/${path}`));
  /** The same file, downloaded before. */
  const owned = (file: string) => app.models.find((m) => m.id === `${repo.id.split('/')[1]}/${file.split('/').at(-1)}`);
  const runs = (bytes: number) => { if (details?.tiny) return text.runs.cpu; const found = fitOf(bytes + extra, gpu, ram); return found === 'split' ? `${text.runs[gpu ? 'split' : 'cpu']}, ${text.slower}` : text.runs[found]; };

  onMount(() => {
    let open = true;
    app.backend.repoFiles(repo.id).then((found) => {
      if (!open) return;
      details = found;
      // Of these none is better than another. The one for the language of this PC comes first.
      if (found.tiny) path = (found.files.find((f) => f.path.split('/').at(-1)!.split(/[-.]/).includes(navigator.language.split('-')[0]!)) ?? found.files[0])?.path ?? '';
      else best = path = bestFile(found.files, found.helper?.bytes ?? 0, gpu, ram)?.path ?? '';
    }, (error: unknown) => { if (open) problem = error instanceof Error ? error.message : String(error); });
    return () => { open = false; };
  });
</script>

<aside aria-label={text.about} {@attach edge('sizes', { side: 'left', least: 300 })}>
  <div class="scroll">
    <div class="top"><h2 data-content>{repo.name}</h2><button class="plain icon" aria-label={strings.downloads.close} title={strings.downloads.close} onclick={onclose}><Icon name="close" /></button></div>
    <p class="muted" data-content>{repo.publisher}{repo.downloads ? `, ${text.downloads(count(repo.downloads))}` : ''}</p>
    <a href={`https://huggingface.co/${repo.id}`} target="_blank" rel="noopener noreferrer">{text.page}</a>
    {#if problem}<p class="error" role="alert">{problem}</p>
    {:else if details && !details.files.length}<p class="note">{text.noFiles}</p>
    {:else if details}
      <fieldset>
        <legend>{text.versions}</legend>
        <div data-content>
          {#each details.files as option (option.path)}
            <label class="option">
              <input type="radio" bind:group={path} value={option.path} disabled={gpu > 0 && fitOf(option.bytes + extra, gpu, ram) === 'none'} />
              <span class="quant">{option.quant}</span><span class="bytes">{size(option.bytes)}</span>
              <span class="runs">{runs(option.bytes)}{#if owned(option.path)}, {text.owned}{:else if option.path === best}, {text.best}{/if}</span>
            </label>
          {/each}
        </div>
      </fieldset>
      {#if details.transcribes && !details.helper}<p class="muted note">{details.tiny ? text.tiny : text.whisper}</p>{/if}
    {:else}<p class="muted note" role="status">{text.loading}</p>{/if}
  </div>
  {#if details?.files.length}
    <div class="foot">
      {#if details.helper && !details.transcribes && !details.reads && !(file && owned(file.path))}<label><input type="checkbox" bind:checked={withHelper} />{text.helper(details.helper, size(details.helper.bytes))}</label>{/if}
      {#if fit && gpu && !details.tiny}<p class="muted">{text.fit[fit]}</p>{/if}
      {#if download?.state === 'downloading' || download?.state === 'checking'}<button onclick={() => (app.screen = 'history')}>{text.show}</button>
      {:else if file && owned(file.path)}<button class="primary" onclick={() => app.use(owned(file!.path)!.id)}>{text.load}</button>
      {:else}<button class="primary" disabled={!file || (gpu > 0 && fit === 'none')} onclick={() => app.download(repo.id, path, withHelper)}>{text.download}</button>{/if}
    </div>
  {/if}
</aside>

<style>
  aside { flex: none; width: 360px; display: flex; flex-direction: column; border-left: 1px solid var(--line); }
  .scroll { flex: 1; padding: 20px 20px 12px; }
  .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
  .top button { flex: none; margin: -3px -8px 0 0; }
  h2 { font-size: 20px; line-height: 1.3; overflow-wrap: anywhere; }
  .scroll > p { margin-top: 4px; }
  a { display: inline-block; margin-top: 6px; color: var(--action); text-underline-offset: 3px; }
  .note, .error { margin-top: 18px !important; }
  fieldset { margin-top: 20px; }
  legend { padding: 0 0 4px; font-size: 13px; color: var(--muted); }
  .option { display: grid !important; grid-template-columns: 17px minmax(0, 1fr) auto; gap: 0 10px !important; margin: 0 -10px; padding: 7px 10px; border-radius: 4px; }
  .option:hover { background: var(--ground); }
  .option:has(:checked) { background: var(--selected); }
  .option:has(:disabled) { cursor: default; background: none; }
  .option:has(:disabled) span { color: var(--muted); }
  .quant { overflow-wrap: anywhere; }
  .bytes { font-variant-numeric: tabular-nums; }
  .runs { grid-column: 2 / -1; font-size: 13px; color: var(--muted); }
  .foot { flex: none; display: grid; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--line); }
  .foot p { font-size: 13px; }
</style>
