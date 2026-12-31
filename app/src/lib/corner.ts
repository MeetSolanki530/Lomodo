/** What must stay free in the lower right corner: the message box, the main button of a side panel, and the small window of a call. */
const KEEPS_FREE = 'main .bottom form, main .column > form, main aside .foot, main aside .remove, [data-call-pop]';
const GAP = 10;

/**
 * Keeps the cards of the corner right above the bar at the bottom. Where something else stands there, they stand right above that.
 * Looks again while there are cards, because pages and windows change below them. For {@attach corner}.
 */
export function corner(box: HTMLElement) {
  const place = () => {
    const bar = document.querySelector('footer')?.getBoundingClientRect();
    const floor = innerHeight - (bar?.top ?? innerHeight);
    const { left, right, height } = box.getBoundingClientRect();
    // From the bottom up, so that two things above each other are both kept free.
    let bottom = floor + GAP;
    const others = [...document.querySelectorAll(KEEPS_FREE)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.right > left && r.left < right).sort((a, b) => b.bottom - a.bottom);
    for (const other of others) if (innerHeight - other.top > bottom - GAP && innerHeight - other.bottom < bottom + height) bottom = innerHeight - other.top + GAP;
    // Never out of the window.
    box.style.bottom = `${Math.round(Math.min(bottom, Math.max(floor + GAP, innerHeight - height - GAP)))}px`;
  };
  let timer = 0;
  const look = () => { place(); if (box.querySelector('.toast')) timer ||= window.setInterval(place, 250); else { clearInterval(timer); timer = 0; } };
  const watch = new MutationObserver(look);
  watch.observe(box, { childList: true, subtree: true });
  addEventListener('resize', place);
  look();
  return () => { watch.disconnect(); clearInterval(timer); removeEventListener('resize', place); };
}
