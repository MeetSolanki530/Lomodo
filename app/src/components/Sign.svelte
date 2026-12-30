<script module lang="ts">
  // Icons and their movement: AnimateIcons 0.2.1, Copyright (c) 2025 Avijit Dey, MIT License. Shapes from Lucide, ISC License.
  import { Bot, Boxes, CodeXml, FlaskConical, Globe, GraduationCap, MessageCircleMore, Mic, PhoneCall, Settings, Tags, TextSearch, UsersRound } from '@animateicons/vanilla/lucide';
  import type { IconData } from '@animateicons/vanilla';
  import type { Screen } from '../lib/app.svelte.ts';

  /** One for each page, with its colour on light and on dark. */
  const SIGNS: Partial<Record<Screen | 'play', [IconData, string, string]>> = {
    chat: [MessageCircleMore, '#1d63d1', '#74aeff'],
    talk: [PhoneCall, '#0b7a55', '#4fd6a0'],
    downloads: [Boxes, '#7a3fc4', '#c39bff'],
    models: [Globe, '#04738c', '#4fcbe6'],
    play: [FlaskConical, '#b3360f', '#ff9b70'],
    characters: [UsersRound, '#b8257a', '#ff8cc6'],
    agents: [Bot, '#6246d6', '#ada0ff'],
    skills: [GraduationCap, '#8a5a00', '#f2c14e'],
    transcribe: [Mic, '#c02a48', '#ff8c9f'],
    embeddings: [TextSearch, '#04738c', '#4fcbe6'],
    decisions: [Tags, '#41720f', '#a5d65c'],
    api: [CodeXml, '#1d63d1', '#74aeff'],
    settings: [Settings, '#4d5b6b', '#b4c2d2'],
  };
</script>

<script lang="ts">
  import { mountIcon } from '@animateicons/vanilla';

  /** The sign of a page. It moves once when it appears, when its page opens and when the mouse comes to its button. */
  let { of, on = false, wait = 0 }: { of: Screen | 'play'; on?: boolean; wait?: number } = $props();
  const [icon, light, dark] = $derived(SIGNS[of]!);
  let place: HTMLElement;
  let sign: ReturnType<typeof mountIcon> | undefined;

  $effect(() => {
    const made = (sign = mountIcon(place, icon, { size: 20, color: `light-dark(${light}, ${dark})`, isAnimated: false }));
    const button = place.closest('button');
    const move = () => made.startAnimation();
    const rest = () => made.stopAnimation();
    const first = setTimeout(move, wait);
    button?.addEventListener('pointerenter', move);
    button?.addEventListener('pointerleave', rest);
    return () => {
      clearTimeout(first);
      button?.removeEventListener('pointerenter', move);
      button?.removeEventListener('pointerleave', rest);
      made.destroy();
    };
  });
  $effect(() => { if (on) sign?.startAnimation(); });
</script>

<span bind:this={place} aria-hidden="true"></span>

<style>
  span { flex: none; width: 20px; height: 20px; }
</style>
