<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Character } from '../lib/backend/types.ts';
  import type { Draft } from '../lib/cards.ts';
  import { tokensIn } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Face from './Face.svelte';
  import Sheet from './Sheet.svelte';

  /** What is in a card that somebody else made, before it is kept. */
  let { app, draft, picture, onclose, onadd }: { app: App; draft: Draft; picture: string; onclose: () => void; onadd: (id: string) => void } = $props();
  const text = strings.characters;
  const tokens = $derived(tokensIn([draft.who, draft.manner, draft.rules, draft.first, ...draft.examples.flatMap((e) => [e.you, e.they])].join(' ')));
  let busy = $state(false);
  async function add() {
    busy = true;
    const { left: _, version: __, ...rest } = $state.snapshot(draft) as Draft;
    const character: Character = { id: crypto.randomUUID(), short: '', face: '', picture, colour: '#454b47', starters: [], model: '', temperature: null, updated: 0, ...rest };
    if (await app.attempt(() => app.backend.saveCharacter(character))) { app.toasts.tell(strings.toasts.added(character.name)); onadd(character.id); onclose(); }
    busy = false;
  }
</script>

<Sheet title={text.look} close={text.close} width={620} {onclose}>
  <div class="who"><Face character={{ name: draft.name, face: '', picture, colour: '#454b47' }} size={72} /><div data-content><h3>{draft.name}</h3>{#if draft.about}<p>{draft.about}</p>{/if}<p class="muted">{text.madeBy(draft.maker, draft.version)}</p></div></div>
  <p class={tokens > app.context / 2 ? 'error' : 'muted'}>{tokens > app.context / 2 ? text.tooBig(tokens, app.context) : text.weight(tokens)}</p>
  {#each [[text.first, draft.first], [text.who, draft.who], [text.manner, draft.manner], [text.rules, draft.rules]] as [name, said]}{#if said}<div class="part"><h3>{name}</h3><pre class="scroll">{said}</pre></div>{/if}{/each}
  <p class="muted">{text.takes(draft.examples.length, draft.firsts.length)}{draft.left.book ? ` ${text.leaves(draft.left.book)}` : ''}</p>
  {#snippet foot()}<button type="button" onclick={onclose}>{text.cancel}</button><button type="button" class="primary" disabled={busy} onclick={add}>{text.add}</button>{/snippet}
</Sheet>

<style>
  .who { display: flex; gap: 16px; align-items: center; }
  .who > div { min-width: 0; overflow-wrap: anywhere; }
  h3 { margin: 0; font-size: 15px; font-weight: 650; }
  p { font-size: 13px; }
  .part { display: grid; gap: 5px; }
  .part h3 { font-size: 13px; font-weight: 400; color: var(--muted); }
  pre { max-height: 150px; margin: 0; padding: 10px 12px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; font: 14px/1.5 var(--font); white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
