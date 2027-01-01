<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Character, Message } from '../lib/backend/types.ts';
  import { cardOf, withCard } from '../lib/cards.ts';
  import { colours, lettersOf, spokenTo } from '../lib/faces.ts';
  import { tokensIn } from '../lib/format.ts';
  import { edge } from '../lib/edge.ts';
  import { strings } from '../lib/strings.ts';
  import Face from './Face.svelte';
  import FacePicker from './FacePicker.svelte';
  import Formatted from './Formatted.svelte';
  import Icon from './Icon.svelte';
  import Mark from './Mark.svelte';

  /** Describes a character on the left, and tries it on the right as it is written now. */
  let { app, character }: { app: App; character?: Character } = $props();
  const text = strings.characters;
  const fresh = (): Character => ({ id: crypto.randomUUID(), name: '', short: '', face: '🎭', picture: '', colour: colours[app.characters.length % colours.length]!, about: '', who: '', manner: '', rules: '', first: '', firsts: [], examples: [], starters: [], model: '', temperature: null, maker: '', updated: 0 });
  // svelte-ignore state_referenced_locally
  const key = `character ${character?.id ?? 'new'}`;
  /** Left before it was saved, by going to another page. */
  // svelte-ignore state_referenced_locally
  const left = app.forms.get(key) as Character | undefined;
  // svelte-ignore state_referenced_locally
  let c = $state<Character>(left ? structuredClone(left) : character ? structuredClone($state.snapshot(character)) as Character : fresh());
  // svelte-ignore state_referenced_locally
  let saved = $state(JSON.stringify(character ?? null));
  let asking = $state(false);
  let place = $state('');
  let talk = $state<Message[]>([]);
  let words = $state('');
  let running = $state.raw<AbortController | null>(null);
  let failure = $state('');
  let log = $state<HTMLElement>();
  const chatty = $derived(app.models.filter((m) => m.chats));
  const changed = $derived(JSON.stringify(c) !== saved);
  const ready = $derived(changed && c.name.trim() !== '' && Boolean(c.who.trim() || c.manner.trim() || c.rules.trim()));
  const tokens = $derived(tokensIn([c.who, c.manner, c.rules, c.first, ...c.examples.flatMap((e) => [e.you, e.they])].join(' ')));
  const starters = $derived(c.starters.join('\n'));
  $effect(() => { void talk.at(-1)?.text; if (log) log.scrollTop = log.scrollHeight; });
  onDestroy(() => running?.abort());
  $effect(() => { const now = $state.snapshot(c) as Character; if (changed && [now.name, now.about, now.who, now.manner, now.rules, now.first].some((t) => t.trim())) app.forms.set(key, now); else app.forms.delete(key); });
  /** Its question may open below the edge of the window. */
  const seen = (box: HTMLElement) => { void tick().then(() => box.parentElement!.scrollIntoView({ block: 'end' })); };
  const focus = (input: HTMLInputElement) => { if (!character) input.focus(); };

  async function save() {
    if (!ready) return;
    const next = { ...$state.snapshot(c) as Character, examples: c.examples.filter((e) => e.you.trim() && e.they.trim()).map((e) => ({ ...e })) };
    await app.attempt(async () => { const kept = await app.backend.saveCharacter(next); app.characters = await app.backend.characters(); saved = JSON.stringify(kept); c = kept; app.persona = kept.id; app.toasts.tell(strings.toasts.saved(kept.name)); });
  }
  async function send() {
    if (!words.trim() || running || !app.canChat) return;
    const control = new AbortController();
    running = control;
    failure = '';
    talk.push({ id: crypto.randomUUID(), role: 'user', text: words.trim() });
    words = '';
    const messages = $state.snapshot(talk) as Message[];
    talk.push({ id: crypto.randomUUID(), role: 'assistant', text: '' });
    const reply = talk.at(-1)!;
    try { for await (const d of app.backend.streamChat({ modelId: app.model!.id, messages, effort: app.effortOf(app.model!), character: $state.snapshot(c) as Character }, control.signal)) if (d.type === 'text') reply.text += d.text; } catch (error) { if (!control.signal.aborted) failure = (error as Error).message; }
    if (!reply.text) talk.pop();
    if (running === control) running = null;
  }
  /** A picture with the card inside, as other apps want it. */
  async function card() {
    await app.attempt(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
      const pen = canvas.getContext('2d')!;
      pen.fillStyle = c.colour;
      pen.fillRect(0, 0, 512, 512);
      if (c.picture) { const image = new Image(); image.src = c.picture; await image.decode(); pen.drawImage(image, 0, 0, 512, 512); }
      else { pen.fillStyle = '#fff'; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.font = c.face ? "290px 'Segoe UI Emoji'" : '700 220px "Segoe UI"'; pen.fillText(c.face || lettersOf(c.name), 256, 276); }
      const png = new Uint8Array(await (await new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error(strings.chat.badImage))), 'image/png'))).arrayBuffer());
      const all = withCard(png, cardOf($state.snapshot(c) as Character));
      place = await app.backend.saveBytes(`${c.short || 'character'}.png`, btoa(Array.from(all, (b) => String.fromCharCode(b)).join('')));
    });
  }
</script>

<svelte:window onkeydown={(e) => { if (e.ctrlKey && e.key === 's') { e.preventDefault(); void save(); } }} />
<form onsubmit={(e) => { e.preventDefault(); void save(); }}>
  <header>
    <button type="button" class="plain opener" onclick={() => (app.persona = null)}><Icon name="back" />{app.character ? text.back : text.all}</button><h1 data-content>{character?.name ?? text.create}</h1>
    <button class={{ primary: ready }} disabled={!ready}>{text.save}</button>
    {#if character}<button type="button" class={{ primary: !ready }} onclick={() => app.openCharacter(character.id)}>{text.start}</button>{/if}
  </header>
  <div class="work">
    <div class="main scroll">
      <div class="top"><span class="tile"><Face character={c} size={64} /><FacePicker bind:face={c.face} bind:picture={c.picture} /></span>
        <label class="grow">{text.name}<input bind:value={c.name} maxlength="60" placeholder={text.nameHint} {@attach focus} /></label>
        {#if !c.face && !c.picture}<fieldset><legend>{text.colour}</legend><div class="colours">{#each colours as one, i (one)}<label style:background={one} title={strings.projects.colourOf(i + 1)} class={{ chosen: one === c.colour }}><input type="radio" name="colour" value={one} bind:group={c.colour} aria-label={strings.projects.colourOf(i + 1)} /></label>{/each}</div></fieldset>{/if}</div>
      <label>{text.who}<textarea bind:value={c.who} placeholder={text.whoHint}></textarea></label>
      <label>{text.manner}<textarea class="short" bind:value={c.manner} placeholder={text.mannerHint}></textarea></label>
      <label>{text.rules}<textarea class="short" bind:value={c.rules} placeholder={text.rulesHint}></textarea></label>
      <label>{text.first}<textarea class="short" bind:value={c.first} placeholder={text.firstHint}></textarea></label>
      <fieldset><legend>{text.examples}</legend><p class="muted help">{text.examplesHelp}</p>
        {#each c.examples as example, i}<div class="example"><textarea rows="1" aria-label={text.youSay(i + 1)} placeholder={text.you} bind:value={example.you}></textarea><textarea rows="1" aria-label={text.theySay(i + 1)} placeholder={c.name || text.they} bind:value={example.they}></textarea><button type="button" class="plain icon" aria-label={text.dropExample(i + 1)} title={text.dropExample(i + 1)} onclick={() => c.examples.splice(i, 1)}><Icon name="close" /></button></div>{/each}
        <button type="button" class="plain opener add" onclick={() => c.examples.push({ you: '', they: '' })}><Icon name="plus" />{text.addExample}</button></fieldset>
      <details><summary>{text.more}</summary><div class="more">
        <label>{text.about}<input bind:value={c.about} maxlength="160" placeholder={text.aboutHint} /></label>
        <label>{text.starters}<textarea class="short" value={starters} placeholder={text.startersHint} onchange={(e) => (c.starters = e.currentTarget.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6))}></textarea></label>
        <label>{text.model}<select bind:value={c.model}><option value="">{strings.agents.loaded}</option>{#each chatty as model (model.id)}<option value={model.id}>{model.name}</option>{/each}{#if c.model && !chatty.some((m) => m.id === c.model)}<option value={c.model}>{strings.agents.gone}</option>{/if}</select></label>
        <label>{text.imagination}<select value={c.temperature ?? ''} onchange={(e) => (c.temperature = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}><option value="">{text.levels.usual}</option><option value={0.4}>{text.levels.calm}</option><option value={1}>{text.levels.free}</option><option value={1.4}>{text.levels.wild}</option>{#if c.temperature !== null && ![0.4, 1, 1.4].includes(c.temperature)}<option value={c.temperature}>{c.temperature}</option>{/if}</select></label>
        <label>{text.short}<input bind:value={c.short} maxlength="50" spellcheck="false" placeholder={text.shortHint} /></label></div></details>
      <p class={['help', tokens > app.context / 2 ? 'error' : 'muted']}>{tokens > app.context / 2 ? text.tooBig(tokens, app.context) : text.weight(tokens)}</p>
      {#if character}<div class="end">{#if asking}<p {@attach seen}>{text.sure}</p><button type="button" class="danger" onclick={async () => { if (await app.removeCharacter(character.id)) app.persona = null; }}>{text.remove}</button><button type="button" onclick={() => (asking = false)}>{text.keep}</button>
        {:else}<button type="button" onclick={card}>{text.saveCard}</button><button type="button" class="danger" onclick={() => (asking = true)}>{text.remove}</button>{/if}{#if place}<p class="muted help" role="status">{strings.chat.savedAt(place)}</p>{/if}</div>{/if}
    </div>
    <aside aria-label={text.tryIt} {@attach edge('character', { side: 'left', share: true })}>
      <div class="bar"><h2>{text.tryIt}</h2>{#if talk.length}<button type="button" class="plain opener" onclick={() => { running?.abort(); talk = []; }}><Icon name="retry" />{text.again}</button>{/if}</div>
      <div class="log scroll" bind:this={log} role="log" aria-label={strings.chat.transcript} data-content>
        {#if c.first}<div class="said"><Face character={c} size={28} /><Formatted source={spokenTo(c.first, c.name)} /></div>{/if}
        {#each talk as message (message.id)}{#if message.role === 'user'}<p class="asked">{message.text}</p>{:else}<div class="said"><Face character={c} size={28} />{#if message.text}<Formatted source={message.text} live={running !== null && message === talk.at(-1)} />{:else}<Mark size={20} does="thinks" />{/if}</div>{/if}{/each}
        {#if failure}<p class="error" role="alert">{failure}</p>{/if}
      </div>
      <div class="write"><textarea rows="1" aria-label={text.tryLabel} placeholder={app.canChat ? text.write(c.name) : strings.chat.needsChat} disabled={!app.canChat} bind:value={words} onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } }}></textarea>
        {#if running}<button type="button" class="primary icon" aria-label={strings.chat.stop} title={strings.chat.stop} onclick={() => running?.abort()}><Icon name="square" solid /></button>{:else}<button type="button" class="primary icon" aria-label={strings.chat.send} title={strings.chat.send} disabled={!words.trim() || !app.canChat} onclick={send}><Icon name="up" /></button>{/if}</div>
    </aside>
  </div>
</form>

<style>
  form { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 0 16px 0 10px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1; min-width: 0; font-size: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .work { flex: 1; min-height: 0; display: flex; }
  .main { flex: 1.15; min-width: 0; display: flex; flex-direction: column; gap: 15px; padding: 18px 24px; }
  .main > :global(*) { flex: none; }
  .top { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 16px; }
  .tile { position: relative; }
  .tile > :global(.opener) { position: absolute; right: -8px; bottom: -8px; }
  .grow { flex: 1; min-width: 160px; }
  label, legend { display: grid; gap: 5px; padding: 0; font-size: 13px; color: var(--muted); }
  :is(input:not([type='radio']), textarea, select) { width: 100%; font-size: 15px; color: var(--text); }
  textarea { min-height: 84px; max-height: 40vh; field-sizing: content; padding: 8px 11px; resize: vertical; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; line-height: 1.45; }
  .short { min-height: 56px; }
  .colours { display: flex; gap: 5px; margin-top: 5px; }
  .colours label { width: 32px; height: 32px; border-radius: 4px; }
  .colours label.chosen { outline: 2px solid var(--text); outline-offset: 1px; }
  .colours label:has(:focus-visible) { outline: 2px solid var(--action); outline-offset: 3px; }
  .colours input { opacity: 0; }
  .help { font-size: 13px; }
  .example { display: flex; align-items: flex-start; gap: 6px; margin-top: 6px; }
  .example textarea { min-height: 38px; }
  .add { margin: 4px 0 0 -10px; }
  summary { width: fit-content; cursor: pointer; }
  .more { display: grid; gap: 14px; padding-top: 12px; }
  .end { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; scroll-margin-bottom: 20px; }
  .end p { width: 100%; overflow-wrap: anywhere; }
  aside { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--ground); border-left: 1px solid var(--line); }
  .bar { flex: none; display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 0 8px 0 18px; border-bottom: 1px solid var(--line); }
  .log { flex: 1; display: flex; flex-direction: column; gap: 16px; padding: 18px; --size: 15px; }
  .said { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; align-items: start; }
  .asked { align-self: flex-end; max-width: 85%; padding: 8px 13px; background: var(--hover); border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .write { flex: none; display: flex; align-items: flex-end; gap: 8px; margin: 0 14px 14px; padding: 6px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 8px; }
  .write:focus-within { border-color: var(--action); }
  .write textarea { min-height: 32px; max-height: 140px; padding: 4px 8px; border: 0; background: none; outline: none; resize: none; }
  @media (max-width: 1000px) { .work { flex-direction: column; overflow-y: auto; } .main { flex: none; overflow: visible; } aside { flex: none; min-height: 420px; border-left: 0; border-top: 1px solid var(--line); } }
</style>
