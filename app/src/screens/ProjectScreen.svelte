<script lang="ts">
  import Composer from '../components/Composer.svelte';
  import Icon from '../components/Icon.svelte';
  import ModelChoice from '../components/ModelChoice.svelte';
  import ProjectForm from '../components/ProjectForm.svelte';
  import Sheet from '../components/Sheet.svelte';
  import ProjectPanel from '../components/ProjectPanel.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Project } from '../lib/backend/types.ts';
  import { age, clockTime, date } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  /** One project: a new chat, its chats, and what the model knows in all of them. */
  let { app, project }: { app: App; project: Project } = $props();
  const text = strings.projects;
  const chats = $derived(app.chats.filter((c) => c.project === project.id && !c.call));
  const chatty = $derived(app.models.filter((m) => m.chats));
  let editing = $state(false);
  let asking = $state(false);
  let keep = $state<'keep' | 'delete'>('keep');
  const when = (time: number) => { const day = age(time); return day === 'older' ? date(time) : `${strings.chats[day]}, ${clockTime(time)}`; };
</script>

<section>
  <header>
    <span class="sign" style:--of={project.colour}><Icon name="project" /></span><h1 data-content>{project.name}</h1>
    <button class="plain icon" aria-label={text.edit} title={text.edit} onclick={() => (editing = true)}><Icon name="edit" /></button>
    <button class="plain icon" aria-label={text.remove} title={text.remove} onclick={() => { keep = 'keep'; asking = true; }}><Icon name="remove" /></button>
  </header>
  <div class="work">
    <div class="main scroll">
      <div class="column">
        {#if app.canChat || app.loading}<Composer {app} hint={text.ask(project.name)} />
        {:else if chatty.length}<ModelChoice {app} models={chatty} label={strings.chat.load} hint={strings.chat.pick} onpick={(id) => app.load(id)} />
        {:else}<p>{strings.chat.none}</p><button class="primary" onclick={() => (app.screen = 'models')}>{strings.chat.find}</button>{/if}
        <ul>
          {#each chats as chat (chat.id)}<li><button class="plain" onclick={() => app.openChat(chat.id)}><span class="title" data-content>{chat.title || strings.chats.untitled}</span><span class="muted" data-content>{when(chat.updated)}</span></button></li>
          {:else}<li class="muted none">{text.empty}</li>{/each}
        </ul>
      </div>
    </div>
    <ProjectPanel {app} {project} onedit={() => (editing = true)} />
  </div>
</section>
{#if editing}<ProjectForm {app} {project} onclose={() => (editing = false)} />{/if}
{#if asking}
  <Sheet title={text.sure(project.name)} close={text.close} width={440} onclose={() => (asking = false)}>
    {#if chats.length}
      <label class={['way', { chosen: keep === 'keep' }]}><input type="radio" name="chats" value="keep" bind:group={keep} /><span>{text.keepChats(chats.length)}<span class="muted">{text.keepHelp}</span></span></label>
      <label class={['way', { chosen: keep === 'delete' }]}><input type="radio" name="chats" value="delete" bind:group={keep} /><span>{text.dropChats}<span class="muted">{text.dropHelp}</span></span></label>
    {/if}
    <p class="muted">{text.diskHelp}</p>
    {#snippet foot()}<button type="button" onclick={() => (asking = false)}>{text.cancel}</button><button type="button" class="danger" onclick={() => { asking = false; void app.removeProject(project.id, keep); }}>{text.delete}</button>{/snippet}
  </Sheet>
{/if}

<style>
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 4px; min-height: 56px; padding: 0 16px 0 24px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; margin-left: 6px; font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sign { display: grid; }
  .work { flex: 1; min-height: 0; display: flex; }
  .main { flex: 1; min-width: 0; }
  .column { max-width: 768px; margin: 0 auto; padding: 56px 24px 24px; }
  ul { list-style: none; margin: 28px 0 0; padding: 0; }
  li { border-top: 1px solid var(--line); }
  li button { display: flex; align-items: center; gap: 16px; width: 100%; min-height: 46px; padding: 0 8px; border: 0; border-radius: 0; text-align: left; }
  .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  li .muted { font-size: 13px; font-variant-numeric: tabular-nums; }
  .none { padding: 14px 8px; }
  .way { align-items: flex-start !important; gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 4px; }
  .way.chosen { border-color: var(--action); }
  .way input { margin-top: 2px; }
  .way span { display: grid; }
  .way .muted, p.muted { font-size: 13px; }
  @media (max-width: 1000px) { .work { flex-direction: column; overflow-y: auto; } .main { overflow: visible; flex: none; } }
</style>
