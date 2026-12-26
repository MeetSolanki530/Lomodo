<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { age, type Age } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chats;
  const ages: Age[] = ['today', 'yesterday', 'older'];
  const groups = $derived(
    ages.map((name) => ({ name, chats: app.chats.filter((c) => age(c.updated) === name) })).filter((g) => g.chats.length),
  );
  let asking = $state<string | null>(null);
  let naming = $state<string | null>(null);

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

<aside class="scroll" aria-label={text.list}>
  <button class="create" onclick={() => app.openChat(null)}>{text.create}</button>
  {#each groups as group (group.name)}
    <h2>{text[group.name]}</h2>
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
            <button class="plain title" data-content aria-current={chat.id === app.chat?.id ? 'true' : undefined} onclick={() => app.openChat(chat.id)} title={chat.title}>{chat.title || text.untitled}</button>
            <button class="plain icon tool" aria-label={`${text.rename}: ${chat.title}`} title={text.rename} onclick={() => (naming = chat.id)}><Icon name="edit" /></button>
            <button class="plain icon tool" aria-label={`${text.remove}: ${chat.title}`} title={text.remove} onclick={() => (asking = chat.id)}><Icon name="remove" /></button>
          {/if}
        </li>
      {/each}
    </ul>
  {/each}
</aside>

<style>
  aside { width: 232px; flex: none; background: var(--ground); padding: 12px 10px; }
  .create { width: 100%; background: var(--surface); font-weight: 600; }
  h2 { font-size: 13px; font-weight: 500; color: var(--muted); padding: 16px 10px 4px; }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; border-radius: 5px; }
  li:hover { background: var(--hover); }
  li.open { background: var(--selected); }
  .title { flex: 1; min-width: 0; padding: 4px 10px; text-align: left; overflow: hidden; text-overflow: ellipsis; }
  li .title.plain:hover:not(:disabled) { background: none; }
  /* Out of the way until needed, so names have the full width. */
  .tool { width: 0; flex: none; overflow: hidden; border-width: 0; opacity: 0; color: var(--muted); }
  li:is(:hover, :focus-within) .tool { width: 28px; opacity: 1; }
  .name { flex: 1; min-width: 0; height: 32px !important; padding: 0 9px !important; }
  .ask { padding: 8px 10px; display: flex; flex-wrap: wrap; gap: 8px; }
  .ask p { width: 100%; }
  @media (max-width: 760px) { aside { width: 176px; } }
</style>
