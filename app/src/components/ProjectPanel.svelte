<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Project } from '../lib/backend/types.ts';
  import { accept, readText, roomFor } from '../lib/reading.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import SkillChips from './SkillChips.svelte';
  import SkillMenu from './SkillMenu.svelte';
  import ToolChips from './ToolChips.svelte';
  import ToolMenu from './ToolMenu.svelte';

  /** What the model knows in every chat of a project. */
  let { app, project, onedit, covers = false }: { app: App; project: Project; onedit: () => void; /** In a small window it lies over the page, instead of below it. */ covers?: boolean } = $props();
  const text = strings.projects;
  let picker: HTMLInputElement;
  let notes = $state<string[]>([]);
  let busy = $state(false);
  let over = $state(false);
  const number = (n: number) => n.toLocaleString('en');
  const room = $derived(roomFor(app.context));
  const used = $derived(project.files.filter((f) => f.used).reduce((n, f) => n + f.tokens, 0));
  const save = (change: Partial<Project>) => app.saveProject({ ...$state.snapshot(project) as Project, ...change });

  async function add(files: Iterable<File>) {
    [notes, over, busy] = [[], false, true];
    for (const file of files) try { await app.backend.addProjectFile(project.id, await readText(file)); } catch (error) { notes.push((error as Error).message); }
    busy = false;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the button does the same) -->
<aside class={['scroll', { over, covers }]} aria-label={text.details} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) over = false; }} ondrop={(e) => { e.preventDefault(); void add(e.dataTransfer?.files ?? []); }} {@attach edge('project', { side: 'left', least: 260 })}>
  <section>
    <div class="top"><h2>{text.instructions}</h2><button class="plain icon" aria-label={text.write} title={text.write} onclick={onedit}><Icon name="edit" /></button></div>
    {#if project.instructions}<p class="said" data-content>{project.instructions}</p>{:else}<p class="muted">{text.noInstructions}</p>{/if}
  </section>
  <section>
    <div class="top"><h2>{text.files}</h2><button class="plain opener" disabled={busy} onclick={() => picker.click()}><Icon name="plus" />{text.addFiles}</button></div>
    <input bind:this={picker} type="file" multiple hidden {accept} onchange={() => { void add(picker.files ?? []); picker.value = ''; }} />
    {#if project.files.length}
      <ul data-content>{#each project.files as file (file.id)}
        <li><label title={text.use(file.name)}><input type="checkbox" aria-label={text.use(file.name)} checked={file.used} onchange={(e) => save({ files: project.files.map((f) => (f.id === file.id ? { ...f, used: e.currentTarget.checked } : f)) })} /><span class="name">{file.name}</span></label><span class="muted">{strings.files.tokens(file.tokens)}</span>
          <button class="plain icon" aria-label={strings.files.remove(file.name)} title={strings.files.remove(file.name)} onclick={() => app.attempt(() => app.backend.removeProjectFile(project.id, file.id))}><Icon name="close" /></button></li>
      {/each}</ul>
      <div class="bar" aria-hidden="true"><i class={{ much: used > room }} style:width="{Math.min(100, (100 * used) / room)}%"></i></div>
      <p class={used > room ? 'error' : 'muted'} role={used > room ? 'alert' : undefined}>{used > room ? text.tooMuch(number(used), number(room)) : text.room(number(used), number(room))}</p>
    {:else}<p class="muted">{text.noFiles}</p>{/if}
    {#each notes as note}<p class="error" role="alert">{note}</p>{/each}
  </section>
  <section>
    <div class="top"><h2>{text.skills}</h2><SkillMenu {app} label={text.addSkill} without={project.skills} onpick={(name) => save({ skills: [...project.skills, name] })} /></div>
    {#if project.skills.length}<SkillChips {app} names={project.skills} onremove={(name) => save({ skills: project.skills.filter((s) => s !== name) })} />{:else}<p class="muted">{text.noSkills}</p>{/if}
  </section>
  <section>
    <div class="top"><h2>{strings.tools.inProject}</h2><ToolMenu {app} label={strings.tools.add} without={project.tools ?? []} onpick={(key) => save({ tools: [...project.tools ?? [], key] })} /></div>
    {#if project.tools?.length}<ToolChips keys={project.tools} onremove={(key) => save({ tools: project.tools!.filter((t) => t !== key) })} />{:else}<p class="muted">{strings.tools.none}</p>{/if}
  </section>
</aside>

<style>
  aside { flex: none; width: 340px; padding: 16px 20px; border-left: 1px solid var(--line); }
  aside.over { background: var(--hover); }
  section + section { margin-top: 22px; }
  .top { display: flex; align-items: center; justify-content: space-between; min-height: 32px; margin-right: -10px; }
  p { font-size: 13px; }
  .said { font-size: 15px; white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 8; line-clamp: 8; -webkit-box-orient: vertical; overflow: hidden; }
  ul { list-style: none; margin: 4px 0 0; padding: 0; }
  li { display: flex; align-items: center; gap: 6px; min-height: 38px; border-top: 1px solid var(--line); margin-right: -10px; }
  li label { flex: 1; min-width: 0; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li .muted { font-size: 13px; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .bar { height: 4px; margin: 10px 0 8px; background: var(--line); }
  .bar i { display: block; height: 100%; background: var(--action); }
  .bar .much { background: var(--danger); }
  .error { margin-top: 8px; overflow-wrap: anywhere; }
  @media (max-width: 1000px) { aside:not(.covers) { width: 100%; border-left: 0; border-top: 1px solid var(--line); overflow: visible; } }
  @media (max-width: 860px) { .covers { position: absolute; z-index: 3; inset: 0 0 0 auto; width: min(340px, 100%) !important; background: var(--surface); box-shadow: var(--shadow); } .covers.over { background: var(--hover); } }
</style>
