<script lang="ts">
  /** Shows the hints of the whole page in the style of the app. They are still written as 'title', which Windows would draw in its own way. */
  const WAIT = 450;
  let box: HTMLElement;
  let words = $state('');
  let left = $state(0);
  let top = $state(0);
  let owner: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let closed = 0;
  /** Where the mouse came to a border, which is as long as the page. */
  let mouse = { x: 0, y: 0 };
  /** The border that was just dragged. The hint has been read by then. */
  let dragged: Element | null = null;
  const border = (one: Element | null) => one?.closest('[role=separator]') ?? null;

  function show() {
    // The menu of this button is open and says more.
    const menu = owner?.getAttribute('popovertarget');
    if (!owner?.isConnected || (menu && document.getElementById(menu)?.matches(':popover-open'))) return hide();
    box.showPopover();
    const at = owner.getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    if (border(owner) && !owner.matches(':focus-visible')) {
      left = Math.max(8, Math.min(mouse.x + 14, innerWidth - width - 8));
      top = Math.max(8, Math.min(mouse.y + 16, innerHeight - height - 8));
      return;
    }
    left = Math.max(8, Math.min(at.left + at.width / 2 - width / 2, innerWidth - width - 8));
    // Above when there is no room below.
    top = at.bottom + 8 + height > innerHeight ? Math.max(8, at.top - height - 8) : at.bottom + 8;
  }
  function hide() {
    clearTimeout(timer);
    if (box?.matches(':popover-open')) { box.hidePopover(); closed = Date.now(); }
    // The page may have written a new one in the meantime.
    if (owner && !owner.hasAttribute('title')) owner.setAttribute('title', words);
    owner = null;
  }
  function begin(target: EventTarget | null, wait: number) {
    const next = target instanceof Element ? target.closest<HTMLElement>('[title]') : null;
    if (dragged && target instanceof Node && dragged.contains(target)) return;
    if (!document.documentElement.classList.contains('drags')) dragged = null;
    if (owner && (target instanceof Node && owner.contains(target)) && (!next || next === owner || next.contains(owner))) return;
    hide();
    const title = next?.getAttribute('title');
    if (!next || !title) return;
    owner = next;
    words = title;
    // Taken away while the pointer is here, or both would show.
    next.removeAttribute('title');
    // From one button to the next there is no waiting.
    timer = setTimeout(show, Date.now() - closed < 300 ? 0 : wait);
  }
</script>

<svelte:document
  onpointerover={(e) => { if (e.pointerType !== 'touch') { mouse = { x: e.clientX, y: e.clientY }; begin(e.target, WAIT); } }} onpointermove={(e) => { if (owner && border(owner)) mouse = { x: e.clientX, y: e.clientY }; }} onpointerleave={hide} onpointerdowncapture={(e) => { hide(); dragged = border(e.target as Element); }} onkeydowncapture={hide} onscrollcapture={hide}
  onfocusin={(e) => { if ((e.target as Element).matches(':focus-visible') && !(e.target as Element).matches('input, textarea, select')) begin(e.target, WAIT); }} onfocusout={hide} />
<div class="tip" popover="manual" aria-hidden="true" bind:this={box} style:left="{left}px" style:top="{top}px">{words}</div>

<style>
  .tip {
    position: fixed; inset: auto; margin: 0; max-width: min(320px, calc(100vw - 16px)); padding: 5px 10px; pointer-events: none; user-select: none; overflow: hidden;
    background: var(--panel); color: var(--text); border: 1px solid var(--line); border-radius: 4px; box-shadow: var(--shadow); font-size: 13px; line-height: 1.4; white-space: pre-line; overflow-wrap: anywhere;
  }
</style>
