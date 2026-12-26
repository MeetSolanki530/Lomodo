<script lang="ts">
  import ChatList from '../components/ChatList.svelte';
  import Composer from '../components/Composer.svelte';
  import MessageView from '../components/MessageView.svelte';
  import ModelChoice from '../components/ModelChoice.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import Usage from '../components/Usage.svelte';
  import { strings } from '../lib/strings.ts';

  let { app }: { app: App } = $props();
  const text = strings.chat;
  let view = $state<HTMLElement>();
  let follow = true;
  const chatty = $derived(app.models.filter((m) => m.chats));
  const messages = $derived(app.chat?.messages ?? []);

  /** Pictures and long answers change the height later than the text. */
  function watchHeight(column: HTMLElement) {
    const observer = new ResizeObserver(() => { if (follow && view) view.scrollTop = view.scrollHeight; });
    observer.observe(column);
    return () => observer.disconnect();
  }

  // Follow the answer, unless the reader has scrolled up.
  $effect(() => {
    const last = messages.at(-1);
    void last?.text;
    void last?.thinking;
    if (follow && view) view.scrollTop = view.scrollHeight;
  });
</script>

<ChatList {app} />
<section>
  <div class="view scroll" bind:this={view} onscroll={() => { if (view) follow = view.scrollHeight - view.scrollTop - view.clientHeight < 40; }}>
    {#if messages.length}
      <div class="column" role="log" aria-label={text.transcript} {@attach watchHeight}>
        {#each messages as message (message.id)}
          <MessageView {message} last={message === messages.at(-1)} live={app.replying && message === messages.at(-1)} onretry={() => app.retry()}
            canSpeak={app.model?.audioOut} speaking={app.speaking === message.id} onspeak={() => (app.speaking === message.id ? app.silence() : app.speak(message))} />
        {/each}
      </div>
    {:else if app.status && app.status.state !== 'loading'}
      <div class="column empty">
        {#if app.model?.embeds}
          <h1>{text.cannot(app.model.name)}</h1>
          <button class="primary" onclick={() => (app.screen = 'embeddings')}>{text.toEmbeddings}</button>
        {:else if app.model?.transcribes}
          <h1>{text.onlyHears(app.model.name)}</h1>
          <button class="primary" onclick={() => (app.screen = 'transcribe')}>{text.toTranscribe}</button>
        {:else if app.model && !app.model.chats}
          <h1>{text.onlyDecides(app.model.name)}</h1>
          <button class="primary" onclick={() => (app.screen = 'decisions')}>{text.toDecisions}</button>
        {:else if app.model}
          <h1>{text.ready(app.model.name)}</h1>
          <p class="muted">{text.private}</p>
        {:else if chatty.length}
          <h1>{text.idle}</h1>
          <ModelChoice models={chatty} label={text.load} hint={text.pick} onpick={(id) => app.load(id)} />
        {:else}
          <h1>{text.none}</h1>
          <button class="primary" onclick={() => (app.screen = 'models')}>{text.find}</button>
        {/if}
      </div>
    {/if}
  </div>
  <div class="bottom">{#key app.chat?.id}<Composer {app} />{/key}
    {#if app.model && app.status}<Usage status={app.status} />{/if}
  </div>
</section>

<style>
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .view { flex: 1; }
  .column { max-width: 740px; margin: 0 auto; padding: 26px 24px; }
  .empty { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: flex-start; gap: 12px; }
  .bottom { width: 100%; max-width: 740px; margin: 0 auto; padding: 0 24px 18px; }
</style>
