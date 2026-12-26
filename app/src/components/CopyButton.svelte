<script lang="ts">
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { label, value }: { label: string; value: string } = $props();
  const text = strings.api;
  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(value);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<button class="icon" aria-label={`${copied ? text.copied : text.copy}: ${label}`} title={copied ? text.copied : text.copy} onclick={copy}><Icon name={copied ? 'check' : 'copy'} /></button>
