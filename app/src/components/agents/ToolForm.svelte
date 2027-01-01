<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { AgentCalls, CodeTool, HttpTool, McpServer } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';
  import type { App } from '../../lib/app.svelte.ts';
  import Sheet from '../Sheet.svelte';
  import CodeForm from './CodeForm.svelte';
  import RequestForm from './RequestForm.svelte';
  import ServerForm from './ServerForm.svelte';

  /** A new tool of any kind, or a change of one. The popup keeps its size while the kind changes. */
  let { app, look, code, request, server, oncode, onrequest, onservers, onsaved, onlost, onclose }: { app: App; look: AgentCalls['checkCode']; code?: CodeTool; request?: HttpTool; server?: McpServer; /** Each gives the key of what was saved. */ oncode: (tool: CodeTool) => Promise<string>; onrequest: (tool: HttpTool) => Promise<string>; onservers: (all: McpServer[]) => Promise<string>; onsaved: (key: string) => void; onlost: (error: unknown) => void; onclose: () => void } = $props();
  const text = strings.agents;
  const KINDS = ['code', 'mcp', 'http'] as const;
  const fresh = $derived(!code && !request && !server);
  // svelte-ignore state_referenced_locally
  let kind = $state<(typeof KINDS)[number]>(request ? 'http' : server ? 'mcp' : 'code');
  let busy = $state(false);
  const during = <T,>(work: (given: T) => Promise<string>) => async (given: T) => {
    busy = true;
    // Packages can take minutes. Who closes the popup meanwhile may have another one open when they are there.
    try { const key = await work(given); drop(); if (open) onsaved(key); } catch (error) { if (open) throw error; onlost(error); } finally { busy = false; }
  };
  /** After the popup is gone, because its form keeps what stands in it. */
  const drop = () => void tick().then(() => { if (fresh) app.forms.delete('tool new'); });
  let open = true;
  onDestroy(() => { open = false; });
</script>

<Sheet title={fresh ? text.createTool : code?.name ?? request?.name ?? server?.name ?? ''} close={text.close} width={1120} high={640} {onclose}>
  {#if fresh}
    <div class="kinds" role="radiogroup" aria-label={text.columns.kind}>
      {#each KINDS as one (one)}<label class={{ on: kind === one }}><input type="radio" name="tool-kind" value={one} bind:group={kind} disabled={busy} /><span><strong>{text.kindsOfTool[one][0]}</strong><span class="muted">{text.kindsOfTool[one][1]}</span></span></label>{/each}
    </div>
  {/if}
  <div class="form">
    {#if kind === 'code'}<CodeForm {app} tool={code} {look} onsave={during(oncode)} />
    {:else if kind === 'mcp'}<ServerForm {server} onsave={during(onservers)} />
    {:else}<RequestForm tool={request} onsave={during(onrequest)} />{/if}
  </div>
  {#snippet foot()}<p class="muted">{kind === 'code' ? text.codeSafe : kind === 'mcp' ? text.serverSafe : ''}</p><button type="button" onclick={() => { onclose(); drop(); }}>{text.cancel}</button><button class="primary" form="tool-form" disabled={busy}>{busy ? (kind === 'code' ? text.installing : text.saving) : text.save}</button>{/snippet}
</Sheet>

<style>
  .kinds { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .kinds label { display: flex; align-items: flex-start; gap: 10px; padding: 8px 12px; border: 1px solid var(--line-strong); border-radius: 4px; cursor: pointer; }
  .kinds label.on { border-color: var(--action); background: var(--selected, var(--hover)); }
  .kinds input { margin-top: 3px; }
  .kinds span span { display: block; font-size: 13px; }
  .kinds strong { font-weight: 600; }
  .form { flex: 1 1 0 !important; min-height: 0; display: flex; flex-direction: column; }
  p { flex: 1; min-width: 0; margin: 0; font-size: 13px; }
</style>
