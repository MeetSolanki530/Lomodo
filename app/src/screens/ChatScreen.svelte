<script lang="ts">
  import ChatView from '../components/ChatView.svelte';
  import Icon from '../components/Icon.svelte';
  import ModelBar from '../components/ModelBar.svelte';
  import ProjectForm from '../components/ProjectForm.svelte';
  import ProjectPanel from '../components/ProjectPanel.svelte';
  import Season from '../components/Season.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { seasonOf } from '../lib/season/days.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  let details = $state(false);
  let editing = $state(false);
  const season = seasonOf(new Date());
  /** Not for people who asked Windows for less movement. */
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
</script>

<div class="inside">
  {#if season && !calm && app.status && app.settings && !app.chat?.messages.length && !app.character}<Season {app} {season} />{/if}
  <ModelBar {app} of="chat">
    {#if app.project && app.chat}
      <button class="plain opener" onclick={() => app.openProject(app.project!.id)}><span class="sign" style:--of={app.project.colour}><Icon name="project" /></span><span data-content>{app.project.name}</span></button>
      <button class="plain icon end" aria-label={strings.projects.details} title={strings.projects.details} aria-expanded={details} onclick={() => (details = !details)}><Icon name={details ? 'close' : 'side'} /></button>
    {/if}
  </ModelBar>
  <div class="work"><ChatView {app} />{#if app.project && app.chat && details && !app.artifact}<ProjectPanel {app} project={app.project} covers onedit={() => (editing = true)} />{/if}</div>
</div>
{#if app.project && editing}<ProjectForm {app} project={app.project} onclose={() => (editing = false)} />{/if}

<style>
  .inside { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .end { margin-left: auto; }
  .sign { display: grid; }
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
</style>
