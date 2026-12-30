<script lang="ts">
  import Composer from '../components/Composer.svelte';
  import Loading from '../components/Loading.svelte';
  import MessageView from '../components/MessageView.svelte';
  import ModelChoice from '../components/ModelChoice.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from '../components/Icon.svelte';
  import ProjectForm from '../components/ProjectForm.svelte';
  import ProjectPanel from '../components/ProjectPanel.svelte';

  let { app }: { app: App } = $props();
  let details = $state(false);
  let editing = $state(false);
  const text = strings.chat;
  let view = $state<HTMLElement>();
  let follow = true;
  const chatty = $derived(app.models.filter((m) => m.chats));
  const messages = $derived(app.chat?.messages ?? []);
  /** Nothing is said yet, and the message can be written: it stands in the middle. */
  const loads = $derived(!messages.length && app.loading !== null && chatty.some((m) => m.id === app.loading!.id));
  const start = $derived(!messages.length && (loads || (app.model?.chats ?? false)));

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

{#snippet conversation()}
<section class={{ start }}>
  <div class="view scroll" bind:this={view} onscroll={() => { if (view) follow = view.scrollHeight - view.scrollTop - view.clientHeight < 40; }}>
    {#if messages.length}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Enter on a summary is a click too) -->
      <div class="column" role="log" aria-label={text.transcript} {@attach watchHeight} onclick={reading}>
        {#each messages as message, i (message.id)}
          <MessageView {message} waiting={!app.ready && app.model ? strings.memory.loading(app.model.name) : undefined} last={message === messages.at(-1)} live={app.replying && message === messages.at(-1)} onretry={() => app.retry()}
            later={i < messages.length - 2} canAsk={app.canChat && !app.replying} onask={(words, apart) => app.ask(message.id, words, apart)} onbranch={() => app.branch(message.id)}
            canSpeak={app.model?.audioOut} speaking={app.speaking === message.id} onspeak={() => (app.speaking === message.id ? app.silence() : app.speak(message))}
            writing={message === messages.at(-1) ? app.writing : 0} onrate={(good, why) => app.rate(message, good, why)} onsave={(file) => app.saveFile(file)} />
        {/each}
      </div>
    {:else if loads}<Loading {app} />
    {:else if start}<h1 class="ask">{text.start}</h1>
    {:else if app.status && app.status.state !== 'loading'}
      <div class="column empty">
          <h1>{app.model ? text.cannot[app.model.embeds ? 'embeds' : app.model.transcribes ? 'transcribes' : 'decides'](app.model.name) : chatty.length ? text.idle : text.none}</h1>
          {#if chatty.length}<ModelChoice {app} models={chatty} label={text.load} hint={text.pick} onpick={(id) => app.load(id)} />
          {:else}<button class="primary" onclick={() => (app.screen = 'models')}>{text.find}</button>{/if}
      </div>
    {/if}
  </div>
  <div class="bottom">{#key app.chat?.id}<Composer {app} />{/key}</div>
</section>
{/snippet}

{#if app.project && app.chat}
  <div class="inside">
    <header>
      <button class="plain opener" onclick={() => app.openProject(app.project!.id)}><span class="sign" style:--of={app.project.colour}><Icon name="project" /></span><span data-content>{app.project.name}</span></button>
      <button class="plain icon" aria-label={strings.projects.details} title={strings.projects.details} aria-expanded={details} onclick={() => (details = !details)}><Icon name={details ? 'close' : 'side'} /></button>
    </header>
    <div class="work">{@render conversation()}{#if details}<ProjectPanel {app} project={app.project} onedit={() => (editing = true)} />{/if}</div>
  </div>
  {#if editing}<ProjectForm {app} project={app.project} onclose={() => (editing = false)} />{/if}
{:else}{@render conversation()}{/if}

<style>
  .inside { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 12px 0 14px; border-bottom: 1px solid var(--line); }
  .sign { display: grid; }
  .work { flex: 1; min-height: 0; display: flex; }
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .view { flex: 1; }
  .column { max-width: 768px; margin: 0 auto; padding: 28px 24px; }
  .empty { height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 14px; }
  .bottom { width: 100%; max-width: 768px; margin: 0 auto; padding: 0 24px 16px; }
  .start { justify-content: center; }
  .start .view { flex: none; overflow: visible; }
  .start .bottom { padding-bottom: 0; }
  .ask { user-select: none; padding: 0 24px 24px; text-align: center; font-size: 28px; font-weight: 600; }
</style>
