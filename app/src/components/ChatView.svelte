<script lang="ts">
  import Composer from './Composer.svelte';
  import Loading from './Loading.svelte';
  import MessageView from './MessageView.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import Face from './Face.svelte';
  import Formatted from './Formatted.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chat;
  let view = $state<HTMLElement>();
  let follow = true;
  const chatty = $derived(app.models.filter((m) => m.chats));
  const messages = $derived(app.chat?.messages ?? []);
  /** Another one for each new chat. */
  const greeting = $derived.by(() => { void app.chat?.id; const all = strings.greetings(new Date().getHours(), app.settings?.userName); return all[Math.floor(Math.random() * all.length)]; });

  /** Pictures and long answers change the height later than the text. */
  function watchHeight(column: HTMLElement) {
    const observer = new ResizeObserver(() => { if (follow && view) view.scrollTop = view.scrollHeight; });
    observer.observe(column);
    return () => observer.disconnect();
  }

  /** Opening the thinking is a wish to read it, so the page stays where it is. */
  function reading(event: Event) {
    if ((event.target as HTMLElement).closest('summary')) follow = false;
  }

  // A new question is followed again.
  $effect(() => { if (messages.length) follow = true; });
  // Follow the answer, unless the reader has scrolled up.
  $effect(() => {
    const last = messages.at(-1);
    void last?.text;
    void last?.thinking;
    if (follow && view) view.scrollTop = view.scrollHeight;
  });
</script>

<section>
  <div class="view scroll" bind:this={view} onscroll={() => { if (view) follow = view.scrollHeight - view.scrollTop - view.clientHeight < 40; }}>
    {#if messages.length}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Enter on a summary is a click too) -->
      <div class="column" role="log" aria-label={text.transcript} {@attach watchHeight} onclick={reading}>
        {#each messages as message, i (message.id)}
          <!-- The welcome of a character was read before the first question. The model still knows it. -->
          {#if i || message.role === 'user' || !app.character}<MessageView {message} times={app.settings?.times} character={app.character} waiting={!app.ready && app.model ? strings.memory.loading(app.model.name) : undefined} last={message === messages.at(-1)} live={app.replying && message === messages.at(-1)} onretry={() => app.retry()}
            later={i < messages.length - 2} canAsk={app.canChat && !app.replying} onask={(words, apart) => app.ask(message.id, words, apart)} onbranch={() => app.branch(message.id)}
            canSpeak speaking={app.speaking === message.id} onspeak={() => (app.speaking === message.id ? app.silence() : app.speak(message))}
            writing={message === messages.at(-1) ? app.writing : 0} onrate={i ? (good, why) => app.rate(message, good, why) : undefined} onsave={(file) => app.saveFile(file)} />{/if}
          {#if app.chat?.branch?.at === message.id}{const from = $derived(app.chat.branch)}<p class="branched"><Icon name="branch" /><span>{text.branched}</span>{#if app.chats.some((c) => c.id === from.chat)}<button class="plain" data-content onclick={() => app.openChat(from.chat)}>{from.title || strings.chats.untitled}</button>{:else}<span data-content>{from.title || strings.chats.untitled}</span>{/if}</p>{/if}
        {/each}
      </div>
    {:else if app.character}
      <div class="meet"><Face character={app.character} size={72} /><h1 data-content>{app.character.name}</h1>{#if app.character.about}<p class="muted" data-content>{app.character.about}</p>{/if}
        {#if app.opening}<div class="opening" data-content><Formatted source={app.opening} /></div>{/if}
        <div class="starters">{#each app.character.starters as one}<button data-content disabled={!app.canChat} onclick={() => app.send(one)}>{one}</button>{/each}{#if app.character.firsts.length}<button class="plain opener" onclick={() => app.beginning++}><Icon name="retry" />{strings.characters.other}</button>{/if}</div>
        {#if app.status && !chatty.length}{@render find()}{/if}</div>
    {:else if app.status && !chatty.length}<div class="column empty"><h1>{text.none}</h1>{@render find()}</div>
    {:else if app.status}<h1 class="ask">{greeting}</h1>
    {/if}
  </div>
  <div class="bottom">{#if app.loading}<Loading {app} line />{/if}{#key app.chat?.id}<Composer {app} hint={app.character ? strings.characters.write(app.character.name) : undefined} />{/key}</div>
</section>
{#snippet find()}<button class="primary" onclick={() => (app.screen = 'models')}>{text.find}</button>{/snippet}

<style>
  section { --scale: var(--chat-scale); flex: 1; min-width: 0; display: flex; flex-direction: column; }
  /* Between what came along from the other chat and what is new. */
  .branched { display: flex; align-items: center; gap: 8px; margin: 22px 0; font-size: 14px; color: var(--muted); }
  .branched::before, .branched::after { content: ''; flex: 1; height: 1px; background: var(--line); }
  .branched button { min-width: 0; min-height: 26px; padding: 0 6px; margin-left: -6px; overflow: hidden; text-overflow: ellipsis; font-weight: 600; color: var(--action); }
  .branched > :global(svg) { flex: none; width: 16px; height: 16px; }
  /* The message box stays where it is. Only what is above it changes. */
  .view { flex: 1; display: flex; flex-direction: column; }
  .column { width: 100%; max-width: var(--chat-width); margin: 0 auto; padding: 28px 24px; }
  .bottom { position: relative; flex: none; width: 100%; max-width: var(--chat-width); margin: 0 auto; padding: 0 24px 16px; }
  .meet, .ask, .empty { margin-block: auto; }
  .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 14px; }
  .meet { display: grid; justify-items: center; gap: 8px; width: 100%; max-width: 768px; margin-inline: auto; padding: 24px 24px 56px; text-align: center; }
  .meet h1 { font-size: 26px; font-weight: 600; }
  .opening { max-width: 620px; margin-top: 8px; }
  .starters { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 6px; }
  .starters button { white-space: normal; min-height: 38px; }
  .ask { user-select: none; padding: 24px 24px 56px; text-align: center; text-wrap: balance; font-size: clamp(26px, 3.2vw, 38px); font-weight: 500; line-height: 1.25; letter-spacing: -0.01em; }
</style>
