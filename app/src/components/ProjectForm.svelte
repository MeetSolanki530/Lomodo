<script lang="ts">
  import { tick } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Project } from '../lib/backend/types.ts';
  import { accept, readText } from '../lib/reading.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import Sheet from './Sheet.svelte';

  /** Makes a project, or changes its name, colour and instructions. */
  let { app, project, onclose, onmade }: { app: App; project?: Project; onclose: () => void; onmade?: (id: string) => void } = $props();
  const text = strings.projects;
  /** Green, amber and red mean something else in this app. */
  const colours = ['#5b8fd6', '#a878d0', '#3f9fab', '#cf6fa4', '#b07a4e', '#8a918c'];
  // svelte-ignore state_referenced_locally
  const key = `project ${project?.id ?? 'new'}`;
  /** Left by mistake, such as by a click beside the window. Cancel throws it away. */
  // svelte-ignore state_referenced_locally
  const left = app.forms.get(key) as { name: string; colour: string; instructions: string } | undefined;
  // svelte-ignore state_referenced_locally
  let name = $state(left?.name ?? project?.name ?? '');
  // svelte-ignore state_referenced_locally
  let colour = $state(left?.colour ?? project?.colour ?? colours[app.projects.length % colours.length]!);
  // svelte-ignore state_referenced_locally
  let instructions = $state(left?.instructions ?? project?.instructions ?? '');
  $effect(() => { if (name !== (project?.name ?? '') || instructions !== (project?.instructions ?? '')) app.forms.set(key, { name, colour, instructions }); else app.forms.delete(key); });
  function drop() { onclose(); void tick().then(() => app.forms.delete(key)); }
  let files = $state.raw<File[]>([]);
  let notes = $state<string[]>([]);
  let busy = $state(false);
  let picker = $state<HTMLInputElement>();
  const focus = (input: HTMLInputElement) => input.focus();
  const add = (more: Iterable<File>) => { files = [...files, ...[...more].filter((f) => !files.some((g) => g.name === f.name))]; };

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    busy = true;
    const next: Project = { skills: [], files: [], ...(project ? $state.snapshot(project) as Project : {}), id: project?.id ?? crypto.randomUUID(), name: name.trim(), colour, instructions: instructions.trim() };
    if (await app.saveProject(next)) {
      notes = [];
      for (const file of files) try { await app.backend.addProjectFile(next.id, await readText(file)); } catch (error) { notes.push((error as Error).message); }
      files = [];
      onmade?.(next.id);
      app.toasts.tell(strings.toasts.saved(next.name));
      // Not as the problem of a page, because this leads to another page, which would hide it.
      if (notes.length) app.toasts.tell(notes.join(' '), 'error');
      drop();
    }
    busy = false;
  }
</script>

<Sheet title={project ? text.edit : text.create} close={text.close} {onclose}>
  <form id="project" onsubmit={save}>
    <label>{text.name}<input bind:value={name} maxlength="60" placeholder={text.nameHint} {@attach focus} /></label>
    <fieldset><legend>{text.colour}</legend><div class="colours">{#each colours as one, i (one)}<label title={text.colourOf(i + 1)} class={['sign', { chosen: one === colour }]} style:--of={one}><input type="radio" name="colour" value={one} bind:group={colour} aria-label={text.colourOf(i + 1)} /><Icon name="project" /></label>{/each}</div></fieldset>
    <label>{text.instructionsHelp}<textarea bind:value={instructions} maxlength="20000" placeholder={text.instructionsHint}></textarea></label>
    {#if !project}
      <!-- svelte-ignore a11y_no_static_element_interactions (the button does the same) -->
      <div class="drop" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); add(e.dataTransfer?.files ?? []); }}>
        <Icon name="folder" /><p>{#if files.length}<span class="picked" data-content>{#each files as file (file.name)}<button type="button" title={text.takeOut(file.name)} aria-label={text.takeOut(file.name)} onclick={() => (files = files.filter((f) => f !== file))}><span>{file.name}</span><Icon name="close" /></button>{/each}</span>{:else}<span>{text.drop}</span><span class="muted">{text.kinds}</span>{/if}</p><button type="button" onclick={() => picker!.click()}>{text.choose}</button>
      </div>
      <input bind:this={picker} type="file" multiple hidden {accept} onchange={() => { add(picker!.files ?? []); picker!.value = ''; }} />
    {/if}
  </form>
  {#snippet foot()}<button type="button" onclick={drop}>{text.cancel}</button><button class="primary" form="project" disabled={!name.trim() || busy}>{project ? text.save : text.make}</button>{/snippet}
</Sheet>

<style>
  form { display: grid; gap: 16px; }
  .picked { display: flex; flex-wrap: wrap; gap: 6px; }
  .picked button { max-width: 100%; min-height: 28px; padding: 0 6px 0 10px; gap: 4px; font-size: 13px; }
  .picked span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  legend { padding: 0; margin-bottom: 5px; font-size: 13px; color: var(--muted); }
  .colours { display: flex; flex-wrap: wrap; gap: 8px; }
  .colours label { display: grid; place-items: center; width: 40px; height: 40px; border: 1px solid var(--line); border-radius: 4px; }
  .colours label.chosen { background: var(--selected); border-color: var(--action); }
  .colours label:has(:focus-visible) { outline: 2px solid var(--action); outline-offset: 2px; }
  .colours input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .drop { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border: 1px dashed var(--line-strong); border-radius: 4px; }
  .drop > :global(svg) { flex: none; }
  .drop p { flex: 1; min-width: 0; display: grid; overflow-wrap: anywhere; }
  .drop .muted { font-size: 13px; }
</style>
