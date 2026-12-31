<script module lang="ts">
  /** What has collected stays while the app is open, also when another page was shown. */
  const kept = new Map<string, Scene>();
</script>

<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { Season } from '../lib/season/days.ts';
  import { SCENES } from '../lib/season/index.ts';
  import { type Edge, STEP, type Scene } from '../lib/season/scene.ts';
  import { pictureTops, textTops, topsOf } from '../lib/season/edges.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  /** What the season brings to an empty chat. It lies on top of the page and lets every click through that is not for it. */
  let { app, season }: { app: App; season: Season } = $props();
  const on = $derived(app.settings?.season !== false);
  /** The model gets the whole power of the PC. */
  const rests = $derived(app.replying);
  /** While one loads, half as many pictures are enough. Standing still looked as if the app had stopped. */
  const calmer = $derived(app.status?.state === 'loading' ? 2 : 1);
  /** 30 pictures a second look calm, and cost half of what 60 do. */
  const PICTURE = 1000 / 31;

  function falls(canvas: HTMLCanvasElement) {
    const page = canvas.parentElement!;
    const pen = canvas.getContext('2d')!;
    const old = kept.get(season.id);
    const scene = old ?? SCENES[season.id]();
    kept.set(season.id, scene);
    let [frame, last, moved] = [0, 0, 0];
    let spot: { x: number; y: number } | null = null;
    let holding = false;
    let colours = season.dark;

    function measure() {
      const base = page.getBoundingClientRect();
      const { width, height } = base;
      if (!width || !height) return;
      const sharp = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.round(width * sharp) || canvas.height !== Math.round(height * sharp)) [canvas.width, canvas.height] = [Math.round(width * sharp), Math.round(height * sharp)];
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      // The canvas has black as its colour on a light page, and white on a dark one.
      colours = getComputedStyle(canvas).color === 'rgb(0, 0, 0)' ? season.light : season.dark;
      const edges: Edge[] = [{ id: 'floor', x: 0, tops: Array(Math.ceil(width / STEP)).fill(height), most: 8 }];
      for (const [id, where, most] of [['mark', '.ask .mark', 8], ['box', '.bottom form', 12], ['card', '.season', 6]] as const) {
        const thing = page.querySelector(where);
        if (thing) edges.push({ id, most, ...topsOf(thing, base) });
      }
      // Where the cap is, snow lies on the cap.
      const cap = page.querySelector<HTMLImageElement>('.ask .cap');
      const above = cap && pictureTops(cap, base);
      const mark = edges.find((e) => e.id === 'mark');
      if (above && mark) {
        mark.tops = mark.tops.map((y, i) => (Number.isNaN(above.tops[Math.floor((mark.x + (i + 0.5) * STEP - above.x) / STEP)] ?? NaN) ? y : NaN));
        edges.push({ id: 'cap', most: 4, ...above });
      }
      const words = page.querySelector<HTMLElement>('.ask h1');
      if (words) edges.push({ id: 'words', most: 6, ...textTops(words, base) });
      scene.resize(width, height);
      scene.settle(edges);
    }
    function paint(now: number) {
      frame = requestAnimationFrame(paint);
      if (now - last < PICTURE * calmer) return;
      const seconds = last ? (now - last) / 1000 : 0;
      last = now;
      if (rests) return;
      scene.step(seconds);
      pen.clearRect(0, 0, canvas.width, canvas.height);
      scene.draw(pen, colours);
    }
    const at = (event: PointerEvent) => { const { left, top } = page.getBoundingClientRect(); return { x: event.clientX - left, y: event.clientY - top }; };
    function down(event: PointerEvent) {
      if (event.button || (event.target as Element).closest('button, a, input, textarea, select, label, [popover]')) return;
      const { x, y } = at(event);
      if (!scene.take(x, y)) return;
      event.preventDefault();
      event.stopPropagation();
      holding = true;
      moved = event.timeStamp;
      page.setPointerCapture(event.pointerId);
      page.style.cursor = 'grabbing';
    }
    function move(event: PointerEvent) {
      const { x, y } = at(event);
      if (holding) scene.move(x, y, (event.timeStamp - moved) / 1000);
      else {
        if (spot && !event.buttons) scene.sweep(x, y, x - spot.x);
        page.style.cursor = scene.holds(x, y) ? 'grab' : '';
      }
      moved = event.timeStamp;
      spot = { x, y };
    }
    function up(event: PointerEvent) {
      if (!holding) return;
      holding = false;
      // Held still for a moment before, it is put down and not thrown.
      scene.drop(event.type === 'pointercancel' || event.timeStamp - moved > 90);
      page.style.cursor = '';
    }
    measure();
    // It began before the page was opened.
    if (!old) scene.before(60);
    const watch = new ResizeObserver(measure);
    for (const thing of [page, ...page.querySelectorAll('.ask, .ask h1, .bottom form')]) watch.observe(thing);
    void document.fonts.ready.then(measure);
    // The greeting moves while the page comes together, and the message box when a tool is chosen.
    const again = setInterval(measure, 1500);
    page.addEventListener('pointerdown', down, true);
    page.addEventListener('pointermove', move);
    page.addEventListener('pointerup', up);
    page.addEventListener('pointercancel', up);
    frame = requestAnimationFrame(paint);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(again);
      watch.disconnect();
      page.style.cursor = '';
      page.removeEventListener('pointerdown', down, true);
      page.removeEventListener('pointermove', move);
      page.removeEventListener('pointerup', up);
      page.removeEventListener('pointercancel', up);
    };
  }
</script>

<label class="season"><Icon name={season.icon} /><span>{strings.season[season.id]}</span><input type="checkbox" role="switch" checked={on} onchange={(e) => app.change({ season: e.currentTarget.checked })} /></label>
{#if on}<canvas aria-hidden="true" {@attach falls}></canvas>{/if}

<style>
  .season { user-select: none; position: absolute; z-index: 3; top: 8px; right: 12px; display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--ground); font-size: 13px; }
  .season :global(svg) { width: 16px; height: 16px; }
  canvas { position: absolute; z-index: 2; inset: 0; width: 100%; height: 100%; pointer-events: none; color: light-dark(#000, #fff); }
</style>
