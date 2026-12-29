<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { age, type Age } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { app, onopen }: { app: App; onopen: () => void } = $props();
  const text = strings.chats;
  const ages: Age[] = ['today', 'yesterday', 'older'];
  let wanted = $state('');
  let searching = $state(false);
  const found = $derived(app.chats.filter((c) => !c.call && c.title.toLowerCase().includes(wanted.trim().toLowerCase())));
  const groups = $derived(
    ages.map((name) => ({ name, chats: found.filter((c) => age(c.updated) === name) })).filter((g) => g.chats.length),
  );
  let asking = $state<string | null>(null);
  let naming = $state<string | null>(null);

  function search() {
    searching = !searching;
    wanted = '';
  }
  const select = (input: HTMLInputElement) => { input.focus(); input.select(); };
  function save(id: string, name: string) {
    if (naming !== id) return;
    naming = null;
    app.renameChat(id, name);
  }
  function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }, id: string) {
    if (event.isComposing) return;
    if (event.key === 'Enter') save(id, event.currentTarget.value);
    else if (event.key === 'Escape') naming = null;
  }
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
      {#each group.chats as chat (chat.id)}
        <li class={{ open: chat.id === app.chat?.id }}>
          {#if asking === chat.id}
            <div class="ask" role="group" aria-label={text.sure}>
              <p>{text.sure}</p>
              <button class="danger" onclick={() => { asking = null; app.removeChat(chat.id); }}>{text.remove}</button>
              <button onclick={() => (asking = null)}>{text.keep}</button>
            </div>
          {:else if naming === chat.id}
            <input class="name" aria-label={text.name} maxlength="100" value={chat.title} {@attach select} onkeydown={(e) => key(e, chat.id)} onblur={(e) => save(chat.id, e.currentTarget.value)} />
          {:else}
            <button class="plain title" data-content aria-current={chat.id === app.chat?.id ? 'true' : undefined} onclick={() => { app.openChat(chat.id); onopen(); }} title={chat.title}>{chat.title || text.untitled}</button>
            <span class="tools"><button class="plain icon" aria-label={`${text.rename}: ${chat.title}`} title={text.rename} onclick={() => (naming = chat.id)}><Icon name="edit" /></button>
            <button class="plain icon" aria-label={`${text.remove}: ${chat.title}`} title={text.remove} onclick={() => (asking = chat.id)}><Icon name="remove" /></button></span>
          {/if}
        </li>
      {/each}
    </ul>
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
  li { position: relative; display: flex; border-radius: 4px; }
  li:hover { background: var(--hover); }
  li.open { background: var(--selected); }
  .title { flex: 1; min-width: 0; padding: 4px 11px; border: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; }
  li .title.plain:hover:not(:disabled) { background: none; }
  /* They lie over the end of the name, so nothing moves. */
  .tools { position: absolute; inset: 0 0 0 auto; display: flex; color: var(--muted); background: var(--hover); border-radius: 0 4px 4px 0; opacity: 0; }
  li.open .tools { background: var(--selected); }
  li:is(:hover, :focus-within) .tools { opacity: 1; }
  li:is(:hover, :focus-within) .title { padding-right: 70px; }
  .name { flex: 1; min-width: 0; height: 32px !important; padding: 0 9px !important; }
  .ask { padding: 8px 10px; display: flex; flex-wrap: wrap; gap: 8px; }
  .ask p { width: 100%; }
</style>
