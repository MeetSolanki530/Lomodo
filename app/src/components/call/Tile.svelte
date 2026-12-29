<script lang="ts">
  import type { VoiceView } from '../../lib/call/view.ts';
  import Voice from './Voice.svelte';

  /** One side of the call. A green frame shows whose turn it is. */
  let { call, who, name, state = '', fact = '', small = false }: { call: VoiceView; who: 'you' | 'model'; name: string; /** In words, above. */ state?: string; fact?: string; small?: boolean } = $props();
  const on = $derived(who === 'you' ? call.state === 'hearing' : call.state === 'speaking' || call.state === 'thinking');
</script>

<div class={['tile', { on, small, speaks: call.state === 'speaking' || call.state === 'hearing' }]} data-side={who}>
  <span class="state">{state}</span>
  <div class="voice"><Voice {call} {who} /></div>
  <div class="foot"><span class="name" data-content>{name}</span><span class="fact">{fact}</span></div>
</div>

<style>
  .tile { position: relative; flex: 1 1 0; min-width: 0; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; background: var(--surface); border: 2px solid var(--line); border-radius: 12px; transition: border-color 200ms; }
  .on { border-color: var(--gpu); }
  /* The frame breathes with the voice. */
  .on.speaks::after { content: ''; position: absolute; inset: -6px; border: 2px solid var(--gpu); border-radius: 16px; pointer-events: none; animation: breathe 1.6s ease-in-out infinite; }
  @keyframes breathe { 0%, 100% { opacity: 0; } 50% { opacity: 0.45; } }
  .state { min-height: 24px; margin: 14px 18px 0; font-size: 15px; font-weight: 600; }
  .voice { grid-row: 2; position: relative; min-height: 0; container-type: size; }
  .foot { grid-row: 3; display: flex; align-items: center; gap: 8px; margin: 0 18px 14px; min-height: 24px; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; font-weight: 600; }
  .fact { flex: none; margin-left: auto; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .small { border-radius: 8px; }
  .small.on.speaks::after { inset: -2px; border-radius: 8px; border-color: var(--action); }
  .small .state { display: none; }
  .small .voice { margin-top: 4px; }
  .small .foot { margin: 0 10px 6px; }
  .small .name { font-size: 12px; }
</style>
