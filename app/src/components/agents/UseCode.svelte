<script lang="ts">
  import { type Kit, agentCode, kits } from '../../lib/agents/code.ts';
  import { type Maker, sourceOf } from '../../lib/agents/source.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent } from '../../lib/backend/agents.ts';
  import { colour } from '../../lib/code.ts';
  import { installOf } from '../../lib/packages.ts';
  import { strings } from '../../lib/strings.ts';
  import Choice from '../Choice.svelte';
  import CopyButton from '../CopyButton.svelte';

  /** Python programs for the chosen agent: one that builds it anew with its instructions and tools, or one that uses it as it is. */
  let { studio, agent }: { studio: Studio; agent: Agent } = $props();
  const text = strings.agents;
  // The question of the conversation belongs to the first agent.
  const question = $derived((agent.id === studio.root && studio.talk[0]?.input.trim()) || text.sampleQuestion);
  let what = $state<'whole' | 'use'>('whole');
  let maker = $state<Maker>('agents');
  const team = $derived.by(() => { const all = [agent]; for (const one of all) for (const { id } of one.agents) { const next = studio.agents.find((a) => a.id === id); if (next && !all.includes(next)) all.push(next); } return all; });
  const modelOf = (one: Agent) => (studio.app.models.find((m) => m.id === one.model) ?? studio.app.model ?? studio.app.models.find((m) => m.chats))?.short ?? 'model-name';
  const kit = $derived<Kit>(what === 'whole' ? maker : studio.kit);
  const code = (key: string) => (what === 'whole' ? sourceOf(maker, team, { toolbox: studio.toolbox, model: modelOf, address: studio.app.status?.address ?? '', key, question }) : agentCode(studio.kit, { name: agent.name, address: studio.app.status?.address ?? '', key, question }));
  const install = $derived(installOf(code(''), 'Python'));
  const waits = $derived(agent.tools.some((t) => t.ask));
</script>

<div class="scroll sheet">
  <div class="field"><Choice label={text.codeOf} options={['whole', 'use']} names={text.codeKinds} value={what} onpick={(v) => (what = v)} /><p>{text.codeHelp[what](agent.name)}</p></div>
  {#if what === 'use'}<div class="field"><span>{text.modelName}</span><span class="copy"><code data-content>agent/{agent.name}</code><CopyButton label={text.modelName} value={`agent/${agent.name}`} /></span></div>{/if}
  <label>{text.kit}<select value={kit} onchange={(e) => { if (what === 'whole') maker = e.currentTarget.value as Maker; else studio.kit = e.currentTarget.value as Kit; }}>{#each Object.entries(kits).filter(([id]) => what === 'use' || id === 'agents' || id === 'adk') as [id, { name }] (id)}<option value={id}>{name}</option>{/each}</select></label>
  <div class="field"><span>{text.install}</span><span class="copy"><code data-content>{install}</code><CopyButton label={text.install} value={install} /></span></div>
  <div class="field">
    <span class="copy">{text.program}<CopyButton label={text.program} value={code(studio.app.settings?.key ?? '')} /></span>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <pre class="scroll" tabindex="0" aria-label={text.program} data-content>{@html colour(code('YOUR_API_KEY'), 'python')}</pre>
    <p>{strings.api.withKey}</p>
  </div>
  {#if what === 'use' && waits && kit !== 'requests'}<p class="muted">{text.askOutside}</p>{/if}
</div>

<style>
  .field { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
  .field > :global(.segments) { justify-self: start; }
  .copy { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  code { color: var(--text); overflow-wrap: anywhere; }
  pre { margin: 0; padding: 12px 14px; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--code); color: var(--text); border: 1px solid var(--line); border-radius: 4px; line-height: 1.55; }
</style>
