<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import Choice from '../Choice.svelte';

  /** Which microphone, and how easily it hears somebody. Opened by a button with popovertarget="microphone-menu". */
  let { app }: { app: App } = $props();
  const text = strings.talk;
  const hearing = $derived(app.settings?.hearing ?? 'normal');
  let all = $state<MediaDeviceInfo[]>([]);
  const find = () => void navigator.mediaDevices.enumerateDevices().then((found) => (all = found.filter((d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId))), () => {});
</script>

<div id="microphone-menu" class="menu" popover aria-label={text.microphone} ontoggle={(e) => { if (e.newState === 'open') find(); }}>
  <label class="field">{text.microphone}<select value={all.some((m) => m.deviceId === app.settings?.microphone) ? app.settings!.microphone : ''} onchange={(e) => app.setMicrophone(e.currentTarget.value)}><option value="">{text.usualMicrophone}</option>{#each all as one (one.deviceId)}<option value={one.deviceId}>{one.label}</option>{/each}</select></label>
  <div class="field"><span>{text.hearing}</span><Choice label={text.hearing} options={['low', 'normal', 'high']} names={text.hearings} value={hearing} onpick={(level) => app.setHearing(level)} /><p>{text.hearingHelp[hearing]}</p></div>
</div>

<style>
  .menu[popover] { position-area: top; position-try-fallbacks: top span-right, top span-left; width: 380px; max-width: calc(100vw - 16px); padding: 18px 20px; font-size: 14px; text-align: left; }
  .menu:popover-open { display: grid; gap: 16px; }
  .field { display: grid; gap: 6px; }
  .field :global(.segments) { justify-self: start; }
  p { max-width: none !important; margin: 0 !important; font-size: 13px; color: var(--muted); }
</style>
