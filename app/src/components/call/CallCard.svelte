<script lang="ts">
  import type { VoiceView } from '../../lib/call/view.ts';
  import { clock } from '../../lib/format.ts';
  import { strings } from '../../lib/strings.ts';
  import Icon from '../Icon.svelte';
  import Tile from './Tile.svelte';

  /** The call in small, over another page or over other programs. */
  interface Props { call: VoiceView; name: string; seconds: number; said: string; coming: string; onmute: () => void; oninterrupt: () => void; onhangup: () => void; onback: () => void }
  let { call, name, seconds, said, coming, onmute, oninterrupt, onhangup, onback }: Props = $props();
  const text = strings.talk;
  const answering = $derived(call.state === 'thinking' || call.state === 'speaking');
</script>

<div class="top"><strong data-content>{name}</strong><span class="muted">{clock(seconds)}</span><button class="plain icon" aria-label={text.back} title={text.back} onclick={onback}><Icon name="maximize" /></button></div>
<div class="tiles"><Tile {call} who="you" name={text.youName} small /><Tile {call} who="model" {name} small /></div>
<p class="line" data-content>{#if said || coming}{said}<span class="muted">{coming}</span>{:else}<span class="muted">{call.muted && !answering ? text.mutedState : text.states[call.state]}</span>{/if}</p>
<div class="buttons">
  <button class={['circle', { on: call.muted }]} aria-label={call.muted ? text.unmute : text.mute} title={call.muted ? text.unmute : text.mute} aria-pressed={call.muted} onclick={onmute}><Icon name={call.muted ? 'muted' : 'microphone'} /></button>
  <button class="circle" aria-label={text.interrupt} title={text.interrupt} disabled={!answering} onclick={oninterrupt}><Icon name="square" /></button>
  <button class="circle end" aria-label={text.hangUp} title={text.hangUp} onclick={onhangup}><Icon name="hangup" /></button>
</div>

<style>
  .top { display: flex; align-items: center; gap: 8px; padding-left: 4px; }
  .top strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .top span { font-variant-numeric: tabular-nums; font-size: 14px; }
  .top button { width: 28px; min-height: 28px; margin-left: auto; }
  .tiles { display: flex; gap: 8px; height: 112px; }
  .line { height: 38px; padding: 0 4px; overflow: hidden; font-size: 13px; line-height: 19px; }
  .buttons { display: flex; justify-content: center; gap: 10px; }
  .circle { width: 38px; min-height: 38px; height: 38px; font-size: 0; }
  .circle.end { width: 54px; }
</style>
