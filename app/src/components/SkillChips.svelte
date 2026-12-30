<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** Skills that are used here. */
  let { app, names, onremove }: { app: App; names: string[]; onremove: (name: string) => void } = $props();
  const text = strings.skills;
  const isOff = (name: string) => !app.skills.some((s) => s.name === name && s.on);
</script>

<ul data-content>{#each names as name (name)}<li><Icon name="skills" /><span>{name}</span>{#if isOff(name)}<span class="muted">{text.off}</span>{/if}<button type="button" class="plain icon" aria-label={text.takeOff(name)} title={text.takeOff(name)} onclick={() => onremove(name)}><Icon name="close" /></button></li>{/each}</ul>

<style>
  ul { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0; padding: 4px 0 0; }
  li { display: flex; align-items: center; gap: 7px; max-width: 100%; height: 30px; padding: 0 1px 0 9px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; font-size: 13px; }
  li > :global(svg) { width: 16px; height: 16px; flex: none; color: var(--action); }
  li span:first-of-type { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  button { width: 26px; min-height: 26px; color: var(--muted); }
  button :global(svg) { width: 14px; height: 14px; }
</style>
