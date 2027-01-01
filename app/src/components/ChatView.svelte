<script lang="ts">
  import { artifactsOf } from '../lib/artifacts.ts';
  import ArtifactPanel from './ArtifactPanel.svelte';
  import Composer from './Composer.svelte';
  import MessageView from './MessageView.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import { size } from '../lib/format.ts';
  import Greeting from './Greeting.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';
  import Progress from './Progress.svelte';
  import Face from './Face.svelte';
  import Formatted from './Formatted.svelte';

  let { app }: { app: App } = $props();
  const text = strings.chat;
  let view = $state<HTMLElement>();
  let follow = true;
  const messages = $derived(app.chat?.messages ?? []);
  /** The first model may be on its way already, from the welcome or another page. */
  const coming = $derived(app.models.some((m) => m.chats) ? undefined : app.downloads.find((d) => d.state === 'downloading' || d.state === 'checking'));
  /** Another one for each new chat. */
  const greeting = $derived.by(() => { void app.chat?.id; const all = strings.greetings(new Date().getHours(), app.settings?.userName); return all[Math.floor(Math.random() * all.length)]; });

  /** Pictures and long answers change the height later than the text. */
  function watchHeight(column: HTMLElement) {
    const observer = new ResizeObserver(() => { if (follow && view) view.scrollTop = view.scrollHeight; });
    observer.observe(column);
    return () => observer.disconnect();
  }

  /** Its size at the last look. When that changed, the browser moved the page, and not the reader. */
  let extent = '';
  function scrolled() {
    if (!view) return;
    const now = `${view.scrollHeight} ${view.clientHeight} ${view.clientWidth}`;
    if (now === extent || !follow) follow = view.scrollHeight - view.scrollTop - view.clientHeight < 40;
    else view.scrollTop = view.scrollHeight;
    extent = now;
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
    void last?.steps?.at(-1)?.state;
    if (follow && view) view.scrollTop = view.scrollHeight;
  });
</script>

<section>
  <div class="view scroll" bind:this={view} onscroll={scrolled}>
    {#if messages.length}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (Enter on a summary is a click too) -->
      <div class="column" role="log" aria-label={text.transcript} {@attach watchHeight} onclick={reading}>
        {#each messages as message, i (message.id)}
          <!-- The welcome of a character was read before the first question. The model still knows it. -->
          {#if i || message.role === 'user' || !app.character}<MessageView {message} onrun={({ id, run }) => { if (app.planner.runs.some((r) => r.id === run)) { app.planner.opened = { task: id, run }; app.visit('tasks'); } }} times={app.settings?.times} character={app.character} waiting={!app.ready && app.model ? strings.memory.loading(app.model.name) : undefined} last={message === messages.at(-1)} live={app.replying && message === messages.at(-1)} onretry={() => app.retry()}
            later={i < messages.length - 2} canAsk={app.canChat && !app.answering} onask={(words, apart) => app.ask(message.id, words, apart)} onbranch={() => app.branch(message.id)}
            canSpeak speaking={app.speaking === message.id} onspeak={() => (app.speaking === message.id ? app.silence() : app.speak(message))}
            writing={app.replying && message === messages.at(-1) ? app.writing : 0} onrate={i ? (good, why) => app.rate(message, good, why) : undefined} onsave={(file) => app.saveFile(file)} shown={app.artifact ? { name: app.artifact.name, text: app.artifact.versions[app.artifact.at]?.text ?? '' } : null} onopen={({ name }) => { const all = artifactsOf(messages).find((a) => a.name.toLowerCase() === name.toLowerCase())!.versions; const at = all.findLastIndex((v) => v.message === message.id); app.openArtifact(name, at === all.length - 1 ? null : at); }} onview={(text, ending) => app.openCode(message, text, ending)} partly={app.replying && message === messages.at(-1) ? app.partly : null} onallow={(yes, key) => app.allow(yes, key)} />{/if}
          {#if app.chat?.branch?.at === message.id}{const from = $derived(app.chat.branch)}<p class="branched"><Icon name="branch" /><span>{text.branched}</span>{#if app.chats.some((c) => c.id === from.chat)}<button class="plain" data-content onclick={() => app.openChat(from.chat)}>{from.title || strings.chats.untitled}</button>{:else}<span data-content>{from.title || strings.chats.untitled}</span>{/if}</p>{/if}
        {/each}
      </div>
    {:else if app.character}
      <div class="meet"><Face character={app.character} size={72} /><h1 data-content>{app.character.name}</h1>{#if app.character.about}<p class="muted" data-content>{app.character.about}</p>{/if}
        {#if app.opening}<div class="opening" data-content><Formatted source={app.opening} /></div>{/if}
        <div class="starters">{#each app.character.starters as one}<button data-content disabled={!app.canChat} onclick={() => app.send(one)}>{one}</button>{/each}{#if app.character.firsts.length}<button class="plain opener" onclick={() => app.beginning++}><Icon name="retry" />{strings.characters.other}</button>{/if}</div>
      </div>
    {:else if app.status}<div class="ask"><Mark size={52} does="greets" /><Greeting words={greeting!} name={app.settings?.userName ?? ''} />
        {#if coming}<div class="load"><p class="muted">{text.coming(coming.name)}, {strings.speech.getting(size(coming.done), size(coming.total))}</p><Progress value={coming.done} max={coming.total} label={coming.name} moves={coming.speed > 0} high={4} /></div>{/if}</div>
    {/if}
  </div>
  <div class="bottom">{#key app.chat?.id}<Composer {app} hint={app.character ? strings.characters.write(app.character.name) : undefined} />{/key}</div>
</section>
{#if app.artifact}<ArtifactPanel {app} name={app.artifact?.name ?? ''} versions={app.artifact?.versions ?? []} at={app.artifact?.at ?? 0} chat={app.chat?.id ?? ''} onat={(at) => app.showVersion(at)} onchange={(text, where) => app.saveVersion({ ...where, text, mine: true })} onpart={(part, wish) => app.changePart(part, wish)} onclose={() => app.closeArtifact()} />{/if}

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
  .meet, .ask { margin-block: auto; }
  .load { display: grid; gap: 8px; width: min(420px, 100%); font-size: 14px; font-variant-numeric: tabular-nums; }
  .meet { display: grid; justify-items: center; gap: 8px; width: 100%; max-width: 768px; margin-inline: auto; padding: 24px 24px 56px; text-align: center; }
  .meet h1 { font-size: 26px; font-weight: 600; }
  .opening { max-width: 620px; margin-top: 8px; }
  .starters { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 6px; }
  .starters button { white-space: normal; min-height: 38px; }
  .ask { user-select: none; display: grid; justify-items: center; gap: 18px; padding: 24px 24px 56px; text-align: center; }
  .ask :global(h1) { font-size: clamp(26px, 3.2vw, 38px); font-weight: 500; line-height: 1.25; letter-spacing: -0.01em; }
</style>
