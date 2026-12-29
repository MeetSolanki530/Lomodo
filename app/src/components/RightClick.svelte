<script lang="ts">
  import { tick } from 'svelte';
  import { strings } from '../lib/strings.ts';

  /** The menu of the right mouse button. Without it, the window shows that of Edge, with "Refresh", "Print" and more that is not for an app. */
  const text = strings.edit;
  type Field = HTMLInputElement | HTMLTextAreaElement;
  type Action = 'cut' | 'copy' | 'paste' | 'all' | 'link';
  let box: HTMLElement;
  let actions = $state<Action[]>([]);
  let left = $state(0);
  let top = $state(0);
  let field: Field | null = null;
  let link = '';

  async function open(event: MouseEvent) {
    event.preventDefault();
    const target = event.target as Element;
    if (box.contains(target)) return;
    field = target.closest<Field>('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])');
    if (field?.disabled) field = null;
    link = field ? '' : target.closest<HTMLAnchorElement>('a[href^=http]')?.href ?? '';
    const chosen = field ? field.selectionStart !== field.selectionEnd : !!getSelection()?.toString().trim();
    const writes = field && !field.readOnly;
    actions = [...(chosen && writes ? ['cut'] as const : []), ...(chosen ? ['copy'] as const : []), ...(writes ? ['paste'] as const : []), ...(field?.value ? ['all'] as const : []), ...(link ? ['link'] as const : [])];
    if (box.matches(':popover-open')) box.hidePopover();
    if (!actions.length) return;
    // Nothing outside of an open dialog can be clicked.
    (target.closest('dialog[open]') ?? document.body).append(box);
    await tick();
    box.showPopover();
    const { width, height } = box.getBoundingClientRect();
    left = Math.max(4, Math.min(event.clientX, innerWidth - width - 4));
    top = Math.max(4, event.clientY + height + 4 > innerHeight ? event.clientY - height : event.clientY);
    // Opened with the key for it.
    if (event.button !== 2) box.querySelector('button')?.focus();
  }

  async function run(action: Action) {
    box.hidePopover();
    field?.focus();
    if (action === 'link') return void navigator.clipboard.writeText(link).catch(() => {});
    if (action === 'all') return field?.select();
    // These two also tell the field about the change, and can be undone with Ctrl+Z.
    if (action !== 'paste') return void document.execCommand(action);
    await paste().catch(() => {});
  }
  /** As with Ctrl+V: a field may take pictures and files itself, or else the text is written. */
  async function paste() {
    const data = new DataTransfer();
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        const part = await item.getType(type);
        if (type === 'text/plain') data.setData(type, await part.text());
        else if (type.startsWith('image/')) data.items.add(new File([part], `picture.${type.slice(6)}`, { type }));
      }
    }
    const words = data.getData('text/plain');
    const goes = field?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    if (goes && words) document.execCommand('insertText', false, words);
  }
</script>

<svelte:document oncontextmenu={open} onscrollcapture={() => { if (box?.matches(':popover-open')) box.hidePopover(); }} />
<div class="menu right" popover="auto" role="menu" aria-label={text.label} bind:this={box} style:left="{left}px" style:top="{top}px">
  <!-- The field keeps what is selected in it. -->
  {#each actions as action (action)}<button type="button" class="plain row" role="menuitem" onpointerdown={(e) => e.preventDefault()} onclick={() => run(action)}>{text[action]}</button>{/each}
</div>

<style>
  .right[popover] { position-area: none; position-try-fallbacks: none; margin: 0; min-width: 150px; }
  .right .row:is(:hover, :focus-visible) { background: var(--selected); }
</style>
