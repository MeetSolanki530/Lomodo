<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** A button that opens the skills to choose one. */
  let { app, label, without, onpick }: { app: App; label: string; without: string[]; onpick: (name: string) => void } = $props();
  const text = strings.skills;
  const id = $props.id();
  let menu: HTMLElement;
  const free = $derived(app.skills.filter((s) => s.on && !without.includes(s.name)));
</script>

<button type="button" class="plain opener" popovertarget={id}><Icon name="plus" />{label}</button>
<div {id} class="menu scroll" popover aria-label={label} bind:this={menu}>
  {#each free as skill (skill.name)}<button type="button" class="plain row" onclick={() => { menu.hidePopover(); onpick(skill.name); }}><Icon name="skills" /><span data-content><span>{skill.name}</span><span class="muted">{skill.description}</span></span></button>{/each}
  <button type="button" class="plain row" onclick={() => { menu.hidePopover(); app.skill = ''; app.screen = 'skills'; }}><Icon name="plus" /><span><span>{text.newOne}</span><span class="muted">{text.newHelp}</span></span></button>
</div>

<style>
  .menu[popover] { width: 340px; max-height: 50vh; overflow-y: auto; }
  .row { padding: 6px 10px; }
  .row :global(svg) { flex: none; }
  .row > span { display: grid; min-width: 0; }
  .row .muted { font-size: 13px; overflow: hidden; text-overflow: ellipsis; }
</style>
