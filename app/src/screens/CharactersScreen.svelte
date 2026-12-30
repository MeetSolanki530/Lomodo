<script lang="ts">
  import CharacterChat from '../components/CharacterChat.svelte';
  import AddCard from '../components/AddCard.svelte';
  import CharacterPage from '../components/CharacterPage.svelte';
  import Face from '../components/Face.svelte';
  import Icon from '../components/Icon.svelte';
  import type { App } from '../lib/app.svelte.ts';
  import { type Draft, isPng, readCard } from '../lib/cards.ts';
  import { sentAt } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';

  /** All characters, and the one that is open. */
  let { app }: { app: App } = $props();
  const text = strings.characters;
  let picker = $state<HTMLInputElement>();
  let draft = $state.raw<{ card: Draft; picture: string } | null>(null);
  const open = $derived(app.persona === null ? undefined : app.characters.find((c) => c.id === app.persona));
  /** When somebody last chatted with it. */
  const last = (id: string) => { const time = Math.max(0, ...app.chats.filter((c) => c.character === id && !c.call).map((c) => c.updated)); return time ? sentAt(time) : ''; };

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
{:else if app.character}{#key app.character.id}<CharacterChat {app} character={app.character} />{/key}
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions (the button does the same) -->
  <section ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); void look(e.dataTransfer?.files[0]); }}>
    <header><span></span><button class="opener" onclick={() => picker!.click()}><Icon name="folder" />{text.openCard}</button>{#if app.characters.length}<button class="primary opener" onclick={() => (app.persona = '')}><Icon name="plus" />{text.create}</button>{/if}</header>
    <input bind:this={picker} type="file" hidden accept=".png,.json" onchange={() => { void look(picker!.files?.[0]); picker!.value = ''; }} />
    {#if app.characters.length}
      <ul class="scroll" data-content>
        {#each app.characters as one (one.id)}
          <li><button class="plain who" aria-label={text.chatWith(one.name)} onclick={() => app.openCharacter(one.id)}><Face character={one} size={42} /><span class="name"><b>{one.name}</b><span class="muted">{one.about || one.who}</span></span><span class="muted when">{last(one.id)}</span></button>
            <button class="plain icon" aria-label={text.editOne(one.name)} title={text.edit} onclick={() => (app.persona = one.id)}><Icon name="edit" /></button></li>
        {/each}
      </ul>
    {:else}
      <div class="centre"><Icon name="characters" /><h1>{text.firstOne}</h1><p class="muted">{text.what}</p><button class="primary opener" onclick={() => (app.persona = '')}><Icon name="plus" />{text.create}</button></div>
    {/if}
  </section>
{/if}
{#if draft}<AddCard {app} draft={draft.card} picture={draft.picture} onclose={() => (draft = null)} onadd={(id) => (app.persona = id)} />{/if}

<style>
  section { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 8px 16px; }
  header span { flex: 1; }
  ul { flex: 1; list-style: none; margin: 0; padding: 0 16px 16px 12px; }
  li { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--line); }
  .who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; min-height: 70px; padding: 0 8px; border: 0; border-radius: 0; text-align: left; }
  .name { flex: 1; min-width: 0; display: grid; }
  .name > * { overflow: hidden; text-overflow: ellipsis; }
  .name .muted, .when { font-size: 13px; }
  .when { font-variant-numeric: tabular-nums; }
  .centre > :global(svg) { width: 32px; height: 32px; color: var(--muted); }
</style>
