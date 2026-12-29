<script lang="ts">
  import { agentNode } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, Use } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Choice from '../Choice.svelte';
  import Icon from '../Icon.svelte';

  /** 'main' is what most agents need, 'more' the rest. */
  let { studio, agent, part }: { studio: Studio; agent: Agent; part: 'main' | 'more' } = $props();
  const text = strings.agents;
  const change = (update: Partial<Agent>) => studio.change(agent.id, update);
  const models = $derived(studio.app.models.filter((m) => m.chats));
  const model = $derived(models.find((m) => m.id === agent.model) ?? (agent.model ? null : studio.app.model));
  const efforts = $derived(model ? studio.app.effortsOf(model) : []);
  const filesWanted = $derived(agent.tools.some((t) => t.from === 'own' && studio.needsFolder(t.name)));
  const commands = $derived(agent.tools.some((t) => t.from === 'own' && t.name === 'run_command'));
  let asking = $state(false);
  // svelte-ignore state_referenced_locally
  let schema = $state(agent.schema ? JSON.stringify(agent.schema, null, 2) : '');
  let badSchema = $state(false);
  function setSchema(value: string) {
    schema = value;
    if (!value.trim()) { badSchema = false; return change({ schema: null }); }
    try { change({ schema: JSON.parse(value) }); badSchema = false; } catch { badSchema = true; }
  }
  /** The two ways of working need different links. */
  function setKind(kind: Agent['kind']) {
    const how: Use = kind === 'model' ? 'handoff' : 'step';
    change({ kind, agents: agent.agents.map((a) => ((a.how === 'step') === (how === 'step') ? a : { ...a, how })), ...(kind === 'model' ? {} : { tools: [] }) });
  }
  const nameOf = (id: string) => studio.agents.find((a) => a.id === id)?.name ?? '';
  function move(i: number) { const all = [...agent.agents]; [all[i - 1], all[i]] = [all[i]!, all[i - 1]!]; change({ agents: all }); }
</script>

<div class="scroll sheet">
  {#if part === 'main'}
  <label>{text.about}<input value={agent.description} placeholder={text.aboutHint} oninput={(e) => change({ description: e.currentTarget.value })} /></label>
  <div class="field"><span>{text.kind}</span><Choice label={text.kind} options={['model', 'sequence', 'loop']} names={text.kinds} value={agent.kind} onpick={setKind} /><p class="muted">{text.kindHelp[agent.kind]}</p></div>

  {#if agent.kind === 'model'}
    <label>{text.instructions}<textarea class="scroll" rows="5" value={agent.instructions} placeholder={text.instructionsHint} oninput={(e) => change({ instructions: e.currentTarget.value })}></textarea></label>
    <label>{text.model}
      <select value={agent.model} onchange={(e) => change({ model: e.currentTarget.value, effort: '' })}>
        <option value="">{text.loaded}{!agent.model && model ? ` (${model.name})` : ''}</option>
        {#if agent.model && !model}<option value={agent.model}>{text.gone}</option>{/if}
        {#each models as one (one.id)}<option value={one.id}>{one.name}</option>{/each}
      </select>
    </label>
    {#if efforts.length}<label>{text.thinking}<select value={agent.effort} onchange={(e) => change({ effort: e.currentTarget.value })}><option value="">{text.usual}</option>{#each efforts as level (level)}<option value={level}>{strings.thinking.levels[level] ?? level}</option>{/each}</select></label>{/if}
    {#if filesWanted || commands || agent.folder}<label>{text.folder}<input value={agent.folder} spellcheck="false" placeholder="C:\Users\Me\Notes" oninput={(e) => change({ folder: e.currentTarget.value.trim() })} /><span class={filesWanted && !agent.folder ? 'error help' : 'muted help'}>{filesWanted && !agent.folder ? text.needsFolder : text.folderHint}</span></label>{/if}
    {#if agent.tools.length || agent.agents.length}<label><input type="checkbox" checked={agent.mustUse} onchange={(e) => change({ mustUse: e.currentTarget.checked })} />{text.mustUse}</label>{/if}
  {:else if agent.kind === 'loop'}
    <label class="short">{text.rounds}<input type="number" min="1" max="20" value={agent.rounds} oninput={(e) => change({ rounds: e.currentTarget.valueAsNumber || 1 })} /></label>
  {/if}

  {#if agent.agents.length}
    <div class="field"><span>{agent.kind === 'model' ? text.adding.agents : text.order}</span>
      <ul>
        {#each agent.agents as { id, how }, i}
          <li>
            <button class="plain name" onclick={() => (studio.node = studio.opened = agentNode(id))}>{agent.kind === 'model' ? '' : `${i + 1}. `}{nameOf(id)}</button>
            {#if agent.kind === 'model'}<select aria-label={`${text.kind}: ${nameOf(id)}`} title={text.useHelp[how]} value={how} onchange={(e) => change({ agents: agent.agents.map((a, n) => (n === i ? { ...a, how: e.currentTarget.value as Use } : a)) })}><option value="handoff">{text.uses.handoff}</option><option value="tool">{text.uses.tool}</option></select>
            {:else if i}<button class="plain icon" aria-label={text.up(nameOf(id))} title={text.up(nameOf(id))} onclick={() => move(i)}><Icon name="rising" /></button>{/if}
            <button class="plain icon" aria-label={`${text.unlink}: ${nameOf(id)}`} title={text.unlink} onclick={() => studio.unlink(agent, i)}><Icon name="close" /></button>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {:else}
      {#if agent.kind === 'model'}
        <label class="short">{text.temperature}<input type="number" min="0" max="2" step="0.1" value={agent.temperature ?? ''} placeholder={text.usual} oninput={(e) => change({ temperature: Number.isNaN(e.currentTarget.valueAsNumber) ? null : e.currentTarget.valueAsNumber })} /></label>
        <label class="short">{text.turns}<input type="number" min="1" max="50" value={agent.maxTurns} title={text.turnsHelp} oninput={(e) => change({ maxTurns: e.currentTarget.valueAsNumber || 1 })} /></label>
      {/if}
      <label>{text.saveAs}<input value={agent.saveAs} spellcheck="false" placeholder="draft" oninput={(e) => change({ saveAs: e.currentTarget.value.trim() })} /><span class="muted help">{text.saveAsHelp}</span></label>
      {#if agent.kind === 'model'}<label>{text.schema}<textarea class="scroll mono" rows="3" spellcheck="false" value={schema} placeholder={text.schemaHint} oninput={(e) => setSchema(e.currentTarget.value)}></textarea>{#if badSchema}<span class="error help">{text.badSchema}</span>{/if}</label>{/if}

  <div class="remove">
    {#if asking}<p>{text.sure}</p><button class="danger" onclick={() => { asking = false; studio.opened = null; void studio.remove(agent.id); }}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button>
    {:else}<button class="danger" onclick={() => (asking = true)}>{text.remove}</button>{/if}
  </div>
  {/if}
</div>

<style>
  .field { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
  .field > :global(.segments) { justify-self: start; font-size: 14px; }
  .short input { max-width: 120px; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { display: flex; align-items: center; gap: 4px; min-height: 36px; border-bottom: 1px solid var(--line); color: var(--text); }
  li .name { flex: 1; min-width: 0; padding: 0 4px; border: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; font-weight: 600; font-size: 14px; }
  li select { width: auto; height: 28px; font-size: 13px; }
  li .icon { width: 28px; min-height: 28px; }
  .remove { display: flex; flex-wrap: wrap; gap: 8px; }
  .remove p { width: 100%; }
</style>
