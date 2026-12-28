<script lang="ts">
  import type { Call } from '../lib/call/call.svelte.ts';

  let { call }: { call: Call } = $props();
  const COUNT = 27;
  const MIDDLE = (COUNT - 1) / 2;
  let canvas: HTMLCanvasElement;

  // Drawn straight from the sound for every picture of the screen, without going through the state of the page.
  $effect(() => {
    const { state, muted } = call;
    const pen = canvas.getContext('2d')!;
    const style = getComputedStyle(canvas);
    const color = style.getPropertyValue(state === 'speaking' ? '--action' : state === 'hearing' ? '--text' : '--line-strong');
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const heights = new Float32Array(COUNT);
    const from = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const scale = devicePixelRatio;
      if (canvas.width !== Math.round(width * scale)) { canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale); }
      const time = (now - from) / 1000;
      const sound = state === 'speaking' ? call.spectrum('model') : state === 'hearing' || (state === 'listening' && !muted) ? call.spectrum('you') : null;
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = color;
      const step = width / COUNT;
      const bar = step * 0.5;
      for (let i = 0; i < COUNT; i++) {
        const away = Math.abs(i - MIDDLE);
        // The deep part of a voice is in the middle, the high part at both ends.
        let goal = sound ? (sound[Math.round((away / MIDDLE) * (sound.length - 1))] ?? 0) * (state === 'listening' ? 0.6 : 1.45) : 0;
        goal = Math.min(1, goal);
        // A slow ripple shows that the line is open.
        if (!still && state === 'listening' && !muted) goal = Math.max(goal, 0.14 + 0.06 * Math.sin(time * 2.4 - away * 0.55));
        // Thinking runs from side to side, connecting closes in on the middle.
        if (!still && state === 'thinking') goal = 0.42 * Math.exp(-(((i - MIDDLE - MIDDLE * Math.sin(time * 3.6)) / 2.6) ** 2));
        if (!still && state === 'connecting') goal = 0.3 * Math.exp(-(((away - MIDDLE * (1 - ((time * 0.9) % 1))) / 1.6) ** 2));
        // Rises at once and falls softly, as a voice does.
        heights[i]! += (goal - heights[i]!) * (goal > heights[i]! ? 0.55 : 0.16);
        const tall = Math.max(bar, heights[i]! * height);
        pen.beginPath();
        pen.roundRect(i * step + (step - bar) / 2, (height - tall) / 2, bar, tall, bar / 2);
        pen.fill();
      }
      if (state !== 'ended') frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  });
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas { width: min(420px, 100%); height: 112px; }
</style>
