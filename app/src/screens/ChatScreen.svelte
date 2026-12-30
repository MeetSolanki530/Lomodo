<script lang="ts">
  import Composer from '../components/Composer.svelte';
  import Loading from '../components/Loading.svelte';
  import MessageView from '../components/MessageView.svelte';
  import ModelChoice from '../components/ModelChoice.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from '../components/Icon.svelte';
  import Face from '../components/Face.svelte';
  import Formatted from '../components/Formatted.svelte';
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
          <MessageView {message} times={app.settings?.times} character={app.character} waiting={!app.ready && app.model ? strings.memory.loading(app.model.name) : undefined} last={message === messages.at(-1)} live={app.replying && message === messages.at(-1)} onretry={() => app.retry()}
            later={i < messages.length - 2} canAsk={app.canChat && !app.replying} onask={(words, apart) => app.ask(message.id, words, apart)} onbranch={() => app.branch(message.id)}
            canSpeak={app.model?.audioOut} speaking={app.speaking === message.id} onspeak={() => (app.speaking === message.id ? app.silence() : app.speak(message))}
            writing={message === messages.at(-1) ? app.writing : 0} onrate={i ? (good, why) => app.rate(message, good, why) : undefined} onsave={(file) => app.saveFile(file)} />
        {/each}
      </div>
    {:else if loads}<Loading {app} />
    {:else if start && app.character}
      <div class="meet"><Face character={app.character} size={72} /><h1 data-content>{app.character.name}</h1>{#if app.character.about}<p class="muted" data-content>{app.character.about}</p>{/if}
        {#if app.opening}<div class="opening" data-content><Formatted source={app.opening} /></div>{/if}
        <div class="starters">{#each app.character.starters as one}<button data-content disabled={!app.canChat} onclick={() => app.send(one)}>{one}</button>{/each}{#if app.character.firsts.length}<button class="plain opener" onclick={() => app.beginning++}><Icon name="retry" />{strings.characters.other}</button>{/if}</div></div>
    {:else if start}<h1 class="ask">{text.start}</h1>
    {:else if app.status && app.status.state !== 'loading'}
      <div class="column empty">
          <h1>{app.model ? text.cannot[app.model.embeds ? 'embeds' : app.model.transcribes ? 'transcribes' : 'decides'](app.model.name) : chatty.length ? text.idle : text.none}</h1>
          {#if chatty.length}<ModelChoice {app} models={chatty} label={text.load} hint={text.pick} onpick={(id) => app.load(id)} />
          {:else}<button class="primary" onclick={() => (app.screen = 'models')}>{text.find}</button>{/if}
      </div>
    {/if}
  </div>
  <div class="bottom">{#key app.chat?.id}<Composer {app} hint={app.character ? strings.characters.write(app.character.name) : undefined} />{/key}</div>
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
{:else if app.character && app.chat}
  {const who = $derived(app.character)}
  <div class="inside">
    <header><span class="with"><Face character={who} size={30} /><b data-content>{who.name}</b></span>
      <span class="with"><button class="plain icon" aria-label={strings.characters.edit} title={strings.characters.edit} onclick={() => { app.persona = who.id; app.screen = 'characters'; }}><Icon name="edit" /></button><button class="plain icon" aria-label={strings.characters.newChat} title={strings.characters.newChat} onclick={() => app.openCharacter(who.id)}><Icon name="plus" /></button></span></header>
    <div class="work">{@render conversation()}</div>
  </div>
{:else}{@render conversation()}{/if}

<style>
  .inside { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 12px 0 14px; border-bottom: 1px solid var(--line); }
  .sign { display: grid; }
  .with { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .with + .with { gap: 0; }
  .meet { display: grid; justify-items: center; gap: 8px; padding: 0 24px 24px; text-align: center; }
  .meet h1 { font-size: 26px; font-weight: 600; }
  .opening { max-width: 620px; max-height: 34vh; overflow-y: auto; margin-top: 8px; }
  .starters { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 6px; }
  .starters button { white-space: normal; min-height: 38px; }
  .work { flex: 1; min-height: 0; display: flex; }
  section { --scale: var(--chat-scale); flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .view { flex: 1; }
  .column { max-width: var(--chat-width); margin: 0 auto; padding: 28px 24px; }
  .empty { height: 100%; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 14px; }
  .bottom { width: 100%; max-width: var(--chat-width); margin: 0 auto; padding: 0 24px 16px; }
  .start { justify-content: center; }
  .start .view { flex: none; overflow: visible; }
  .start .bottom { padding-bottom: 0; }
  .ask { user-select: none; padding: 0 24px 24px; text-align: center; font-size: 28px; font-weight: 600; }
</style>
