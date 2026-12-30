<script lang="ts">
  import { type Complaint, type Message, complaints } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** A thumb up or down for an answer. Down asks what was not good. */
  let { message, onrate }: { message: Message; onrate: (good: boolean | null, why?: { reasons: Complaint[]; note: string; all: boolean }) => void } = $props();
  const text = strings.ratings;
  const id = $props.id();
  let box: HTMLElement;
  let reasons = $state<Complaint[]>([]);
  let note = $state('');
  /** Until a person says so: the way of writing counts everywhere, a wrong fact only for questions like this. */
  let said = $state<boolean | null>(null);
  const all = $derived(said ?? reasons.some((r) => ['long', 'short', 'hard'].includes(r)));
  function save(event: SubmitEvent) { event.preventDefault(); box.hidePopover(); onrate(false, { reasons: [...reasons], note, all }); }
</script>

<button class="plain icon" aria-label={message.rated === 'good' ? text.undo : text.good} title={message.rated === 'good' ? text.undo : text.good} aria-pressed={message.rated === 'good'} onclick={() => onrate(message.rated === 'good' ? null : true)}><Icon name="good" solid={message.rated === 'good'} /></button>
{#if message.rated === 'bad'}<button class="plain icon" aria-label={text.undo} title={text.undo} aria-pressed="true" onclick={() => onrate(null)}><Icon name="bad" solid /></button>
{:else}<button class="plain icon opener" aria-label={text.bad} title={text.bad} aria-pressed="false" popovertarget={id}><Icon name="bad" /></button>{/if}
<div {id} class="menu" popover bind:this={box} onbeforetoggle={(e) => { if (e.newState === 'open') [reasons, note, said] = [[], '', null]; }}>
  <form onsubmit={save}>
    <h2>{text.title}</h2>
    <div class="reasons">{#each complaints as one (one)}<label class={{ on: reasons.includes(one) }}><input type="checkbox" value={one} bind:group={reasons} />{text.reasons[one]}</label>{/each}</div>
    <label class="field">{text.note}<textarea rows="2" maxlength="500" placeholder={text.noteHint} bind:value={note}></textarea></label>
    <div><label><input type="checkbox" checked={all} onchange={(e) => (said = e.currentTarget.checked)} />{text.all}</label><p class="muted">{text.allHelp}</p></div>
    <div class="buttons"><button type="button" onclick={() => box.hidePopover()}>{text.cancel}</button><button class="primary">{text.save}</button></div>
  </form>
</div>

<style>
  .menu[popover] { width: min(400px, calc(100vw - 24px)); position-area: top span-right; position-try-fallbacks: bottom span-right, top span-left; padding: 16px; color: var(--text); }
  .opener { justify-content: center; padding: 0; }
  form { display: grid; gap: 14px; }
  .reasons { display: flex; flex-wrap: wrap; gap: 8px; }
  .reasons label { height: 30px; padding: 0 12px; border: 1px solid var(--line-strong); border-radius: 4px; font-size: 14px; }
  .reasons label.on { background: var(--selected); border-color: var(--action); }
  .reasons label:has(:focus-visible) { outline: 2px solid var(--action); outline-offset: 2px; }
  .reasons input { position: absolute; opacity: 0; width: 1px; height: 1px; }
  .field { display: grid; gap: 5px; font-size: 13px; color: var(--muted); }
  textarea { width: 100%; padding: 8px 10px; resize: none; field-sizing: content; max-height: 160px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; font-size: 15px; color: var(--text); }
  p { margin-left: 25px; font-size: 13px; }
  .buttons { display: flex; justify-content: flex-end; gap: 8px; }
</style>
