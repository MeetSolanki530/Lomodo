<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  /** A small window over the page, for one thing. Esc and a click beside it close it. */
  let { title, close, width = 560, high, onclose, children, foot }: { title: string; /** Name of the button that closes it. */ close: string; width?: number; /** Of the part between the title and the buttons. With slides it stays the same on each of them. */ high?: number; onclose: () => void; children: Snippet; foot: Snippet } = $props();
  let pressed: EventTarget | null = null;
  const open = (box: HTMLDialogElement) => box.showModal();
</script>

<dialog aria-label={title} style:width="{width}px" {@attach open} {onclose} onpointerdown={(e) => (pressed = e.target)} onclick={(e) => { if (e.target === e.currentTarget && pressed === e.target) e.currentTarget.close(); }}>
  <div class="inside">
    <header><h2>{title}</h2><button type="button" class="plain icon" aria-label={close} title={`${close} (Esc)`} onclick={onclose}><Icon name="close" /></button></header>
    <div class="body scroll" style:height={high ? `min(${high}px, calc(100vh - 146px))` : undefined}>{@render children()}</div>
    <footer>{@render foot()}</footer>
  </div>
</dialog>

<style>
  dialog { max-width: calc(100vw - 24px); max-height: calc(100vh - 24px); padding: 0; overflow: hidden; background: var(--surface); color: var(--text); border: 1px solid var(--line); border-radius: 8px; box-shadow: var(--shadow); }
  dialog::backdrop { background: rgb(0 0 0 / 0.5); }
  .inside { display: flex; flex-direction: column; max-height: calc(100vh - 26px); }
  header { flex: none; display: flex; align-items: center; gap: 8px; min-height: 52px; padding: 0 10px 0 20px; border-bottom: 1px solid var(--line); }
  h2 { flex: 1; min-width: 0; font-size: 16px; overflow-wrap: anywhere; }
  .body { display: flex; flex-direction: column; gap: 16px; padding: 18px 20px; }
  .body > :global(*) { flex: none; }
  footer { flex: none; display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 12px 20px; border-top: 1px solid var(--line); }
  .body :global(label:not(:has(input[type='checkbox'], input[type='radio']))) { display: grid; gap: 5px; font-size: 13px; color: var(--muted); }
  .body :global(:is(input:not([type='checkbox'], [type='radio']), textarea)) { width: 100%; font-size: 15px; color: var(--text); }
  .body :global(textarea) { min-height: 96px; max-height: 40vh; field-sizing: content; padding: 8px 10px; resize: vertical; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 4px; line-height: 1.45; }
</style>
