<script lang="ts">
  import { iconOf, iconOfAgent } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { Agent, ToolInfo } from '../../lib/backend/agents.ts';
  import { edge } from '../../lib/edge.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon, { type IconName } from '../Icon.svelte';

  /** Beside the canvas: tools and other agents for the chosen agent, in groups. It stays open, so that several can be added. */
  let { studio, agent, at, first = null, ontools }: { studio: Studio; agent: Agent; at?: number; first?: 'agents' | null; ontools: () => void } = $props();
  const text = strings.agents;
  const adding = text.adding;
  $effect(() => { void studio.reloadTools(); });
  // An agent that runs others in order has no tools.
  const onlyAgents = $derived(agent.kind !== 'model');
  // svelte-ignore state_referenced_locally
  let group = $state<string | null>(first);
  const shown = $derived(onlyAgents ? 'agents' : group);
  let wanted = $state('');
  const box = $derived(studio.toolbox);
  interface Item { key: string; name: string; about: string; icon: IconName; add: () => void }
  interface Group { id: string; name: string; about: string; icon: IconName; items: Item[]; server?: string }
  const has = (from: string, name: string) => agent.tools.some((t) => t.from === from && t.name === name);
  const itemOf = (tool: Pick<ToolInfo, 'from' | 'name' | 'risky' | 'description'>): Item => ({ key: `${tool.from}/${tool.name}`, name: tool.name, about: tool.description, icon: iconOf(tool), add: () => studio.addTool(agent, { from: tool.from, name: tool.name, ask: tool.risky }) });
  const own = $derived((names: string[]) => (box?.own ?? []).filter((t) => names.includes(t.name) && !has('own', t.name)).map(itemOf));
  const how = $derived(agent.kind === 'model' ? 'handoff' : 'step');
  const others = $derived(studio.agents.filter((a) => a.id !== agent.id && (agent.kind !== 'model' || !agent.agents.some((o) => o.id === a.id))).map((a): Item => ({ key: a.id, name: a.name, about: a.description, icon: iconOfAgent(a), add: () => { studio.link(agent, a.id, how, at); studio.node = `agent:${a.id}`; studio.adding = null; } })));
  const skills = $derived((box?.skills ?? []).filter((s) => !has('skill', s.name)).map((s) => itemOf({ from: 'skill', name: s.name, description: s.description, risky: false })));
  const groups = $derived<Group[]>([
    { id: 'skills', name: adding.groups.skills[0], about: adding.groups.skills[1], icon: 'skills', items: skills },
    ...(['files', 'web', 'console', 'sums'] as const).map((id) => ({ id, name: adding.groups[id][0], about: adding.groups[id][1], icon: ({ files: 'folder', web: 'globe', console: 'console', sums: 'sum' } as const)[id], items: own({ files: ['list_folder', 'search_files', 'read_file', 'open_media', 'write_file'], web: ['read_web_page'], console: ['run_command'], sums: ['calculate', 'current_time'] }[id]) })),
    ...(box?.servers ?? []).map((s) => ({ id: `mcp:${s.id}`, name: s.name, about: s.live.state === 'ready' ? text.toolCount(s.live.tools.length) : s.live.state === 'starting' ? adding.starting : text.server, icon: 'plug' as const, server: s.id, items: s.live.tools.filter((t) => !has(t.from, t.name)).map(itemOf) })),
    ...(box?.http.length ? [{ id: 'http', name: adding.web, about: text.toolCount(box.http.length), icon: 'api' as const, items: box.http.filter((t) => !has('http', t.name)).map((t) => itemOf({ from: 'http', name: t.name, description: t.description, risky: t.method !== 'GET' })) }] : []),
    ...(box?.code.length ? [{ id: 'code', name: adding.code, about: text.toolCount(box.code.length), icon: 'console' as const, items: box.code.filter((t) => !has('code', t.name)).map((t) => itemOf({ from: 'code', name: t.name, description: t.description, risky: true })) }] : []),
  ]);
  const open = $derived(groups.find((g) => g.id === shown));
  const server = $derived(box?.servers.find((s) => s.id === open?.server));
  const found = $derived.by(() => {
    const words = wanted.trim().toLowerCase();
    return [...(onlyAgents ? [] : groups.flatMap((g) => g.items.filter((i) => `${i.name} ${i.about} ${g.name}`.toLowerCase().includes(words)))), ...others.filter((i) => `${i.name} ${i.about}`.toLowerCase().includes(words))];
  });
  async function connect(id: string) {
    await studio.app.attempt(async () => { const waiting = studio.app.backend.connectServer(id); await new Promise((r) => setTimeout(r, 50)); await studio.reloadTools(); await waiting; await studio.reloadTools(); });
  }
  function enter(one: Group) {
    group = one.id;
    if (one.server && box?.servers.find((s) => s.id === one.server)?.live.state !== 'ready') void connect(one.server);
  }
  const focus = (input: HTMLElement) => input.focus();
  const close = () => (studio.adding = null);
</script>

{#snippet line(icon: IconName, name: string, about: string, pick: () => void, into = false)}
  <button class="plain row" onclick={pick}><Icon name={icon} vivid /><span class="two"><span class="name">{name}</span>{#if about}<span class="muted">{about}</span>{/if}</span><Icon name={into ? 'right' : 'plus'} /></button>
{/snippet}

<aside aria-label={adding.to(agent.name)} {@attach edge('agent-tools', { side: 'left', least: 300 })}>
  <div class="top">
    {#if group && !onlyAgents && !wanted}<button class="plain icon" aria-label={adding.back} title={adding.back} onclick={() => (group = null)}><Icon name="back" /></button>{/if}
    <h2>{wanted || !shown ? adding.title(agent.name) : shown === 'agents' ? (onlyAgents ? adding.next(agent.name) : adding.another) : open?.name}</h2>
    <button class="plain icon" aria-label={text.close} title={text.close} onclick={close}><Icon name="close" /></button>
  </div>
  <div class="search"><input type="search" aria-label={adding.search} placeholder={adding.search} {@attach focus} bind:value={wanted} onkeydown={(e) => { if (e.key === 'Escape') close(); }} /></div>
  <div class="scroll all">
    {#if wanted.trim()}{#each found as item (item.key)}{@render line(item.icon, item.name, item.about, item.add)}{:else}<p class="muted">{strings.chats.nothing}</p>{/each}
    {:else if shown === 'agents'}
      {@render line('bot', adding.newAgent, adding.newHelp, () => { void studio.addAgent(agent, 'helper', how, at); close(); })}
      {#each others as item (item.key)}{@render line(item.icon, item.name, item.about, item.add)}{/each}
    {:else if open}
      {#each open.items as item (item.key)}{@render line(item.icon, item.name, item.about, item.add)}{:else}
        {#if server && server.live.state !== 'ready'}
          {#if server.live.error}<p class="error" data-content>{server.live.error}</p>{/if}
          <p><button disabled={server.live.state === 'starting'} onclick={() => connect(server.id)}>{server.live.state === 'starting' ? adding.starting : adding.connect}</button></p>
        {:else}<p class="muted">{open.id === 'skills' && !box?.skills?.length ? adding.noSkills : adding.hasAll(agent.name)}</p>{/if}
      {/each}
    {:else}
      {#each groups as one (one.id)}{@render line(one.icon, one.name, one.about, () => enter(one), true)}{/each}
      {@render line('bot', adding.another, adding.anotherHelp, () => (group = 'agents'), true)}
      {@render line('settings', adding.more, adding.moreHelp, () => { close(); ontools(); }, true)}
    {/if}
  </div>
  {#if !onlyAgents}<p class="foot muted">{adding.asks}</p>{/if}
</aside>

<style>
  aside { flex: none; width: 380px; min-height: 0; display: flex; flex-direction: column; background: var(--surface); border-left: 1px solid var(--line); }
  .top { flex: none; display: flex; align-items: center; gap: 6px; min-height: 52px; padding: 0 10px 0 18px; }
  .top:has(> .icon:first-child) { padding-left: 8px; }
  h2 { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 16px; }
  .search { flex: none; padding: 0 18px 8px; }
  input { width: 100%; }
  .all { flex: 1; padding: 0 8px 8px; }
  .row { display: flex; align-items: center; gap: 14px; width: 100%; min-height: 54px; padding: 7px 10px; border: 0; text-align: left; white-space: normal; }
  .row > :global(svg) { flex: none; }
  .row > :global(svg:last-child) { width: 16px; height: 16px; color: var(--muted); }
  .two { flex: 1; min-width: 0; display: grid; }
  .name { font-weight: 600; overflow-wrap: anywhere; }
  .two .muted { font-size: 13px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .all p { padding: 8px 10px; }
  .foot { flex: none; padding: 12px 18px; border-top: 1px solid var(--line); font-size: 13px; }
  @media (max-width: 860px) { aside { position: absolute; z-index: 3; inset: 0; width: auto; border: 0; } }
</style>
