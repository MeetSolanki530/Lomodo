<script lang="ts">
  import CharacterChat from '../components/CharacterChat.svelte';
  import AddCard from '../components/AddCard.svelte';
  import CharacterPage from '../components/CharacterPage.svelte';
  import Face from '../components/Face.svelte';
  import Icon from '../components/Icon.svelte';
  import Samples from '../components/Samples.svelte';
  import Sign from '../components/Sign.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { type Draft, isPng, readCard } from '../lib/cards.ts';
  import { edge } from '../lib/edge.ts';
  import { CHARACTERS } from '../lib/samples.ts';
  import { strings } from '../lib/strings.ts';

  /** All characters, and the one that is open. */
  let { app }: { app: App } = $props();
  const text = strings.characters;
  let picker = $state<HTMLInputElement>();
  let draft = $state.raw<{ card: Draft; picture: string } | null>(null);
  /** Examples stay in sight until there are a few characters. */
  const more = $derived(app.characters.length < 4 ? CHARACTERS.filter((one) => !app.characters.some((c) => c.name === one.name)) : []);
  const open = $derived(app.persona === null ? undefined : app.characters.find((c) => c.id === app.persona));
  /** Chosen on this PC, and it stays so. */
  let hidden = $state(localStorage.getItem('characters-list') === 'hidden');
  function hide(now: boolean) { hidden = now; localStorage.setItem('characters-list', now ? 'hidden' : 'shown'); }

  async function look(file: File | undefined) {
    if (!file) return;
    app.problem = '';
    if (file.size > 20_000_000) { app.problem = strings.files.large(file.name, '20 MB'); return; }
    const data = new Uint8Array(await file.arrayBuffer());
    try {
      const card = readCard(data);
      let picture = '';
      if (isPng(data)) {
        const image = await createImageBitmap(new Blob([data], { type: 'image/png' })).catch(() => null);
        if (image) {
          const side = Math.min(image.width, image.height);
          const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
          // Faces are in the upper part of such pictures.
          canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, 0, side, side, 0, 0, 256, 256);
          picture = canvas.toDataURL('image/webp', 0.88);
        }
      }
      draft = { card, picture };
    } catch { app.problem = text.noCard(file.name); }
  }
</script>

{#if app.persona === '' || open}{#key app.persona}<CharacterPage {app} character={open} />{/key}
{:else if !app.characters.length}
  <!-- svelte-ignore a11y_no_static_element_interactions (the button does the same) -->
  <section class="centre fresh" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void look(e.dataTransfer?.files[0]); }}><Sign of="characters" size={44} /><h1>{text.firstOne}</h1><p class="muted">{text.what}</p><div class="ways"><button class="primary opener" onclick={() => (app.persona = '')}><Icon name="plus" />{text.create}</button>{@render card()}</div>{@render samples()}</section>
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions (the button does the same) -->
  <section class={{ hidden, talks: app.character }} ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void look(e.dataTransfer?.files[0]); }}>
    <aside aria-label={text.list} {@attach edge('characters', { least: 170 })}>
      <header><h2>{text.list}</h2><button class="plain icon" aria-label={text.create} title={text.create} onclick={() => (app.persona = '')}><Icon name="plus" /></button><button class="plain icon hide" aria-label={text.hideList} title={text.hideList} onclick={() => hide(true)}><Icon name="side" /></button></header>
      <ul class="scroll" data-content>
        {#each app.characters as one (one.id)}
          <li><button class="plain who" aria-label={text.chatWith(one.name)} title={one.about || one.who} aria-current={app.character?.id === one.id ? 'true' : undefined} onclick={() => app.openCharacter(one.id)}><Face character={one} size={24} /><span class="name">{one.name}</span></button>
            <button class="plain icon" aria-label={text.editOne(one.name)} title={text.edit} onclick={() => (app.persona = one.id)}><Icon name="edit" /></button></li>
        {/each}
      </ul>
      {@render card()}
    </aside>
    {#if app.character}{#key app.character.id}<CharacterChat {app} character={app.character} {hidden} onlist={() => { hide(false); if (matchMedia('(max-width: 760px)').matches) app.leaveCharacter(); }} />{/key}
    {:else}<div class="centre"><p class="muted">{text.nobody}</p>{#if more.length}{@render samples()}{/if}</div>{/if}
  </section>
{/if}
<input bind:this={picker} type="file" hidden accept=".png,.json" onchange={() => { void look(picker!.files?.[0]); picker!.value = ''; }} />
{#snippet samples()}<Samples heading={strings.samples.characters} items={more} go={strings.samples.of} ontry={(i) => app.tryCharacter(more[i]!)}>{#snippet sign(i)}<Face character={more[i]!} size={40} />{/snippet}</Samples>{/snippet}
{#snippet card()}<button class="opener card" onclick={() => picker!.click()}><Icon name="folder" />{text.openCard}</button>{/snippet}
{#if draft}<AddCard {app} draft={draft.card} picture={draft.picture} onclose={() => (draft = null)} onadd={(id) => (app.persona = id)} />{/if}

<style>
  section { flex: 1; min-width: 0; min-height: 0; display: flex; }
  /* Narrow, because the chat needs the room. */
  aside { flex: none; width: 224px; min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--line); }
  header { flex: none; display: flex; align-items: center; min-height: 56px; padding: 0 6px 0 16px; }
  h2 { flex: 1; }
  ul { flex: 1; list-style: none; margin: 0; padding: 0 6px; }
  li { position: relative; }
  .who { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 40px; padding: 0 10px; border: 0; text-align: left; }
  .who[aria-current], .who[aria-current]:hover:not(:disabled) { background: var(--selected); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  li .icon { position: absolute; right: 4px; top: 4px; opacity: 0; color: var(--muted); }
  li:is(:hover, :focus-within) .icon { opacity: 1; }
  li:is(:hover, :focus-within) .who { padding-right: 40px; }
  .card { flex: none; justify-content: center; margin: 8px; }
  .ways .card { margin: 0; }
  .hidden.talks > aside { display: none; }
  .centre > :global(svg) { width: 32px; height: 32px; color: var(--muted); }
  /* Room for one of both only. */
  @media (max-width: 760px) { .talks > aside { display: none; } section:not(.talks, .centre) > aside { flex: 1; border: 0; } section:not(.talks, .centre) > .centre { display: none; } .hide { display: none; } }
</style>
