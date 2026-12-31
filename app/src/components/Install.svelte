<script lang="ts">
  import { strings } from '../lib/strings.ts';
  import CopyButton from './CopyButton.svelte';
  import type { Language } from '../lib/examples.ts';
  import { RUNTIMES, installOf } from '../lib/packages.ts';

  /** What must be installed before the code below runs. */
  let { code, language }: { code: string; language: Language } = $props();
  const line = $derived(language === 'curl' ? '' : installOf(code, language));
</script>

{#if language !== 'curl'}
  <div class="install"><span class="muted">{line ? strings.api.first(RUNTIMES[language]) : strings.api.nothing(RUNTIMES[language])}</span>
    {#if line}<span class="line"><code data-content>{line}</code><CopyButton label={strings.api.install} value={line} /></span>{/if}</div>
{/if}

<style>
  .install { display: grid; gap: 4px; margin-bottom: 12px; font-size: 13px; }
  .line { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 2px 0 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; }
  code { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .line :global(button) { flex: none; width: 28px; min-height: 28px; border-color: transparent; }
</style>
