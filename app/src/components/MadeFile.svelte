<script lang="ts">
  import { colour } from '../lib/code.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** A file that the model made. Nothing is on the disk until it is saved. */
  let { file, onsave }: { file: { name: string; text: string }; onsave: (file: { name: string; text: string }) => Promise<string | null> } = $props();
  const text = strings.chat;
  let open = $state(false);
  let place = $state<string | null>(null);
  const type = $derived(/\.(\w+)$/.exec(file.name)?.[1]?.toLowerCase() ?? '');
</script>

<div class="made">
  <div class="line">
    <Icon name="file" /><span class="name">{file.name}</span>
    <button class="plain" aria-expanded={open} aria-label={open ? text.hideFile(file.name) : text.showFile(file.name)} title={open ? text.hideFile(file.name) : text.showFile(file.name)} onclick={() => (open = !open)}><Icon name={open ? 'hidden' : 'eye'} /></button>
    <button class="opener" aria-label={text.saveFile(file.name)} onclick={async () => (place = await onsave(file))}><Icon name="downloads" />{text.saveCode}</button>
  </div>
  {#if place}<p class="muted" role="status">{text.savedAt(place)}</p>{/if}
  {#if open}<pre class="scroll">{@html colour(file.text, type)}</pre>{/if}
</div>

<style>
  .made { max-width: 560px; margin-top: 12px; border: 1px solid var(--line); border-radius: 4px; }
  .line { display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 6px 7px 6px 12px; }
  .line > :global(svg) { flex: none; }
  .name { flex: 1; min-width: 0; font-weight: 600; overflow-wrap: anywhere; }
  .line button.plain { display: grid; place-items: center; width: 32px; padding: 0; }
  p { padding: 0 12px 10px; font-size: 13px; overflow-wrap: anywhere; }
  pre { max-height: 360px; margin: 0; padding: 12px; border-top: 1px solid var(--line); background: var(--code); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
</style>
