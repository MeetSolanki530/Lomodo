<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { ChatSummary } from '../lib/backend/types.ts';
  import { age, type Age } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import ChatRow from './ChatRow.svelte';
  import Icon from './Icon.svelte';

  let { app, onopen }: { app: App; onopen: () => void } = $props();
  const text = strings.chats;
  const ages: Age[] = ['today', 'yesterday', 'older'];
  let wanted = $state('');
  let searching = $state(false);
  /** So many of each day are shown at first, and with each click more. */
  const STEP = 6;
  let shown = $state<Record<Age, number>>({ today: STEP, yesterday: STEP, older: STEP });
  /** The open chat is always among them. */
  const cut = (name: Age, chats: ChatSummary[]) => { const at = chats.findIndex((c) => c.id === app.chat?.id); return chats.slice(0, Math.max(shown[name], at + 1)); };
  const found = $derived(app.chats.filter((c) => !c.call && (!c.project || wanted.trim() !== '') && c.title.toLowerCase().includes(wanted.trim().toLowerCase())));
  const groups = $derived(
    ages.map((name) => ({ name, chats: found.filter((c) => age(c.updated) === name) })).filter((g) => g.chats.length),
  );
  function search() {
    searching = !searching;
    wanted = '';
  }
  const select = (input: HTMLInputElement) => { input.focus(); input.select(); };
</script>

<section class="scroll" aria-label={text.heading}>
  <header>
    <h2>{text.heading}</h2>
    <button class="plain icon" aria-label={text.search} title={text.search} aria-expanded={searching} onclick={search}><Icon name={searching ? 'close' : 'search'} /></button>
    <button class="plain icon" aria-label={text.create} title={text.create} onclick={() => { app.openChat(null); onopen(); }}><Icon name="plus" /></button>
  </header>
  {#if searching}
    <input class="find" type="search" aria-label={text.search} placeholder={text.nameHint} bind:value={wanted} {@attach select} onkeydown={(e) => { if (e.key === 'Escape') search(); }} />
    {#if !found.length}<p class="muted none">{text.nothing}</p>{/if}
  {/if}
  {#each groups as group (group.name)}
    <h3>{text[group.name]}</h3>
    <ul>
      {#each wanted.trim() ? group.chats : cut(group.name, group.chats) as chat (chat.id)}
        <ChatRow {app} {chat} {onopen} />
      {/each}
    </ul>
    {#if !wanted.trim() && cut(group.name, group.chats).length < group.chats.length}<button class="plain more" onclick={() => (shown[group.name] = cut(group.name, group.chats).length + STEP)}>{text.more}</button>{/if}
  {/each}
</section>

<style>
  section { flex: 1; margin-top: 8px; padding-top: 6px; border-top: 1px solid var(--line); }
  header { display: flex; align-items: center; padding-left: 11px; color: var(--muted); }
  h2 { flex: 1; font-size: 15px; color: var(--text); }
  .find { width: calc(100% - 8px); margin: 6px 4px 2px; font-size: 14px; }
  .none { padding: 12px 10px; }
  h3 { font-size: 13px; font-weight: 400; color: var(--muted); padding: 8px 11px 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  .more { width: 100%; min-height: 30px; padding: 0 11px; border: 0; text-align: left; font-size: 13px; color: var(--action); }
</style>
