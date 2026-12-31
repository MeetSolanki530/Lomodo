<script lang="ts">
  import AddSkill from '../components/AddSkill.svelte';
  import Icon from '../components/Icon.svelte';
  import Samples from '../components/Samples.svelte';
  import Sign from '../components/Sign.svelte';
  import SkillPage from '../components/SkillPage.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { SkillDraft } from '../lib/backend/types.ts';
  import { SKILLS } from '../lib/samples.ts';
  import { strings } from '../lib/strings.ts';

  /** All skills, and the one that is open. */
  let { app }: { app: App } = $props();
  const text = strings.skills;
  let wanted = $state('');
  let draft = $state.raw<SkillDraft | null>(null);
  let file = $state<HTMLInputElement>();
  let folder = $state<HTMLInputElement>();
  const found = $derived(app.skills.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(wanted.trim().toLowerCase())));
  /** Examples stay in sight until there are a few skills. */
  const more = $derived(app.skills.length < 4 ? SKILLS.filter((one) => !app.skills.some((s) => s.name === one.name)) : []);
  const open = $derived(app.skill === null ? undefined : app.skills.find((s) => s.name === app.skill));

  const read = (one: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => { const url = reader.result as string; resolve(url.slice(url.indexOf(',') + 1)); }; reader.onerror = () => reject(reader.error); reader.readAsDataURL(one); });
  async function look(files: Iterable<File>) {
    const all = [...files];
    if (!all.length) return;
    await app.attempt(async () => { draft = await app.backend.lookAtSkill(await Promise.all(all.map(async (f) => ({ path: f.webkitRelativePath || f.name, data: await read(f) })))); });
  }
  /** Windows asks for the folder. The browser would ask once more, in its own look, so it is only used without the window of the app. */
  const pick = () => app.attempt(async () => {
    const found = await app.backend.pickSkill();
    if (found === 'browser') folder!.click();
    else if (found) draft = found;
  });
</script>

{#if app.skill === '' || open}
  {#key app.skill}<SkillPage {app} skill={open} />{/key}
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions (the buttons do the same) -->
  <section ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void look(e.dataTransfer?.files ?? []); }}>
    {#if app.skills.length}<header>
      <input type="search" aria-label={text.search} placeholder={text.search} bind:value={wanted} />
      <span></span>
      {@render adders()}
      <button class="primary opener" onclick={() => (app.skill = '')}><Icon name="plus" />{text.create}</button>
    </header>{/if}
    <input bind:this={file} type="file" hidden accept=".zip,.skill,.md" onchange={() => { void look(file!.files ?? []); file!.value = ''; }} />
    <input bind:this={folder} type="file" hidden webkitdirectory onchange={() => { void look(folder!.files ?? []); folder!.value = ''; }} />
    {#if app.skills.length}
      <div class="scroll list">
        <p class="muted about-all">{text.about}</p>
        <table class="entries">
          <thead><tr><th>{text.columns.name}</th><th class="from">{text.columns.from}</th><th class="side">{text.columns.used}</th><th class="side">{text.columns.on}</th></tr></thead>
          <tbody data-content>
            {#each found as skill (skill.name)}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the button with the name does the same) -->
              <tr onclick={() => (app.skill = skill.name)}>
                <td><button class="plain" onclick={(e) => { e.stopPropagation(); app.skill = skill.name; }}>{skill.name}</button><p class={skill.problem ? 'error' : 'muted'}>{skill.problem ? text.problems[skill.problem] : skill.description}</p></td>
                <td class="from muted">{text.from[skill.from]}</td><td class="side">{skill.on ? text.uses[skill.auto ? 'auto' : 'pick'] : ''}</td>
                <td class="side"><input type="checkbox" role="switch" aria-label={text.turn(skill.name)} checked={skill.on} disabled={skill.problem !== undefined} onclick={(e) => e.stopPropagation()} onchange={(e) => app.attempt(() => app.backend.setSkill(skill.name, { on: e.currentTarget.checked }))} /></td>
              </tr>
            {:else}<tr><td class="muted" colspan="4">{text.none}</td></tr>{/each}
          </tbody>
        </table>
        {#if more.length && !wanted}<div class="more"><Samples heading={strings.samples.skills} items={more} go={strings.samples.of} ontry={(i) => app.trySkill(more[i]!)}>{#snippet sign(i)}<Icon name={more[i]!.icon} vivid />{/snippet}</Samples></div>{/if}
      </div>
    {:else}
      <div class="centre fresh"><Sign of="skills" size={44} /><h1>{text.first}</h1><p class="muted">{text.about}</p><div class="ways"><button class="primary opener" onclick={() => (app.skill = '')}><Icon name="plus" />{text.create}</button>{@render adders()}</div>
        <Samples heading={strings.samples.skills} items={SKILLS} go={strings.samples.of} ontry={(i) => app.trySkill(SKILLS[i]!)}>{#snippet sign(i)}<Icon name={SKILLS[i]!.icon} vivid />{/snippet}</Samples></div>
    {/if}
  </section>
{/if}
{#snippet adders()}<button class="opener" onclick={pick}><Icon name="folder" />{text.addFolder}</button>
  <button class="opener" onclick={() => file!.click()}><Icon name="file" />{text.add}</button>{/snippet}
{#if draft}<AddSkill {app} {draft} onclose={() => (draft = null)} />{/if}

<style>
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 56px; padding: 8px 16px 8px 20px; }
  header span { flex: 1; }
  header input { width: 300px; min-width: 0; }
  .list { flex: 1; }
  .about-all { padding: 4px 20px 10px; font-size: 13px; }
  td { height: 58px !important; cursor: pointer; }
  td p { max-width: 70ch; font-size: 13px; display: -webkit-box; -webkit-line-clamp: 1; line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
  .more { padding: 28px 20px; }
  td.from { font-size: 13px; }
  .from { width: 220px; }
  td button { min-height: 22px; }
  .centre > :global(svg) { width: 32px; height: 32px; color: var(--muted); }
  @media (max-width: 860px) { .from { display: none; } }
</style>
