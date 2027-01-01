<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { ChatSummary } from '../lib/backend/types.ts';
  import { clock } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Face from './Face.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';

  /** A chat or a call in the side panel. Its buttons lie over the end of the name, so nothing moves. */
  let { app, chat, inner = false, onopen }: { app: App; chat: ChatSummary; /** Below its project. */ inner?: boolean; onopen: () => void } = $props();
  const text = strings.chats;
  const move = strings.projects;
  const asking = $derived(app.deleting === chat.id);
  let naming = $state(false);
  let menu = $state<HTMLElement>();
  const who = $derived(chat.character ? app.characters.find((c) => c.id === chat.character) : undefined);
  /** The chat is the one on the page now. */
  const here = $derived(chat.call ? app.screen === 'talk' && !app.talking && chat.id === app.openedCall : chat.id === app.chat?.id && app.screen === (app.ofCharacter(chat) ? 'characters' : 'chat'));
  const others = $derived(app.projects.filter((p) => p.id !== chat.project));

  const select = (input: HTMLInputElement) => { input.focus(); input.select(); };
  function save(name: string) {
    if (!naming) return;
    naming = false;
    void app.renameChat(chat.id, name);
  }
  function key(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.isComposing) return;
    if (event.key === 'Enter') save(event.currentTarget.value);
    else if (event.key === 'Escape') naming = false;
  }
  function to(project: string | null) { menu?.hidePopover(); void app.moveChat(chat.id, project); }
</script>

<li class={{ open: here, inner }}>
  {#if asking}
    <div class="ask" role="group" aria-label={text.sure}>
      <p data-content>{text.sureOf(chat.title)}</p>
      <button class="danger" onclick={() => void app.removeChat(chat.id)}>{text.remove}</button>
      <button onclick={() => (app.deleting = null)}>{text.keep}</button>
    </div>
  {:else if naming}
    <input class="name" aria-label={text.name} maxlength="100" value={chat.title} {@attach select} onkeydown={key} onblur={(e) => save(e.currentTarget.value)} />
  {:else}
    <button class="plain title" data-content aria-current={here ? 'true' : undefined} onclick={() => { if (chat.call) app.openCall(chat.id); else void app.openChat(chat.id); onopen(); }} title={who ? `${chat.title}, ${who.name}` : chat.title}>{#if app.answering === chat.id && !here}<span class="answers" title={text.answers}><Mark size={16} does="thinks" /></span>{/if}<span class="words">{chat.title || text.untitled}</span>{#if who}<span class="tag"><Face character={who} size={18} /><span class="hidden-label">{who.name}</span></span>{:else if chat.call}<span class="tag call"><Icon name="phone" /><span class="hidden-label">{strings.talk.call}</span>{clock(chat.call.seconds)}</span>{/if}</button>
    <span class="tools">
      {#if app.projects.length && !who && !chat.call}<button class="plain icon" aria-label={move.moveOf(chat.title)} title={move.move} popovertarget="move-{chat.id}"><Icon name="project" /></button>{/if}
      <button class="plain icon" aria-label={`${text.rename}: ${chat.title}`} title={text.rename} onclick={() => (naming = true)}><Icon name="edit" /></button>
      <button class="plain icon" aria-label={`${text.remove}: ${chat.title}`} title={text.remove} onclick={() => (app.deleting = chat.id)}><Icon name="remove" /></button>
    </span>
    <div id="move-{chat.id}" class="menu" popover aria-label={move.moveOf(chat.title)} bind:this={menu}>
      <p class="muted">{move.move}</p>
      {#each others as project (project.id)}<button class="plain row" onclick={() => to(project.id)}><span class="sign" style:--of={project.colour}><Icon name="project" /></span><span data-content>{project.name}</span></button>{/each}
      {#if chat.project}<button class="plain row" onclick={() => to(null)}><Icon name="chat" />{move.out}</button>{/if}
    </div>
  {/if}
</li>

<style>
  li { position: relative; display: flex; border-radius: 4px; }
  li:hover { background: var(--hover); }
  li.open { background: var(--selected); }
  li.open .title { font-weight: 650; }
  .title { flex: 1; min-width: 0; display: flex; align-items: center; padding: 4px 11px; border: 0; text-align: left; }
  .answers { flex: none; display: grid; margin-right: 7px; }
  .words { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* Whose chat it is. It makes room for the buttons. */
  .tag { flex: none; display: grid; place-items: center; height: 24px; margin-left: auto; padding: 0 8px; border: 1px solid var(--line-strong); border-radius: 12px; }
  .tag.call { grid-auto-flow: column; gap: 5px; height: 22px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--muted); }
  .tag.call :global(svg) { width: 13px; height: 13px; }
  .words:has(+ .tag) { margin-right: 8px; }
  li:is(:hover, :focus-within) .tag { display: none; }
  .inner .title { padding-left: 41px; }
  li .title.plain:hover:not(:disabled) { background: none; }
  .tools { position: absolute; inset: 0 0 0 auto; display: flex; color: var(--muted); background: var(--hover); border-radius: 0 4px 4px 0; opacity: 0; }
  li.open .tools { background: var(--selected); }
  li:is(:hover, :focus-within) .tools, .tools:has(+ :popover-open) { opacity: 1; }
  li:is(:hover, :focus-within) .title { padding-right: 70px; }
  li:is(:hover, :focus-within) .title:has(+ .tools > :nth-child(3)) { padding-right: 102px; }
  .name { flex: 1; min-width: 0; height: 32px !important; padding: 0 9px !important; }
  .ask { padding: 8px 10px; display: flex; flex-wrap: wrap; gap: 8px; }
  .ask p { width: 100%; }
  .menu[popover] { position-area: bottom span-right; margin: 4px 0; min-width: 200px; max-height: 60vh; overflow-y: auto; }
  .menu p { padding: 4px 10px; font-size: 13px; }
  .sign { display: grid; }
</style>
