<script lang="ts">
  import type { Run } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import SoundPlayer from '../SoundPlayer.svelte';

  /** Pictures and sounds of a run, by their references. */
  let { run, refs }: { run: Run; refs: string[] } = $props();
  const files = $derived(refs.map((ref) => run.media[Number(ref.slice('media:'.length))] ?? ''));
</script>

{#if refs.length}
  <div class="media">
    {#each files as file}
      {#if file.startsWith('data:image/')}<img src={file} alt={strings.chat.attached} />
      {:else if file && !/^https?:/.test(file)}<SoundPlayer src={file.startsWith('data:') ? file : `data:audio/wav;base64,${file}`} />{/if}
    {/each}
  </div>
{/if}

<style>
  .media { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  img { max-width: 100%; max-height: 160px; border-radius: 4px; border: 1px solid var(--line); }
</style>
