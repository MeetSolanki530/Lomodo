<script lang="ts">
  import type { VoiceView } from '../../lib/call/view.ts';
  import Icon from '../Icon.svelte';
  import Face from './Face.svelte';

  /**
   * One side of a call as a round picture that moves with the real sound. The voice of the person goes out in rings,
   * the voice of the model stands around its picture in rays. While it thinks, a light runs around it.
   */
  let { call, who }: { call: VoiceView; who: 'you' | 'model' } = $props();
  const RAYS = 72;
  let canvas: HTMLCanvasElement;
  let face: HTMLElement;
  let badge: HTMLElement;
  const talks = $derived(who === 'you' ? call.state === 'hearing' : call.state === 'speaking');

  // Drawn straight from the sound for every picture of the screen, without going through the state of the page.
  $effect(() => {
    const { state, muted } = call;
    const pen = canvas.getContext('2d')!;
    const style = getComputedStyle(canvas);
    const [green, bright, grey] = ['--action', '--text', '--line-strong'].map((name) => style.getPropertyValue(name)) as [string, string, string];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mine = who === 'you' ? state === 'hearing' : state === 'speaking';
    const thinks = who === 'model' && state === 'thinking';
    const waits = state === 'listening' && !(who === 'you' && muted);
    const rays = new Float32Array(RAYS);
    let rings: { born: number; loud: number }[] = [];
    let lastRing = 0;
    let level = 0;
    let late = 0;
    const from = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const side = canvas.clientWidth;
      const scale = devicePixelRatio;
      if (canvas.width !== Math.round(side * scale)) canvas.width = canvas.height = Math.round(side * scale);
      const time = (now - from) / 1000;
      const middle = side / 2;
      const edge = side * 0.27;
      const room = middle - edge - 2;
      const sound = mine || thinks || (waits && who === 'you') ? call.spectrum(who) : null;
      let loud = 0;
      if (sound?.length) { for (const part of sound) loud += part; loud = Math.min(1, (loud / sound.length) * 2.2); }
      // Rises at once and falls softly, as a voice does.
      level += (loud - level) * (loud > level ? 0.5 : 0.12);
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, side, side);
      pen.lineCap = 'round';
      const circle = (radius: number, width: number, colour: string, strength: number) => { pen.globalAlpha = strength; pen.strokeStyle = colour; pen.lineWidth = width; pen.beginPath(); pen.arc(middle, middle, radius, 0, Math.PI * 2); pen.stroke(); };

      if (who === 'you') {
        // Each loud moment sends out a ring. The louder, the wider it goes.
        if (mine && level > 0.08 && now - lastRing > 170 && !still) { rings.push({ born: now, loud: level }); lastRing = now; }
        rings = rings.filter((r) => now - r.born < 1300);
        for (const ring of rings) { const age = (now - ring.born) / 1300; circle(edge + room * age * (0.45 + ring.loud * 0.55), 1 + 2.5 * (1 - age), bright, (1 - age) ** 1.6 * 0.75); }
        if (mine) circle(edge + 3 + level * room * 0.22, 3, bright, 0.9);
        else if (waits) circle(edge + 6 + (still ? 0 : 3 * Math.sin(time * 2)) + level * room * 0.3, 2, grey, 0.75);
      } else {
        for (let i = 0; i < RAYS; i++) {
          // The deep part of a voice is above, the high part below, the same on both sides.
          const turn = i <= RAYS / 2 ? i / (RAYS / 2) : (RAYS - i) / (RAYS / 2);
          let goal = 0;
          if (mine && sound?.length) { const at = turn * (sound.length - 1); const low = Math.floor(at); goal = (sound[low] ?? 0) * (1 - at + low) + (sound[low + 1] ?? 0) * (at - low); goal *= 1.15 + 0.35 * Math.sin(i * 2.4 + time * 6); }
          if (thinks) { const head = still ? 0 : (time * 0.75 * RAYS) % RAYS; const behind = (head - i + RAYS) % RAYS; goal = Math.max(0, 1 - behind / 26) ** 1.5 * (0.3 + level * 0.5); }
          if (state === 'connecting' && !still) goal = 0.16 * (0.5 + 0.5 * Math.sin(time * 5 - turn * 5));
          if (waits && !still) goal = 0.035 + 0.025 * Math.sin(time * 2);
          goal = Math.max(0, Math.min(1, goal));
          rays[i]! += (goal - rays[i]!) * (goal > rays[i]! ? 0.5 : 0.18);
          const angle = (i / RAYS) * Math.PI * 2 - Math.PI / 2;
          const [x, y] = [Math.cos(angle), Math.sin(angle)];
          const begins = edge + side * 0.022;
          const length = Math.max(0.5, rays[i]! * (middle - begins - 3));
          pen.globalAlpha = mine || thinks ? 0.45 + 0.55 * Math.min(1, rays[i]! * 3) : 0.7;
          pen.strokeStyle = mine || thinks ? green : grey;
          pen.lineWidth = Math.max(1.5, side * 0.0105);
          pen.beginPath();
          pen.moveTo(middle + x * begins, middle + y * begins);
          pen.lineTo(middle + x * (begins + length), middle + y * (begins + length));
          pen.stroke();
        }
      }
      pen.globalAlpha = 1;
      // The mouth and the small bars follow the voice, the outer bars a moment later.
      late += (level - late) * 0.25;
      const open = Math.min(1, level * 1.5);
      face.style.setProperty('--level', open.toFixed(2));
      badge.style.setProperty('--level', open.toFixed(2));
      badge.style.setProperty('--late', Math.min(1, late * 1.5).toFixed(2));
      if (!still) face.style.scale = String(1 + (mine ? level * 0.05 : 0));
      if (state !== 'ended') frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  });
</script>

<div class="voice" aria-hidden="true">
  <canvas bind:this={canvas}></canvas>
  <span class="face" bind:this={face}><Face {who} {talks} thinks={who === 'model' && call.state === 'thinking'} /></span>
  <span class={['badge', { talks, off: who === 'you' && call.muted }]} bind:this={badge}>{#if who === 'you' && call.muted}<Icon name="muted" />{:else}<i></i><i></i><i></i>{/if}</span>
</div>

<style>
  /* The largest square in the middle of its place. */
  .voice { position: absolute; inset: 0; margin: auto; width: min(100cqw, 100cqh, 420px); height: min(100cqw, 100cqh, 420px); }
  canvas { display: block; width: 100%; height: 100%; }
  .face { position: absolute; inset: 23%; border-radius: 50%; overflow: hidden; }
  /* On the edge of the picture: three dots, that become a small voice. */
  .badge { position: absolute; right: 22%; bottom: 22%; display: flex; align-items: center; justify-content: center; gap: 6%; width: 15%; height: 15%; border-radius: 50%; background: var(--panel); border: 2px solid var(--surface); box-shadow: 0 0 0 1px var(--line); color: var(--text); }
  .badge.talks { background: var(--action); color: var(--on-action); box-shadow: none; }
  .badge.off { background: var(--danger); color: var(--surface); box-shadow: none; }
  .badge :global(svg) { width: 62%; height: 62%; }
  i { width: 11%; height: 56%; border-radius: 9px; background: currentColor; transform: scaleY(0.22); }
  .talks i { transform: scaleY(calc(0.25 + var(--level, 0) * 0.75)); transition: transform 60ms linear; }
  .talks i:not(:nth-child(2)) { transform: scaleY(calc(0.22 + var(--late, 0) * 0.55)); }
</style>
