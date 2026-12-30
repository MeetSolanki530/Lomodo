<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import ChatRow from './ChatRow.svelte';
  import Icon from './Icon.svelte';
  import ProjectForm from './ProjectForm.svelte';

  /** The projects in the side panel. The one that is open shows its chats. */
  let { app, onopen }: { app: App; onopen: () => void } = $props();
  const text = strings.projects;
  let making = $state(false);
</script>

<section aria-label={text.heading}>
  <header><h2>{text.heading}</h2><button class="plain icon" aria-label={text.create} title={text.create} onclick={() => (making = true)}><Icon name="plus" /></button></header>
  {#if app.projects.length}
    <ul>
      {#each app.projects as project (project.id)}
        {const open = $derived(app.project?.id === project.id && (app.screen === 'project' || app.screen === 'chat'))}
        <li><button class={['plain', { open: app.screen === 'project' && open }]} data-content aria-current={app.screen === 'project' && open ? 'page' : undefined} title={project.name} onclick={() => { void app.openProject(project.id); onopen(); }}><span class="sign" style:--of={project.colour}><Icon name="project" /></span><span class="name">{project.name}</span></button></li>
        {#if open && app.screen === 'chat'}{#each app.chats.filter((c) => c.project === project.id && !c.call) as chat (chat.id)}<ChatRow {app} {chat} inner {onopen} />{/each}{/if}
      {/each}
    </ul>
  {/if}
</section>
{#if making}<ProjectForm {app} onclose={() => (making = false)} onmade={(id) => { void app.openProject(id); onopen(); }} />{/if}

<style>
  section { flex: none; max-height: 45%; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--line-strong) transparent; margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--line); }
  header { display: flex; align-items: center; padding-left: 11px; color: var(--muted); }
  h2 { flex: 1; font-size: 15px; color: var(--text); }
  ul { list-style: none; margin: 0; padding: 0; }
  li button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 0 10px; border: 0; text-align: left; }
  .open, .open:hover:not(:disabled) { background: var(--selected); }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .sign { display: grid; flex: none; }
</style>
