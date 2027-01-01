<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Character } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import ChatView from './ChatView.svelte';
  import Face from './Face.svelte';
  import Icon from './Icon.svelte';
  import ModelMenu from './ModelMenu.svelte';

  /** The page of one character: the chat with it. Its other chats stand in the menu. */
  let { app, character, hidden, onlist }: { app: App; character: Character; /** The list of all is not beside it. */ hidden: boolean; onlist: () => void } = $props();
  const text = strings.characters;
</script>

<div class="inside">
  <header>
    <button class={['plain', 'icon', 'list', { hidden }]} aria-label={text.showList} title={text.showList} onclick={onlist}><Icon name="side" /></button>
    <ModelMenu {app} of="chat" />
    <Face {character} size={30} /><h1 data-content>{character.name}</h1>
    <button class="plain icon" aria-label={text.edit} title={text.edit} onclick={() => (app.persona = character.id)}><Icon name="edit" /></button>
    <button class="opener" onclick={() => app.openCharacter(character.id)}><Icon name="plus" />{text.newChat}</button>
  </header>
  <div class="work"><ChatView {app} /></div>
</div>

<style>
  .inside { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 0 16px 0 12px; border-bottom: 1px solid var(--line); }
  .list:not(.hidden) { display: none; }
  @media (max-width: 760px) { .list:not(.hidden) { display: inline-grid; } }
  /* Only the chat scrolls. */
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
  h1 { flex: 1; min-width: 0; font-size: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
