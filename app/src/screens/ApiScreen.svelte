<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import ApiConnection from '../components/ApiConnection.svelte';
  import Calls from '../components/api/Calls.svelte';
  import Code from '../components/api/Code.svelte';
  import Conversation from '../components/api/Conversation.svelte';
  import Decide from '../components/api/Decide.svelte';
  import Numbers from '../components/api/Numbers.svelte';
  import Settings from '../components/api/Settings.svelte';
  import Speech from '../components/api/Speech.svelte';
  import Icon from '../components/Icon.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Language } from '../lib/examples.ts';
  import { FIRST_TABS, Once, type Request, type Tab, Talk, tabs } from '../lib/playground.svelte.ts';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.api;
  // svelte-ignore state_referenced_locally
  const talks = { chat: new Talk(app, 'chat'), characters: new Talk(app, 'characters'), agents: new Talk(app, 'agents') };
  // svelte-ignore state_referenced_locally
  const once = new Once(app);
  // For the names of agents.
  onMount(() => void app.studio.load());
  onDestroy(() => { once.close(); Object.values(talks).forEach((t) => t.stop()); });
  let chosen = $state<Tab | null>(null);
  /** Starts with what the loaded model can do. */
  const tab = $derived<Tab>(chosen ?? (!app.usable || app.model!.chats ? 'chat' : app.model!.embeds ? 'embeddings' : app.model!.decides ? 'decisions' : 'speech'));
  let language = $state<Language>('Python');
  let code = $state(false);
  /** Of the pages with a single request. */
  let single = $state<Request | null>(null);
  const talk = $derived(tab === 'chat' || tab === 'agents' || tab === 'characters' ? talks[tab] : null);
  const request = $derived(talk ? talk.request : single);
  /** The open one always stands in the bar. */
  const bar = $derived(tabs.filter((one, i) => i < FIRST_TABS || one === tab));
  let more = $state<HTMLElement>();
  function open(next: Tab) { more?.hidePopover(); once.close(); single = null; chosen = next; }
  /** In a small window the row of tabs scrolls, and the open one is always seen. */
  let row = $state<HTMLElement>();
  $effect(() => { void tab; void tick().then(() => row?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); });
  /** The arrows move between the tabs. */
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const row = event.currentTarget as HTMLElement;
    open(bar[(bar.indexOf(tab) + step + bar.length) % bar.length]!);
    void tick().then(() => row.querySelector<HTMLElement>('[aria-selected=true]')?.focus());
  }
</script>

{#if app.settings}
  <div class="api">
    <header>
      <div class="tabs" bind:this={row} role="tablist" aria-label={text.play.tabsLabel} tabindex="-1" onkeydown={move}>{#each bar as one (one)}<button class="plain" role="tab" aria-selected={tab === one} tabindex={tab === one ? 0 : -1} onclick={() => open(one)}>{text.play.tabs[one]}</button>{/each}</div>
      <button class="plain opener more" popovertarget="more-tabs">{text.play.moreTabs}<Icon name="down" /></button>
      <div id="more-tabs" class="menu" popover bind:this={more} aria-label={text.play.moreTabs}>{#each tabs.filter((one) => !bar.includes(one)) as one (one)}<button class="plain row" onclick={() => open(one)}>{text.play.tabs[one]}</button>{/each}</div>
      <span class="gap"></span>
      <ApiConnection {app} />
      {#if tab !== 'calls'}<button class={['opener', { primary: !code }]} aria-pressed={code} onclick={() => (code = !code)}><Icon name="api" />{text.play.code}</button>{/if}
    </header>
    {#if !app.usable && !(app.settings.autoLoad && app.models.length)}<p class="muted state">{text.off}</p>{/if}
    <div class="work">
      {#if talk}
        <div class="settings scroll">{#key tab}<Settings {talk} />{/key}</div>
        <div class="main">{#key tab}<Conversation {talk} />{/key}</div>
      {:else if tab === 'speech'}<Speech {once} bind:request={single} />
      {:else if tab === 'embeddings'}<Numbers {once} bind:request={single} />
      {:else if tab === 'decisions'}<Decide {once} bind:request={single} />
      {:else}<Calls {app} bind:language />{/if}
      {#if code && tab !== 'calls'}<Code {app} {request} bind:language onclose={() => (code = false)} />{/if}
    </div>
  </div>
{/if}

<style>
  .api { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 56px; padding: 0 16px 0 10px; border-bottom: 1px solid var(--line); }
  .gap { flex: 1; }
  .more { color: var(--muted); }
  .menu[popover] { position-area: bottom span-right; margin: 6px 0; min-width: 190px; }
  .tabs { flex: 0 1 auto; min-width: 0; align-self: stretch; display: flex; overflow-x: auto; scrollbar-width: none; }
  .tabs button { flex: none; min-height: 56px; padding: 0 13px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; color: var(--muted); }
  .tabs button:focus-visible { outline-offset: -3px; }
  .tabs [aria-selected='true'] { color: var(--text); font-weight: 600; border-bottom-color: var(--action); }
  header > :global(*) { flex-shrink: 0; }
  header > .tabs { flex-shrink: 1; }
  [aria-pressed='true'] { background: var(--selected); }
  .state { padding: 8px 20px; border-bottom: 1px solid var(--line); }
  .work { position: relative; flex: 1; min-height: 0; display: flex; }
  /* The same two columns on every page. */
  .work > :global(.settings) { flex: none; width: clamp(300px, 30%, 410px); border-right: 1px solid var(--line); }
  .work > :global(.main) { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .work :global(.result.scroll) { flex: 1; display: flex; flex-direction: column; gap: 16px; padding: 24px max(24px, calc(50% - 400px)); }
  .work :global(.result.scroll > *) { flex: none; }
  .work :global(textarea.text) { width: 100%; min-height: 110px; max-height: 300px; field-sizing: content; padding: 12px 14px; resize: vertical; background: var(--surface); color: var(--text); border: 1px solid var(--line-strong); border-radius: 6px; font-size: 15px; line-height: 1.5; }
  .work :global(.field) { display: grid; gap: 6px; font-size: 13px; color: var(--muted); }
  .work :global(.field textarea) { color: var(--text); }
  .work :global(.drop) { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; min-height: 84px; padding: 12px; border: 1px dashed var(--line-strong); border-radius: 6px; }
  .work :global(.send) { display: flex; align-items: center; gap: 14px; font-size: 13px; }
  .work :global(.send button) { min-width: 84px; font-size: 15px; }
  .work :global(.own .segments) { width: fit-content; }
  @media (max-width: 860px) {
    /* What does not fit beside the tabs goes below them. */
    header { flex-wrap: wrap; row-gap: 0; }
    header > :global(.opener) { margin: 8px 0; }
    .work { flex-direction: column; overflow-y: auto; }
    .work > :global(.settings) { width: 100%; border-right: 0; border-bottom: 1px solid var(--line); overflow: visible; }
    .work > :global(.main) { flex: none; min-height: 420px; }
  }
</style>
