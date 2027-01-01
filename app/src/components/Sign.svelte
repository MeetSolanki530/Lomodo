<script module lang="ts">
  // Icons and their movement: AnimateIcons 0.2.1, Copyright (c) 2025 Avijit Dey, MIT License. Shapes from Lucide, ISC License.
  import { Archive, AudioLines, Bot, Boxes, CalendarDays, CodeXml, Cpu, Download, FlaskConical, Globe, GraduationCap, Image, Keyboard, MessageCircleMore, Mic, Palette, PhoneCall, PlugZap, RefreshCw, Settings, Tags, Terminal, TextSearch, ThumbsUp, UsersRound, Volume2, Wrench, Zap } from '@animateicons/vanilla/lucide';
  import type { IconData } from '@animateicons/vanilla';
  import type { Part, Screen } from '../lib/app.svelte.ts';

  type Of = Screen | 'play' | `settings/${Part}`;
  /** One for each page and each topic of Settings, with its colour on light and on dark. */
  const SIGNS: Partial<Record<Of, [IconData, string, string]>> = {
    chat: [MessageCircleMore, '#1d63d1', '#74aeff'],
    talk: [PhoneCall, '#0b7a55', '#4fd6a0'],
    downloads: [Boxes, '#7a3fc4', '#c39bff'],
    history: [Download, '#0b7a55', '#4fd6a0'],
    models: [Globe, '#04738c', '#4fcbe6'],
    play: [FlaskConical, '#b3360f', '#ff9b70'],
    characters: [UsersRound, '#b8257a', '#ff8cc6'],
    agents: [Bot, '#6246d6', '#ada0ff'],
    tools: [Wrench, '#7a3fc4', '#c39bff'],
    skills: [GraduationCap, '#8a5a00', '#f2c14e'],
    transcribe: [Mic, '#c02a48', '#ff8c9f'],
    speech: [AudioLines, '#0b7a55', '#4fd6a0'],
    images: [Image, '#b8257a', '#ff8cc6'],
    embeddings: [TextSearch, '#04738c', '#4fcbe6'],
    decisions: [Tags, '#41720f', '#a5d65c'],
    library: [Archive, '#b3360f', '#ff9b70'],
    tasks: [CalendarDays, '#6246d6', '#ada0ff'],
    api: [CodeXml, '#1d63d1', '#74aeff'],
    settings: [Settings, '#4d5b6b', '#b4c2d2'],
    'settings/models': [Cpu, '#7a3fc4', '#c39bff'],
    'settings/sound': [Volume2, '#0b7a55', '#4fd6a0'],
    'settings/dictation': [Keyboard, '#1d63d1', '#74aeff'],
    'settings/tools': [Wrench, '#6246d6', '#ada0ff'],
    'settings/ratings': [ThumbsUp, '#8a5a00', '#f2c14e'],
    'settings/apps': [PlugZap, '#b3360f', '#ff9b70'],
    'settings/look': [Palette, '#b8257a', '#ff8cc6'],
    'settings/updates': [RefreshCw, '#04738c', '#4fcbe6'],
    'settings/engine': [Zap, '#8a5a00', '#f2c14e'],
    'settings/logs': [Terminal, '#41720f', '#a5d65c'],
  };
</script>

<script lang="ts">
  import { mountIcon } from '@animateicons/vanilla';

  /** The sign of a page. Those of the menu and the tabs move once, and briefly, when the mouse comes to them. Everything else stands still. */
  let { of, size = 20 }: { of: Of; size?: number } = $props();
  const [icon, light, dark] = $derived(SIGNS[of]!);
  let place: HTMLElement;

  $effect(() => {
    // Shorter than in the library, where it takes up to a second. Why, and the sources: Icon.svelte.
    const made = mountIcon(place, icon, { size, color: `light-dark(${light}, ${dark})`, isAnimated: false, duration: 0.35 });
    const button = of === 'history' || of.startsWith('settings') ? null : place.closest('button');
    const move = () => made.startAnimation();
    const rest = () => made.stopAnimation();
    button?.addEventListener('pointerenter', move);
    button?.addEventListener('pointerleave', rest);
    return () => {
      button?.removeEventListener('pointerenter', move);
      button?.removeEventListener('pointerleave', rest);
      made.destroy();
    };
  });
</script>

<span bind:this={place} aria-hidden="true" style:width={`${size}px`} style:height={`${size}px`}></span>

<style>
  span { flex: none; }
</style>
