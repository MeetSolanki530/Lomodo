<script lang="ts">
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** Who speaks the answers in a call: the model itself, or a voice of Windows. */
  let { own }: { own: boolean } = $props();
</script>

<span class={['tag', { own }]}><Icon name="speaker" />{own ? strings.talk.ownVoice : strings.talk.windowsVoice}</span>

<style>
  .tag { display: inline-flex; align-items: center; gap: 4px; padding: 0 7px 0 5px; border: 1px solid var(--line); border-radius: 4px; font-size: 12px; font-weight: 400; line-height: 18px; white-space: nowrap; vertical-align: 1px; color: var(--muted); }
  .own { border-color: var(--action); color: var(--action); }
  .tag :global(svg) { width: 13px; height: 13px; }
</style>
