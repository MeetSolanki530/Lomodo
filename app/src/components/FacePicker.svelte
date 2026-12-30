<script lang="ts">
  import { findFaces, isFace } from '../lib/faces.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** Chooses the face: an emoji from the list, any other that is typed, a picture, or letters. */
  let { face = $bindable(), picture = $bindable() }: { face: string; picture: string } = $props();
  const text = strings.characters;
  let wanted = $state('');
  let note = $state('');
  let picker = $state<HTMLInputElement>();
  let menu = $state<HTMLElement>();
  const found = $derived(isFace(wanted) ? [{ face: wanted.trim(), words: '' }] : findFaces(wanted));
  function take(one: string) { [face, picture] = [one, '']; menu?.hidePopover(); }
  /** Made small and square, because it is only shown small. */
  async function draw(file: File | undefined) {
    note = '';
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      const side = Math.min(image.width, image.height);
      const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, Math.max(0, (image.height - side) / 4), side, side, 0, 0, 256, 256);
      picture = canvas.toDataURL('image/webp', 0.88);
      menu?.hidePopover();
    } catch { note = strings.chat.badImage; }
  }
</script>

<button type="button" class="icon opener" aria-label={text.face} title={text.face} popovertarget="face-menu"><Icon name="edit" /></button>
<div id="face-menu" class="menu" popover bind:this={menu} aria-label={text.face}>
  <input type="search" aria-label={text.findFace} placeholder={text.findFace} bind:value={wanted} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) take(found[0].face); } }} />
  <div class="faces scroll" data-content>{#each found as one (one.face)}<button type="button" class="plain" aria-label={one.words || one.face} title={one.words} aria-pressed={face === one.face && !picture} onclick={() => take(one.face)}>{one.face}</button>{:else}<p class="muted">{text.noFace}</p>{/each}</div>
  <div class="foot"><button type="button" class="plain opener" onclick={() => picker!.click()}><Icon name="picture" />{text.usePicture}</button><button type="button" class="plain" onclick={() => take('')}>{text.letters}</button></div>
  {#if note}<p class="error" role="alert">{note}</p>{/if}
  <input bind:this={picker} type="file" hidden accept="image/*" onchange={() => { void draw(picker!.files?.[0]); picker!.value = ''; }} />
</div>

<style>
  .menu[popover] { position-area: bottom span-right; position-try-fallbacks: top span-right; margin: 6px 0; width: 340px; padding: 10px; }
  .menu > input { width: 100%; }
  .faces { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; max-height: 236px; margin: 8px 0; }
  .faces button { height: 42px; padding: 0; font: 24px/1 'Segoe UI Emoji', sans-serif; }
  .faces button[aria-pressed='true'] { background: var(--selected); }
  .faces p { grid-column: 1 / -1; padding: 10px; }
  .foot { display: flex; gap: 4px; padding-top: 6px; border-top: 1px solid var(--line); }
  .opener.icon { justify-content: center; padding: 0; width: 28px; min-height: 28px; background: var(--panel); }
</style>
