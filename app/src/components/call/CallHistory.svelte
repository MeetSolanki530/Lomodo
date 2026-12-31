<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { App } from '../../lib/app.svelte.ts';
  import type { Chat } from '../../lib/backend/types.ts';
  import { writesSpeech } from '../../lib/endpoints.ts';
  import { clock, date } from '../../lib/format.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';
  import SoundPlayer from '../SoundPlayer.svelte';
  import Waves from './Waves.svelte';

  /** One call that is kept: what was said and when, with the sound of the person. */
  let { app, id, again }: { app: App; id: string; /** The button for the next call. */ again: Snippet } = $props();
  const text = strings.talk;
  let chat = $state<Chat | null>(null);
  let writing = $state<AbortController | null>(null);
  let asking = $state(false);
  $effect(() => {
    const wanted = id;
    chat = null;
    asking = false;
    void app.attempt(async () => { const found = await app.backend.chat(wanted); if (wanted === id) chat = found; });
    return () => writing?.abort();
  });
  const canWrite = $derived(app.usable && writesSpeech(app.model!));
  const unwritten = $derived(chat?.messages.some((m) => m.role === 'user' && !m.text && m.audio?.length) ?? false);
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  async function write() {
    writing = new AbortController();
    await app.writeCallDown(chat!, writing.signal);
    writing = null;
  }
</script>

{#if chat?.call}
  {const facts = $derived(chat.call)}
  <section>
    <header>
      <div class="what"><h1 data-content>{chat.title}</h1><p class="muted" data-content>{facts.model}, {date(facts.began)}, {time.format(facts.began)}, {clock(facts.seconds)}, {text.answerCount(facts.answers)}{facts.usual ? `, ${text.usuallyAfter(facts.usual)}` : ''}</p></div>
      {#if writing}<button onclick={() => writing?.abort()}>{strings.transcribe.stop}</button>
      {:else if unwritten}<button class="opener" disabled={!canWrite} title={canWrite ? text.writeHelp : text.writeNeeds} onclick={write}><Icon name="transcribe" />{text.write}</button>{/if}
      <button class="opener" title={text.goOnHelp} onclick={() => app.goOnAsChat(id)}><Icon name="chat" />{text.goOn}</button>
      {@render again()}
      <button class="plain icon" aria-label={text.remove} title={text.remove} onclick={() => (asking = true)}><Icon name="remove" /></button>
    </header>
    {#if asking}<div class="ask" role="alertdialog" aria-label={text.sure}><span>{text.sure}</span><button class="danger" onclick={() => app.removeChat(id)}>{strings.chats.remove}</button><button onclick={() => (asking = false)}>{strings.chats.keep}</button></div>{/if}
    <ol class="scroll" aria-label={text.transcript} data-content>
      {#each chat.messages as message (message.id)}
        <li>
          <time>{clock(message.spoken?.at ?? 0)}</time>
          <div>
            <h2>{message.role === 'user' ? text.youName : facts.model}</h2>
            {#if message.role === 'user'}
              {#each message.audio ?? [] as sound, i}<div class="sound">{#if !i && message.spoken?.loud}<Waves loud={message.spoken.loud} />{/if}<SoundPlayer src={sound} /></div>{/each}
              {#if message.text}<p>{message.text}</p>{/if}
            {:else}
              {#if message.thinking}<details><summary>{strings.agents.thought}</summary><div class="muted"><Formatted source={message.thinking} /></div></details>{/if}
              <Formatted source={message.text} />
              {#if message.spoken?.wait || message.end}<p class="muted fact">{[message.spoken?.wait ? text.wait(message.spoken.wait) : '', message.end === 'stopped' ? text.end.interrupted : ''].filter(Boolean).join(', ')}</p>{/if}
            {/if}
          </div>
        </li>
      {/each}
    </ol>
  </section>
{/if}

<style>
  section { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 10px; min-height: 60px; padding: 8px 14px 8px 24px; border-bottom: 1px solid var(--line); }
  .what { flex: 1; min-width: 0; }
  h1 { font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .what p { font-size: 13px; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ask { flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
  ol { flex: 1; margin: 0; padding: 28px max(24px, calc(50% - 380px)); list-style: none; display: flex; flex-direction: column; gap: 22px; }
  li { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 14px; }
  time { padding-top: 1px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  h2 { margin-bottom: 4px; font-size: 13px; }
  li > div { --size: 15px; overflow-wrap: anywhere; }
  .sound { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .sound + p { margin-top: 6px; }
  .fact { margin-top: 4px; font-size: 13px; }
  summary { width: fit-content; font-size: 13px; color: var(--muted); cursor: pointer; }
  @media (max-width: 860px) { header { flex-wrap: wrap; } .what { flex-basis: 100%; } }
</style>
