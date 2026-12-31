<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';

  /** Things that are in use, each with a button that takes it away. */
  let { items, remove, onremove }: { items: { key: string; name: string; icon: IconName; note?: string }[]; remove: (name: string) => string; onremove: (key: string) => void } = $props();
</script>

<ul data-content>{#each items as { key, name, icon, note } (key)}<li><Icon name={icon} /><span>{name}</span>{#if note}<span class="muted">{note}</span>{/if}<button type="button" class="plain icon" aria-label={remove(name)} title={remove(name)} onclick={() => onremove(key)}><Icon name="close" /></button></li>{/each}</ul>

<style>
  ul { display: flex; flex-wrap: wrap; gap: 6px; list-style: none; margin: 0; padding: 4px 0 0; }
  li { display: flex; align-items: center; gap: 7px; max-width: 100%; height: 30px; padding: 0 1px 0 9px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; font-size: 13px; }
  li > :global(svg) { width: 16px; height: 16px; flex: none; color: var(--action); }
  li span:first-of-type { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  button { width: 26px; min-height: 26px; color: var(--muted); }
  button :global(svg) { width: 14px; height: 14px; }
</style>
