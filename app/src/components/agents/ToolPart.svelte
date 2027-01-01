<script lang="ts">
  import { fieldsOf, inputFrom, typedFrom } from '../../lib/agents/config.ts';
  import { span } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, Step, ToolResult, ToolUse } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import SoundPlayer from '../SoundPlayer.svelte';
  import Json from './Json.svelte';
  import Media from './Media.svelte';
  import Panes from './Panes.svelte';

  /** A tool of an agent: its arguments, whether it asks, and its result. It can run alone, and its answer can be fixed for tests. */
  let { studio, agent, use, step }: { studio: Studio; agent: Agent; use: ToolUse; /** Its last call in the shown run. */ step: Step | null } = $props();
  const text = strings.agents;
  const server = $derived(studio.toolbox?.servers.find((s) => `mcp:${s.id}` === use.from));
  const info = $derived(studio.infoOf(use));
  const skill = $derived(use.from === 'skill' ? studio.toolbox?.skills?.find((s) => s.name === use.name) : undefined);
  const fields = $derived(fieldsOf(info?.schema));
  // svelte-ignore state_referenced_locally
  let given = $state<Record<string, string>>(typedFrom(step?.input));
  let json = $state<'text' | 'json'>('text');
  let result = $state<ToolResult | null>(null);
  let failure = $state('');
  let took = $state(0);
  let busy = $state(false);
  const folderMissing = $derived(use.from === 'own' && studio.needsFolder(use.name) && !agent.folder);
  const ready = $derived(!busy && info !== undefined && !folderMissing && fields.every((f) => !f.required || given[f.name]));
  const change = (update: Partial<ToolUse>) => studio.changeTool(agent, use, update);
  const last = $derived(result ? result.text : typeof step?.output === 'string' ? step.output : null);

  async function run() {
    if (!ready) return;
    busy = true;
    failure = '';
    result = null;
    const began = Date.now();
    try { result = await studio.app.backend.tryTool($state.snapshot(use) as ToolUse, inputFrom(fields, $state.snapshot(given)), agent.folder); } catch (error) { failure = (error as Error).message; }
    took = Date.now() - began;
    busy = false;
  }
</script>

<Panes bind:json>
  {#snippet input()}
    {#if json === 'json'}<Json value={inputFrom(fields, given)} label={text.input} />
    {:else}
      {#each fields as field (field.name)}
        <label><span><code data-content>{field.name}</code>{#if field.required}{' '}{text.required}{/if}</span><textarea rows="1" spellcheck="false" title={field.about} placeholder={field.about} value={given[field.name] ?? ''} oninput={(e) => (given[field.name] = e.currentTarget.value)} onkeydown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); void run(); } }}></textarea></label>
      {:else}<p class="muted">{text.nothing}</p>{/each}
    {/if}
  {/snippet}
  {#snippet tabs()}<span class="kind muted">{server?.name ?? text.from[use.from as 'own' | 'http' | 'code' | 'skill'] ?? text.server}</span>{#if use.from === 'skill'}<button class="opener" onclick={() => { studio.opened = null; studio.app.skill = use.name; studio.app.screen = 'skills'; }}>{text.skillPage}</button>{:else}<button class="primary opener" disabled={!ready} title={folderMissing ? text.folderFirst : 'Ctrl+Enter'} onclick={run}><Icon name="play" />{text.runStep}</button>{/if}{/snippet}
  {#snippet settings()}
    <div class="scroll sheet">
      <p data-content>{info?.description ?? server?.live.error ?? ''}</p>
      {#if folderMissing}<p class="error">{text.folderFirst}</p>{/if}
      {#if use.from === 'skill'}<p class="muted">{text.skillHelp}</p>
      {#if skill?.programs}<div><label><input type="checkbox" checked={use.free ?? false} onchange={(e) => change({ free: e.currentTarget.checked || undefined })} />{text.free}</label><p class="muted">{text.freeHelp}</p></div>{/if}{:else}
      <div><label><input type="checkbox" checked={use.ask} onchange={(e) => change({ ask: e.currentTarget.checked })} />{text.ask}</label><p class="muted">{text.askHelp}</p></div>{/if}
      <div><label><input type="checkbox" checked={use.off ?? false} onchange={(e) => change({ off: e.currentTarget.checked || undefined })} />{text.offHere}</label><p class="muted">{text.offHelp}</p></div>
      {#if use.from !== 'skill'}<div><label><input type="checkbox" checked={use.pinned !== undefined} onchange={(e) => change({ pinned: e.currentTarget.checked ? last ?? '' : undefined })} />{text.pin}</label><p class="muted">{text.pinHelp}</p>
        {#if use.pinned !== undefined}<textarea class="scroll mono" aria-label={text.pinned} value={use.pinned} oninput={(e) => change({ pinned: e.currentTarget.value })}></textarea>{/if}</div>{/if}
    </div>
  {/snippet}
  {#snippet output()}
    {#if busy}<p class="muted" role="status">{text.states.running}</p>
    {:else if failure}<p class="error" role="alert" data-content>{failure}</p>
    {:else if result}
      <p class="muted facts">{text.states.done}, {span(took)}</p>
      {#each result.media ?? [] as file}{#if file.startsWith('data:image/')}<img src={file} alt={text.output} />{:else}<SoundPlayer src={file} />{/if}{/each}
      <Json value={result.text || text.nothingBack} label={text.output} />
    {:else if step}
      <p class="muted facts">{step.pinned ? `${text.pinned}, ` : ''}{text.states[step.state]}{step.ended ? `, ${span(step.ended - step.began)}` : ''}</p>
      {#if step.error}<p class="error" data-content>{step.error}</p>
      {:else}{#if step.media?.length && studio.run}<Media run={studio.run} refs={step.media} />{/if}<Json value={step.output || text.nothingBack} label={text.output} />{/if}
    {:else if skill}<Json value={skill.text} label={text.output} />
    {:else}<p class="muted">{text.notRun}</p>{/if}
  {/snippet}
</Panes>

<style>
  .kind { padding-left: 12px; }
  .facts { font-size: 13px; }
  .sheet > div { display: grid; gap: 4px; }
  .sheet .muted { font-size: 13px; }
  textarea.mono { width: 100%; margin-top: 6px; }
  label textarea { min-height: 34px !important; padding: 6px 10px !important; }
  img { max-width: 100%; border-radius: 4px; }
</style>
