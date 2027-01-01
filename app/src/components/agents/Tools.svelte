<script lang="ts">
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import type { AgentCalls, CodeTool, HttpTool, McpServer } from '../../lib/backend/agents.ts';
  import { edge } from '../../lib/edge.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import ToolForm from './ToolForm.svelte';
  import TestTool from './TestTool.svelte';

  /** Everything that agents can use, in one list. What is chosen opens beside it. */
  let { studio, chosen = $bindable() }: { studio: Studio; /** 'own:name', 'http:id', 'code:id', 'mcp:id', or 'new' for the popup. */ chosen: string } = $props();
  const text = strings.agents;
  const box = $derived(studio.toolbox);
  const rows = $derived([
    ...(box?.servers ?? []).map((s) => ({ key: `mcp:${s.id}`, name: s.name, about: s.live.state === 'ready' ? text.toolCount(s.live.tools.length) : s.live.state === 'failed' ? text.states.failed : s.live.state === 'starting' ? text.adding.starting : text.off, kind: text.server, bad: s.live.state === 'failed' })),
    ...(box?.http ?? []).map((t) => ({ key: `http:${t.id}`, name: t.name, about: t.description, kind: text.request, bad: false })),
    ...(box?.code ?? []).map((t) => ({ key: `code:${t.id}`, name: t.name, about: t.description, kind: text.from.code, bad: false })),
    ...(box?.own ?? []).map((t) => ({ key: `own:${t.name}`, name: t.name, about: t.description, kind: text.from.own, bad: false })),
  ]);
  const server = $derived(box?.servers.find((s) => `mcp:${s.id}` === chosen));
  const request = $derived(box?.http.find((t) => `http:${t.id}` === chosen));
  const code = $derived(box?.code.find((t) => `code:${t.id}` === chosen));
  const own = $derived(box?.own.find((t) => `own:${t.name}` === chosen));
  let editing = $state(false);
  let asking = $state(false);
  $effect(() => { void chosen; editing = false; asking = false; });
  const choose = (key: string) => (chosen = chosen === key ? '' : key);

  async function connect(id: string) {
    const waiting = studio.app.backend.connectServer(id);
    await new Promise((r) => setTimeout(r, 50));
    await studio.reloadTools();
    await waiting;
    await studio.reloadTools();
  }
  async function saveServers(all: McpServer[]) {
    for (const one of all) await studio.app.backend.saveServer(one);
    await studio.reloadTools();
    void Promise.all(all.map((s) => connect(s.id)));
    return `mcp:${all[0]!.id}`;
  }
  async function saveRequest(tool: HttpTool) {
    await studio.app.backend.saveHttpTool(tool);
    await studio.load();
    return `http:${tool.id}`;
  }
  const look: AgentCalls['checkCode'] = (language, code) => studio.app.backend.checkCode(language, code);
  async function saveCode(tool: CodeTool) {
    await studio.app.backend.saveCodeTool(tool);
    await studio.load();
    return `code:${tool.id}`;
  }
  const onsaved = (key: string) => { chosen = key; editing = false; };
  /** The popup was closed before it was saved, so its error is told here. */
  const onlost = (error: unknown) => void studio.app.attempt(() => Promise.reject(error));
  const remove = (work: () => Promise<void>) => studio.app.attempt(async () => { await work(); await studio.reloadTools(); chosen = ''; });
  const title = $derived(server?.name ?? request?.name ?? code?.name ?? own?.name);
</script>

<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) chosen = ''; }} />
<div class="work">
  <section class="scroll">
    <table class="entries">
      <thead><tr><th>{text.columns.name}</th><th class="about">{text.columns.about}</th><th class="side">{text.columns.kind}</th></tr></thead>
      <tbody data-content>
        {#each rows as row (row.key)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the button with the name does the same) -->
          <tr class={{ selected: chosen === row.key }} onclick={() => choose(row.key)}>
            <td><button class="plain" aria-expanded={chosen === row.key} onclick={(e) => { e.stopPropagation(); choose(row.key); }}>{row.name}</button></td>
            <td class={['about', { error: row.bad }]}>{row.about}</td><td class="side">{row.kind}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </section>
  {#if title}
    <aside class="scroll sheet" aria-label={text.details} {@attach edge('tools', { side: 'left', least: 300 })}>
      <div class="top"><h2 data-content>{title}</h2><button class="plain icon" aria-label={text.close} title={text.close} onclick={() => (chosen = '')}><Icon name="close" /></button></div>
      {#if server}
        {#key server.id}
            {#if server.live.error}<p class="error" data-content>{server.live.error}</p>{/if}
            <div class="buttons">
              {#if server.live.state !== 'ready'}<button disabled={server.live.state === 'starting'} onclick={() => studio.app.attempt(() => connect(server.id))}>{server.live.state === 'starting' ? text.adding.starting : text.adding.connect}</button>{/if}
              <button onclick={() => (editing = true)}>{text.edit}</button>
            </div>
            {#if server.live.tools.length}<dl data-content>{#each server.live.tools as tool (tool.name)}<dt>{tool.name}</dt><dd class="muted">{tool.description}</dd>{/each}</dl>{/if}
        {/key}
      {:else if request}
        {#key request.id}
            <p data-content>{request.description}</p><p class="muted address" data-content>{request.method} {request.url}</p>
            <div class="buttons"><button onclick={() => (editing = true)}>{text.edit}</button></div>
            <TestTool {studio} use={{ from: 'http', name: request.name, ask: false }} schema={studio.infoOf({ from: 'http', name: request.name })!.schema} />
        {/key}
      {:else if code}
        {#key code.id}
          <p data-content>{code.description}</p>
          <div class="buttons"><button onclick={() => (editing = true)}>{text.edit}</button></div>
          <TestTool {studio} use={{ from: 'code', name: code.name, ask: false }} schema={studio.infoOf({ from: 'code', name: code.name })!.schema} />
        {/key}
      {:else if own}
        {#key own.name}<p data-content>{own.description}</p>
        {#if studio.needsFolder(own.name)}<p class="muted">{text.inFolder}</p>{/if}
        {#if own.examples?.length}
          <table data-content>
            <caption>{text.examples}</caption>
            <thead><tr><th>{text.input}</th><th>{text.output}</th></tr></thead>
            <tbody>{#each own.examples as [input, output] (output)}<tr><td>{Object.entries(input).map(([name, value]) => `${name}: ${value}`).join('\n') || text.nothing}</td><td>{output}</td></tr>{/each}</tbody>
          </table>
        {/if}
        <TestTool {studio} use={{ from: 'own', name: own.name, ask: false }} schema={own.schema} tries={!studio.needsFolder(own.name)} />{/key}
      {/if}
      {#if server || request || code}
        <div class="buttons end">
          {#if asking}<p>{text.sureTool}</p><button class="danger" onclick={() => remove(() => (server ? studio.app.backend.removeServer(server.id) : code ? studio.app.backend.removeCodeTool(code.id) : studio.app.backend.removeHttpTool(request!.id)))}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button>
          {:else}<button class="danger" onclick={() => (asking = true)}>{text.delete}</button>{/if}
        </div>
      {/if}
    </aside>
  {/if}
</div>
{#if chosen === 'new'}<ToolForm app={studio.app} {look} {onsaved} {onlost} oncode={saveCode} onrequest={saveRequest} onservers={saveServers} onclose={() => (chosen = '')} />
{:else if editing}<ToolForm app={studio.app} {look} {onsaved} {onlost} {code} {request} {server} oncode={saveCode} onrequest={saveRequest} onservers={saveServers} onclose={() => (editing = false)} />{/if}

<style>
  .work { flex: 1; min-height: 0; display: flex; }
  section { flex: 1; min-width: 0; }
  aside { flex: none; width: clamp(330px, 36%, 440px); border-left: 1px solid var(--line); }
  .address { font-family: var(--mono); overflow-wrap: anywhere; }
  dl { margin: 0; display: grid; gap: 2px; }
  dt { font-weight: 600; overflow-wrap: anywhere; }
  dd { margin: 0 0 8px; font-size: 13px; }
  .end p { width: 100%; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13px; }
  caption { padding-bottom: 6px; text-align: left; font-size: 14px; font-weight: 600; }
  th { padding: 0 12px 4px 0; text-align: left; font-weight: 400; color: var(--muted); }
  td { padding: 8px 12px 8px 0; border-top: 1px solid var(--line); vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  @media (max-width: 860px) { .work { flex-direction: column; } aside { width: 100%; max-height: 60%; border-left: 0; border-top: 1px solid var(--line); } }
</style>
