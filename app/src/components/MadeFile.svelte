<script lang="ts">
  import { calledBy } from '../lib/artifacts.ts';
  import type { ChatFile } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** A file that the model made. It opens beside the chat, and lies in the library. */
  let { file, open = false, edited = false, onopen, onsave }: { file: ChatFile; open?: boolean; /** Changed in the app, where it is kept. It is exported from the open artifact. */ edited?: boolean; onopen: () => void; onsave: (file: ChatFile) => Promise<string | null> } = $props();
  const text = strings.chat;
  const name = $derived(calledBy(file.name, file.as));
  let place = $state<string | null>(null);
</script>

<div class={['made', { open }]}>
  <div class="line">
    <button class="plain name" aria-pressed={open} aria-label={strings.artifacts.open(name)} onclick={onopen}><Icon name="file" /><span>{edited ? text.newVersion(name) : name}</span></button>
    {#if !edited}<button class="opener" aria-label={text.saveFile(name)} onclick={async () => (place = await onsave(file))}><Icon name="downloads" />{text.saveCode}</button>{/if}
  </div>
  {#if place}<p class="muted" role="status">{text.savedAt(place)}</p>{/if}
</div>

<style>
  .made { max-width: 560px; margin-top: 12px; border: 1px solid var(--line); border-radius: 4px; }
  .made.open { border-color: var(--action); }
  .line { display: flex; align-items: center; gap: 7px; min-height: 46px; padding: 6px 7px 6px 5px; }
  .name { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 8px; font-weight: 600; text-align: left; white-space: normal; }
  .name > :global(svg) { flex: none; }
  .name span { min-width: 0; overflow-wrap: anywhere; }
  .line > button { flex-shrink: 0; }
  .line > .name { flex-shrink: 1; }
  p { padding: 0 12px 10px; font-size: 13px; overflow-wrap: anywhere; }
</style>
