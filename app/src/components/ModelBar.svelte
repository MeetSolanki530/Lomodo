<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import ModelMenu from './ModelMenu.svelte';

  /** The top of a page that talks with a model: the model at the left, and beside it what the page is about. */
  let { app, of, children }: { app: App; of: 'chat' | 'talk'; children?: Snippet } = $props();
</script>

<header><ModelMenu {app} {of} />{@render children?.()}</header>

<style>
  header { user-select: none; flex: none; display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 0 12px 0 10px; }
</style>
