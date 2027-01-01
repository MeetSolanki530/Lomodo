<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** One line that says what the model should change. */
  let { app, hint, onask, onclose }: { app: App; hint: string; onask: (wish: string) => void; onclose: () => void } = $props();
  const text = strings.artifacts;
  let wish = $state('');
  const busy = $derived(app.rewriting !== null);
  const can = $derived(app.canChat && !app.answering);
</script>

<form onsubmit={(e) => { e.preventDefault(); if (wish.trim() && can && !busy) onask(wish); }}>
  <Icon name="edit" />
  {#if busy}<span class="muted said" role="status">{text.changing(app.rewriting!)}</span><button type="button" class="icon" aria-label={strings.chat.stop} title={strings.chat.stop} onclick={() => app.stopRewriting()}><Icon name="square" solid /></button>
  {:else}
    <!-- svelte-ignore a11y_autofocus (it opens because somebody wants to write in it) -->
    <input autofocus aria-label={hint} placeholder={can ? hint : app.answering ? text.waits : strings.chat.needsChat} disabled={!can} bind:value={wish} onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onclose(); } }} />
    <button type="button" class="plain icon" aria-label={strings.chat.leave} title={`${strings.chat.leave} (Esc)`} onclick={onclose}><Icon name="close" /></button>
    <button class="primary icon" aria-label={text.ask} title={text.ask} disabled={!wish.trim() || !can}><Icon name="up" /></button>
  {/if}
</form>

<style>
  form { flex: none; display: flex; align-items: center; gap: 8px; min-height: 46px; margin: 12px 0; padding: 5px 6px 5px 12px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: var(--shadow); }
  form:focus-within { border-color: var(--action); }
  form > :global(svg) { flex: none; color: var(--muted); }
  input, .said { flex: 1; min-width: 0; }
  /* The bar around it is the field. The rule for all fields is stronger than one class. */
  form > input[aria-label]:not([type='checkbox']):not([type='radio']):not([type='range']) { min-height: 32px; padding: 0; border: 0; border-radius: 0; background: none; outline: none; font-size: 15px; }
  button { flex: none; }
  .primary { border-radius: 8px; }
</style>
