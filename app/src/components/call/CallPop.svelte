<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import { captionOf } from '../../lib/call/view.ts';
  import { strings } from '../../lib/strings.ts';
  import CallCard from './CallCard.svelte';

  /** Over any other page while a call goes on. It can be moved out of the way. */
  let { app }: { app: App } = $props();
  const call = $derived(app.call!);
  const caption = $derived(captionOf(call, 90));
  let place = $state({ right: 20, bottom: 52 });
  function drag(event: PointerEvent) {
    if ((event.target as Element).closest('button')) return;
    const box = event.currentTarget as HTMLElement;
    const { width, height } = box.getBoundingClientRect();
    const from = { x: event.clientX + place.right, y: event.clientY + place.bottom };
    box.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => (place = { right: Math.max(8, Math.min(innerWidth - width - 8, from.x - e.clientX)), bottom: Math.max(8, Math.min(innerHeight - height - 8, from.y - e.clientY)) });
    box.addEventListener('pointermove', move);
    box.addEventListener('lostpointercapture', () => box.removeEventListener('pointermove', move), { once: true });
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (moving it is only a comfort) -->
<section data-call-pop aria-label={strings.talk.pop} style:right="{place.right}px" style:bottom="{place.bottom}px" onpointerdown={drag}>
  <CallCard {call} name={call.model.name} seconds={call.seconds} said={caption.thought ? '' : caption.said} coming={caption.thought ? '' : caption.coming} onmute={() => call.mute()} oninterrupt={() => call.interrupt()} onhangup={() => call.hangUp()} onback={() => (app.screen = 'talk')} />
</section>

<style>
  section { position: fixed; z-index: 5; width: 372px; max-width: calc(100vw - 16px); display: grid; gap: 10px; padding: 10px; background: var(--ground); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: var(--shadow); cursor: move; touch-action: none; user-select: none; animation: arrive 180ms ease-out; }
  @keyframes arrive { from { opacity: 0; transform: translateY(12px); } }
</style>
