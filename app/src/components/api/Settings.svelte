<script lang="ts">
  import type { Talk } from '../../lib/playground.svelte.ts';
  import { type Form, forms, sampleSchema, sampleTools } from '../../lib/playground.ts';
  import { strings } from '../../lib/strings.ts';
  import SkillChips from '../SkillChips.svelte';
  import SkillMenu from '../SkillMenu.svelte';
  import Fold from './Fold.svelte';

  /** Everything that goes into the request beside the conversation. */
  let { talk }: { talk: Talk } = $props();
  const text = strings.api.play;
  const s = $derived(talk.setup);
  const efforts = $derived(talk.agents || !talk.model ? [] : talk.app.effortsOf(talk.model));
  const number = (event: Event) => { const n = (event.currentTarget as HTMLInputElement).valueAsNumber; return Number.isNaN(n) ? null : n; };
</script>

<Fold id="how" title={talk.agents ? text.extra : text.instructions}><textarea class="scroll" aria-labelledby="how" placeholder={talk.agents ? text.extraHint : text.instructionsHint} bind:value={s.instructions}></textarea></Fold>
<Fold title={talk.kind === 'characters' ? strings.characters.they : talk.agents ? strings.agents.stepKinds.agent : text.model}>
  <label class="line">{talk.agents ? text.which : text.name}<select value={talk.name} onchange={(e) => (s.model = e.currentTarget.value)}>{#each talk.models as one (one.id)}<option value={one.id}>{one.name}</option>{:else}<option value="">{talk.kind === 'characters' ? text.noCharacters : talk.agents ? text.noAgents : text.noModels}</option>{/each}</select></label>
  <label class="line">{text.form}<select value={s.form} onchange={(e) => (s.form = e.currentTarget.value as Form)}>{#each forms as form (form)}<option value={form}>{text.forms[form]}</option>{/each}</select></label>
  {#if !talk.agents}
    {#if efforts.length}<label class="line">{strings.thinking.label}<select bind:value={s.effort}><option value="">{text.usual}</option>{#each efforts as level (level)}<option value={level}>{strings.thinking.levels[level] ?? level}</option>{/each}</select></label>{/if}
    <label class="line">{text.temperature}<input type="number" min="0" max="2" step="0.1" placeholder={text.usual} value={s.temperature ?? ''} oninput={(e) => (s.temperature = number(e))} /></label>
    <label class="line">{text.longest}<input type="number" min="1" step="100" placeholder={text.noLimit} title={text.longestHelp} value={s.longest ?? ''} oninput={(e) => (s.longest = number(e))} /></label>
    <label class="line">{text.answer}<select value={s.schema === null ? 'text' : 'json'} onchange={(e) => (s.schema = e.currentTarget.value === 'json' ? sampleSchema : null)}><option value="text">{text.asText}</option><option value="json">{text.asJson}</option></select></label>
    {#if s.schema !== null}<textarea class="scroll code" aria-label={text.schema} spellcheck="false" bind:value={s.schema}></textarea>{#if talk.wrong === 'schema'}<p class="error small">{text.badSchema}</p>{/if}{/if}
  {/if}
  <label class="line">{text.stream}<input type="checkbox" role="switch" bind:checked={s.stream} /></label>
</Fold>
{#if !talk.agents}
  <Fold title={strings.skills.inUse} open={s.skills.length > 0}>
    {#if s.skills.length}<SkillChips app={talk.app} names={s.skills} onremove={(name) => (s.skills = s.skills.filter((k) => k !== name))} />{/if}
    <div class="add"><SkillMenu app={talk.app} label={strings.projects.addSkill} without={s.skills} onpick={(name) => (s.skills = [...s.skills, name])} /></div>
    <p class="muted small">{text.skillsHelp}</p>
  </Fold>
  <Fold title={text.tools} open={s.tools !== null}>
    <label class="line">{text.functions}<input type="checkbox" role="switch" checked={s.tools !== null} onchange={(e) => (s.tools = e.currentTarget.checked ? sampleTools : null)} /></label>
    <p class="muted small">{text.functionsHelp}</p>
    {#if s.tools !== null}
      <textarea class="scroll code" aria-label={text.functionList} spellcheck="false" bind:value={s.tools}></textarea>
      {#if talk.wrong === 'tools'}<p class="error small">{text.badTools}</p>{/if}
      <label class="line">{text.must}<input type="checkbox" role="switch" bind:checked={s.mustUse} /></label>
    {/if}
  </Fold>
{/if}
