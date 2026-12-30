<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Character } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import ChatRow from './ChatRow.svelte';
  import ChatView from './ChatView.svelte';
  import Face from './Face.svelte';
  import Icon from './Icon.svelte';

  /** The page of one character: the chat with it, and the earlier ones beside it. */
  let { app, character }: { app: App; character: Character } = $props();
  const text = strings.characters;
  const chats = $derived(app.chats.filter((c) => c.character === character.id && !c.call));
  let menu = $state<HTMLElement>();
</script>

{#snippet rows()}<ul>{#each chats as chat (chat.id)}<ChatRow {app} {chat} plain onopen={() => menu?.hidePopover()} />{/each}</ul>{/snippet}

<div class="inside">
  <header>
    <button class="plain icon" aria-label={text.all} title={text.all} onclick={() => app.leaveCharacter()}><Icon name="back" /></button>
    <Face {character} size={30} /><h1 data-content>{character.name}</h1>
    {#if chats.length}<button class="plain opener small" popovertarget="character-chats">{text.earlier}<Icon name="down" /></button><div id="character-chats" class="menu" popover bind:this={menu} aria-label={text.earlier}>{@render rows()}</div>{/if}
    <button class="plain icon" aria-label={text.edit} title={text.edit} onclick={() => (app.persona = character.id)}><Icon name="edit" /></button>
    <button class="opener" onclick={() => app.openCharacter(character.id)}><Icon name="plus" />{text.newChat}</button>
  </header>
  <div class="work">
    {#if chats.length}<aside class="scroll" aria-label={text.earlier}><h2>{text.earlier}</h2>{@render rows()}</aside>{/if}
    <ChatView {app} />
  </div>
</div>

<style>
  .inside { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 0 16px 0 12px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .work { flex: 1; min-height: 0; display: flex; }
  aside { flex: none; width: 230px; padding: 12px 8px; border-right: 1px solid var(--line); }
  h2 { padding: 0 11px 8px; font-size: 13px; font-weight: 400; color: var(--muted); }
  ul { list-style: none; margin: 0; padding: 0; }
  .menu { width: 260px; max-height: 60vh; overflow-y: auto; }
  .small { display: none; }
  @media (max-width: 1100px) { aside { display: none; } .small { display: inline-flex; } }
</style>
