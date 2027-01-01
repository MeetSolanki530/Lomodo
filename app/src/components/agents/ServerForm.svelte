<script lang="ts">
  import { commandFrom, commandLine, pairsFrom, pairsText, serversFrom } from '../../lib/agents/config.ts';
  import type { McpServer } from '../../lib/backend/agents.ts';
  import { strings } from '../../lib/strings.ts';

  let { server, onsave }: { server?: McpServer; onsave: (servers: McpServer[]) => Promise<void> } = $props();
  const text = strings.agents;
  // svelte-ignore state_referenced_locally
  const s = server;
  let paste = $state('');
  let draft = $state({ name: s?.name ?? '', line: s?.command ? commandLine(s) : '', url: s?.url ?? '', env: pairsText(s?.env), headers: pairsText(s?.headers, ': ') });
  let failure = $state('');

  function pasted(value: string) {
    paste = value;
    const found = serversFrom(value)?.[0];
    if (found) draft = { name: draft.name || found.name, line: found.command ? commandLine(found) : '', url: found.url ?? '', env: pairsText(found.env), headers: pairsText(found.headers, ': ') };
  }
  async function save() {
    const id = s?.id ?? crypto.randomUUID();
    const url = draft.url.trim();
    const first: McpServer = url ? { id, name: draft.name.trim(), url, headers: pairsFrom(draft.headers) } : { id, name: draft.name.trim(), ...commandFrom(draft.line), env: pairsFrom(draft.env) };
    // A page may describe several servers at once.
    const more = (serversFrom(paste) ?? []).slice(1).map((one) => ({ ...one, id: crypto.randomUUID() }));
    failure = '';
    try { await onsave([first, ...more]); } catch (error) { failure = (error as Error).message; }
  }
</script>

<form id="tool-form" onsubmit={(e) => { e.preventDefault(); void save(); }}>
  {#if !s}<label class="paste">{text.paste}<textarea class="scroll mono" rows="4" spellcheck="false" placeholder={text.pasteHint} value={paste} oninput={(e) => pasted(e.currentTarget.value)}></textarea></label>{/if}
  <div>
  <label>{text.serverName}<input bind:value={draft.name} /></label>
  <label>{text.command}<input class="mono" spellcheck="false" placeholder={text.commandHint} bind:value={draft.line} /></label>
  <label>{text.url}<input class="mono" spellcheck="false" placeholder="https://" bind:value={draft.url} /></label>
  {#if draft.url.trim()}<label>{text.headers}<textarea class="scroll mono" rows="2" spellcheck="false" placeholder={text.headersHint} bind:value={draft.headers}></textarea></label>
  {:else}<label>{text.env}<textarea class="scroll mono" rows="2" spellcheck="false" placeholder={text.envHint} bind:value={draft.env}></textarea></label>{/if}
  </div>
  {#if failure}<p class="error" role="alert">{failure}</p>{/if}
</form>

<style>
  .paste textarea { height: max(240px, calc(min(640px, 100vh - 146px) - 190px)); min-height: 0; max-height: none; field-sizing: fixed; font-family: var(--mono); font-size: 13px !important; resize: none; }
  form { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 24px; align-items: start; }
  form > div { display: grid; gap: 12px; }
  form > div:first-child { grid-column: 1 / -1; }
  .error { grid-column: 1 / -1; margin: 0; }
  @media (max-width: 760px) { form { grid-template-columns: 1fr; } }
</style>
