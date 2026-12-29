<script lang="ts">
  /** Who is speaking, as a small picture. The mouth opens with '--level', which the sound sets from 0 to 1. */
  let { who, talks, thinks = false }: { who: 'you' | 'model'; talks: boolean; thinks?: boolean } = $props();
</script>

{#if who === 'you'}
  <svg viewBox="0 0 100 100" class={{ talks }}>
    <rect width="100" height="100" fill="#cfe0d5" />
    <path fill="#2c7f58" d="M10 100c2-19 17-28 40-28s38 9 40 28z" />
    <path fill="#c58a66" d="M41 56h18v15c0 5-4 9-9 9s-9-4-9-9z" />
    <circle cx="31.5" cy="45" r="4" fill="#d39a75" /><circle cx="68.5" cy="45" r="4" fill="#d39a75" />
    <ellipse cx="50" cy="43" rx="18.5" ry="21" fill="#dfa781" />
    <path fill="#3b2a21" d="M30.5 44C27 24 38 13 52 14c14 1 21 12 17.5 30-1.5-8-5-12.5-10.5-15-7 4-17 4-23.5 3.5-3 3-4.5 6.5-5 11.5z" />
    <g class="eyes" fill="#2a1f1a"><circle cx="42.5" cy="44" r="2.1" /><circle cx="57.5" cy="44" r="2.1" /></g>
    <path d="M39 38.5q3.5-2 7 0M54 38.5q3.5-2 7 0" fill="none" stroke="#3b2a21" stroke-width="1.6" stroke-linecap="round" />
    {#if talks}<ellipse class="mouth" cx="50" cy="54.5" rx="4.8" ry="3.8" fill="#7a2f2a" />{:else}<path d="M44 53.5q6 5 12 0" fill="none" stroke="#8a4a3a" stroke-width="1.9" stroke-linecap="round" />{/if}
  </svg>
{:else}
  <svg viewBox="0 0 100 100" class={{ talks, thinks }}>
    <rect width="100" height="100" fill="var(--brand)" />
    <path d="M50 13v12" stroke="#dfe8e2" stroke-width="3" /><circle class="lamp" cx="50" cy="12" r="4.5" fill="#f2ae2e" />
    <path fill="#dfe8e2" d="M22 100c0-17 11-25 28-25s28 8 28 25z" /><rect x="43" y="64" width="14" height="14" fill="#a9bbb0" />
    <rect x="15" y="38" width="9" height="17" rx="4" fill="#a9bbb0" /><rect x="76" y="38" width="9" height="17" rx="4" fill="#a9bbb0" />
    <rect x="21" y="23" width="58" height="46" rx="15" fill="#f2f6f3" /><rect x="28" y="31" width="44" height="30" rx="11" fill="#17352a" />
    <g class="eyes" fill="#8fdcb4"><rect x="37.5" y="38" width="6.5" height="9" rx="3.2" /><rect x="56" y="38" width="6.5" height="9" rx="3.2" /></g>
    {#if talks}<rect class="mouth" x="43" y="50.5" width="14" height="6" rx="3" fill="#8fdcb4" />{:else}<path d="M44.5 52.5q5.5 3.5 11 0" fill="none" stroke="#8fdcb4" stroke-width="2" stroke-linecap="round" />{/if}
    <rect x="45" y="86" width="10" height="6" rx="1.5" fill="#f2ae2e" />
  </svg>
{/if}

<style>
  svg { display: block; width: 100%; height: 100%; }
  .mouth { transform-box: fill-box; transform-origin: center; transform: scaleY(calc(0.25 + var(--level, 0) * 1.1)); }
  .eyes { transform-box: fill-box; transform-origin: center; animation: blink 4.6s infinite; }
  @keyframes blink { 0%, 95.5%, 100% { transform: scaleY(1); } 97.5% { transform: scaleY(0.1); } }
  .thinks .eyes { animation: look 2.4s ease-in-out infinite; }
  @keyframes look { 0%, 100% { transform: translate(-3px, -1.5px); } 50% { transform: translate(3px, -1.5px); } }
  .thinks .lamp { animation: glow 1.2s ease-in-out infinite; }
  @keyframes glow { 50% { opacity: 0.35; } }
</style>
