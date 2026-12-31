import { strings } from './strings.ts';

interface Choices {
  /** Where the border of the area is. */
  side?: 'left' | 'right';
  /** The narrowest and the widest, in pixels, or in percent for a share. */
  least?: number;
  most?: number;
  /** Counts in percent of the page, for two halves. */
  share?: boolean;
}

/** Follows the mouse until the button is let go. Meanwhile no text is marked, and the cursor stays the same everywhere. */
export function follow(event: PointerEvent, cursor: 'ew-resize' | 'ns-resize', move: (event: PointerEvent) => void) {
  const handle = event.currentTarget as HTMLElement;
  if (event.button) return;
  // Without this the browser begins to mark the text beside the border.
  event.preventDefault();
  getSelection()?.removeAllRanges();
  handle.setPointerCapture(event.pointerId);
  handle.classList.add('held');
  const root = document.documentElement;
  root.classList.add('drags');
  root.style.setProperty('--drags', cursor);
  handle.addEventListener('pointermove', move);
  handle.addEventListener('lostpointercapture', () => {
    handle.removeEventListener('pointermove', move);
    handle.classList.remove('held');
    root.classList.remove('drags');
    root.style.removeProperty('--drags');
  }, { once: true });
}

/**
 * Lets the border of an area be dragged with the mouse or moved with the arrow keys, for {@attach edge('name')}.
 * The width stays on this PC under that name. A double click brings the usual one back.
 */
export function edge(name: string, { side = 'right', share = false, least = share ? 20 : 190, most = share ? 75 : 620 }: Choices = {}) {
  return (area: HTMLElement) => {
    const page = area.parentElement!;
    const place = `edge-${name}`;
    const kept = Number(localStorage.getItem(place));
    let size = kept && Math.max(least, kept);
    const handle = Object.assign(document.createElement('div'), { className: 'border-handle', tabIndex: 0, title: strings.edge.help });
    for (const [key, value] of Object.entries({ role: 'separator', 'aria-orientation': 'vertical', 'aria-label': strings.edge.name, 'aria-valuemin': least, 'aria-valuemax': most })) handle.setAttribute(key, String(value));

    /** In a small window the areas stand below each other or cover the page. Then there is nothing to drag. */
    const beside = () => { const style = getComputedStyle(page); return style.display === 'flex' && style.flexDirection === 'row' && getComputedStyle(area).position !== 'absolute'; };
    const now = () => Math.round(share ? (area.offsetWidth / Math.max(1, page.clientWidth)) * 100 : area.offsetWidth);
    const draw = () => {
      const on = beside();
      handle.hidden = !on;
      const width = on && size ? `${size}${share ? '%' : 'px'}` : '';
      area.style.flex = width && `0 1 ${width}`;
      area.style.width = width;
      // The other side always keeps some room.
      area.style.maxWidth = width && 'calc(100% - 220px)';
      handle.setAttribute('aria-valuenow', String(now()));
    };
    const set = (wanted: number) => {
      size = Math.round(Math.min(most, Math.max(least, wanted)));
      localStorage.setItem(place, String(size));
      draw();
    };
    const drag = (event: PointerEvent) => {
      const { left, right } = area.getBoundingClientRect();
      // Where in the handle it was caught, so that the border does not jump at the start.
      const off = event.clientX - (side === 'right' ? right : left);
      follow(event, 'ew-resize', (e) => { const width = side === 'right' ? e.clientX - off - left : right - e.clientX + off; set(share ? (width / page.clientWidth) * 100 : width); });
    };
    const key = (event: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      event.preventDefault();
      set(now() + by * (side === 'right' ? 1 : -1) * (share ? 3 : 20));
    };
    const usual = () => { size = 0; localStorage.removeItem(place); draw(); };
    handle.addEventListener('pointerdown', drag);
    handle.addEventListener('keydown', key);
    handle.addEventListener('dblclick', usual);
    if (side === 'right') area.after(handle); else area.before(handle);
    const watch = new ResizeObserver(draw);
    watch.observe(page);
    draw();
    // An area that is folded has its own width again.
    return () => { watch.disconnect(); handle.remove(); area.style.flex = area.style.width = area.style.maxWidth = ''; };
  };
}
