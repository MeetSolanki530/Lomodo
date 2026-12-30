<script lang="ts">
  import ChatView from '../components/ChatView.svelte';
  import Icon from '../components/Icon.svelte';
  import ProjectForm from '../components/ProjectForm.svelte';
  import ProjectPanel from '../components/ProjectPanel.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  let details = $state(false);
  let editing = $state(false);
</script>

{#if app.project && app.chat}
  <div class="inside">
    <header>
      <button class="plain opener" onclick={() => app.openProject(app.project!.id)}><span class="sign" style:--of={app.project.colour}><Icon name="project" /></span><span data-content>{app.project.name}</span></button>
      <button class="plain icon" aria-label={strings.projects.details} title={strings.projects.details} aria-expanded={details} onclick={() => (details = !details)}><Icon name={details ? 'close' : 'side'} /></button>
    </header>
    <div class="work"><ChatView {app} />{#if details}<ProjectPanel {app} project={app.project} onedit={() => (editing = true)} />{/if}</div>
  </div>
  {#if editing}<ProjectForm {app} project={app.project} onclose={() => (editing = false)} />{/if}
{:else}<ChatView {app} />{/if}

<style>
  .inside { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 12px 0 14px; border-bottom: 1px solid var(--line); }
  .sign { display: grid; }
  .work { flex: 1; min-height: 0; display: flex; }
</style>
