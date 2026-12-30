<script lang="ts">
  import type { Character } from '../lib/backend/types.ts';
  import { lettersOf } from '../lib/faces.ts';

  /** The face of a character: a picture, an emoji, or the letters of the name. */
  let { character, size = 32 }: { character: Pick<Character, 'name' | 'face' | 'picture' | 'colour'>; size?: number } = $props();
</script>

<span class={['face', { letters: !character.picture && !character.face, picture: character.picture }]} style:--size="{size}px" style:--of={character.colour} aria-hidden="true">{#if character.picture}<img src={character.picture} alt="" />{:else}{character.face || lettersOf(character.name)}{/if}</span>

<style>
  .face { flex: none; display: grid; place-items: center; width: var(--size); height: var(--size); font: calc(var(--size) * 0.82) / 1 'Segoe UI Emoji', sans-serif; user-select: none; }
  .letters, .picture { overflow: hidden; border-radius: 6px; }
  .letters { background: var(--of); color: #fff; font: 700 calc(var(--size) * 0.4) / 1 var(--font); }
  img { width: 100%; height: 100%; object-fit: cover; }
</style>
