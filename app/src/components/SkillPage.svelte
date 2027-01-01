<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Skill } from '../lib/backend/types.ts';
  import { tokensIn } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** One skill: its text, files, and where it is used. Without a skill, the form for a new one. */
  let { app, skill }: { app: App; skill?: Skill } = $props();
  const text = strings.skills;
  // svelte-ignore state_referenced_locally
  let name = $state(skill?.name ?? '');
  // svelte-ignore state_referenced_locally
  let description = $state(skill?.description ?? '');
  // svelte-ignore state_referenced_locally
  let body = $state(skill?.text ?? '');
  let asking = $state(false);
  let place = $state('');
  let picker = $state<HTMLInputElement>();
  const mine = $derived(!skill || skill.from === 'own');
  const changed = $derived(name !== (skill?.name ?? '') || description !== (skill?.description ?? '') || body !== (skill?.text ?? ''));
  const ready = $derived(changed && name.trim() !== '' && description.trim() !== '' && body.trim() !== '');
  const tokens = $derived(tokensIn(body));
  const projects = $derived(skill ? app.projects.filter((p) => p.skills.includes(skill.name)) : []);
  const agents = $derived(skill ? app.studio.agents.filter((a) => a.tools.some((t) => t.from === 'skill' && t.name === skill.name)) : []);
  const set = (change: { on?: boolean; auto?: boolean }) => app.attempt(() => app.backend.setSkill(skill!.name, change));
  const focus = (input: HTMLInputElement) => { if (!skill) input.focus(); };
  $effect(() => { if (!app.studio.agents.length) void app.studio.load(); });

  let saving = false;
  async function save() {
    // A second press would find the name taken by the first.
    if (!ready || saving) return;
    saving = true;
    try { await write(); } finally { saving = false; }
  }
  async function write() {
    const next = { name: name.trim(), description: description.trim(), text: body.trim() };
    if (await app.attempt(() => app.backend.saveSkill(skill?.name ?? null, next))) { app.skills = await app.backend.skills(); app.skill = next.name; app.toasts.tell(strings.toasts.saved(next.name)); }
  }
  async function add(files: FileList | null) {
    for (const file of files ?? []) {
      const data = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => { const url = r.result as string; resolve(url.slice(url.indexOf(',') + 1)); }; r.onerror = () => reject(r.error); r.readAsDataURL(file); });
      await app.attempt(() => app.backend.addSkillFile(skill!.name, { path: `references/${file.name}`, data }));
    }
  }
  async function tryIt() { await app.openChat(null); await app.pick(skill!.name); }
</script>

<svelte:window onkeydown={(e) => { if (e.ctrlKey && e.key === 's') { e.preventDefault(); void save(); } }} />
<form onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <header>
    <button type="button" class="plain opener" onclick={() => (app.skill = null)}><Icon name="back" />{text.all}</button><h1 data-content>{skill?.name ?? text.create}</h1>
    {#if mine}<button class={{ primary: ready }} disabled={!ready}>{text.save}</button>{/if}
    {#if skill?.on}<button type="button" class={{ primary: !ready }} onclick={tryIt}>{text.tryIt}</button>{/if}
  </header>
  <div class="work">
    <div class="main scroll">
      {#if !mine}<p class="muted">{text.readOnly}</p>{/if}
      <label>{text.name}<input bind:value={name} maxlength="64" spellcheck="false" readonly={!mine} placeholder={text.nameHint} {@attach focus} /></label>
      <label>{text.does}<textarea class="short scroll" bind:value={description} maxlength="1024" readonly={!mine} placeholder={text.doesHint}></textarea></label>
      <label class="long"><span class="line">{text.text}<span class={{ error: tokens > 5000 }}>{text.tokens(tokens)}</span></span><textarea class="scroll" bind:value={body} readonly={!mine} placeholder={text.textHint}></textarea></label>
    </div>
    {#if skill}
      <aside class="scroll" {@attach edge('skill', { side: 'left', least: 260 })}>
        <section>
          <label class="line">{text.enabled}<input type="checkbox" role="switch" checked={skill.on} disabled={skill.problem !== undefined} onchange={(e) => set({ on: e.currentTarget.checked })} /></label>
          <label class="line">{text.auto}<input type="checkbox" role="switch" checked={skill.auto} disabled={!skill.on} onchange={(e) => set({ auto: e.currentTarget.checked })} /></label><p class="muted">{text.autoHelp}</p>
        </section>
        <section>
          <div class="line"><h2>{text.files}</h2>{#if mine}<button type="button" class="plain opener" onclick={() => picker!.click()}><Icon name="plus" />{text.addFile}</button>{/if}</div>
          <input bind:this={picker} type="file" multiple hidden onchange={() => { void add(picker!.files); picker!.value = ''; }} />
          <ul data-content>{#each skill.files as file (file.path)}<li class={{ program: file.program }}><Icon name={file.program ? 'console' : 'file'} /><span>{file.path}</span><span class="muted">{text.size(file.bytes)}</span>{#if mine}<button type="button" class="plain icon" aria-label={text.removeFile(file.path)} title={text.removeFile(file.path)} onclick={() => app.attempt(() => app.backend.removeSkillFile(skill.name, file.path))}><Icon name="close" /></button>{/if}</li>{:else}<li class="muted">{text.noFiles}</li>{/each}</ul>
        </section>
        {#if projects.length || agents.length}
          <section><h2>{text.fixed}</h2><p class="muted">{text.fixedHelp}</p>
            <ul data-content>{#each projects as project (project.id)}<li><button type="button" class="plain opener" onclick={() => app.openProject(project.id)}><Icon name="project" />{project.name}</button></li>{/each}{#each agents as agent (agent.id)}<li><button type="button" class="plain opener" onclick={() => { void app.studio.show(agent.id); app.screen = 'agents'; }}><Icon name="bot" />{agent.name}</button></li>{/each}</ul></section>
        {/if}
        {#if skill.licence || skill.needs}<section>{#if skill.licence}<p class="muted">{text.licence(skill.licence)}</p>{/if}{#if skill.needs}<p class="muted">{text.needs(skill.needs)}</p>{/if}</section>{/if}
        <section class="end">
          {#if asking}<p>{text.sure}</p><button type="button" class="danger" onclick={async () => { const { name } = skill; if (await app.attempt(() => app.backend.removeSkill(name))) { app.skill = null; app.toasts.tell(strings.toasts.removed(name)); } asking = false; }}>{text.remove}</button><button type="button" onclick={() => (asking = false)}>{text.keep}</button>
          {:else}<button type="button" onclick={() => app.attempt(async () => { place = await app.backend.exportSkill(skill.name); })}>{text.export}</button>{#if mine}<button type="button" class="danger" onclick={() => (asking = true)}>{text.remove}</button>{/if}{/if}
          {#if place}<p class="muted" role="status">{text.exported(place)}</p>{/if}
        </section>
      </aside>
    {/if}
  </div>
</form>

<style>
  form { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 0 16px 0 10px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .work { flex: 1; min-height: 0; display: flex; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; padding: 20px 24px; }
  .main label { display: grid; gap: 5px; font-size: 13px; color: var(--muted); }
  .main :is(input, textarea) { width: 100%; font-size: 15px; color: var(--text); }
  textarea { padding: 9px 11px; resize: vertical; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; line-height: 1.5; }
  .short { min-height: 64px; field-sizing: content; }
  .long { flex: 1; grid-template-rows: auto 1fr; min-height: 260px; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; }
  .long .line { min-height: 0; }
  aside { flex: none; width: 340px; padding: 14px 20px; border-left: 1px solid var(--line); }
  aside section + section { margin-top: 22px; }
  aside label.line { justify-content: space-between; }
  aside p { font-size: 13px; }
  ul { list-style: none; margin: 4px 0 0; padding: 0; }
  li { display: flex; align-items: center; gap: 10px; min-height: 36px; border-top: 1px solid var(--line); font-size: 14px; }
  li > :global(svg) { flex: none; }
  li > span:first-of-type { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  li .muted { font-size: 13px; }
  li .opener { margin-left: -10px; }
  .program > :global(svg) { color: var(--spill-text); }
  .end { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .end p { width: 100%; overflow-wrap: anywhere; }
  @media (max-width: 1000px) { .work { flex-direction: column; overflow-y: auto; } .main { flex: none; overflow: visible; } aside { width: 100%; border-left: 0; border-top: 1px solid var(--line); overflow: visible; } }
</style>
