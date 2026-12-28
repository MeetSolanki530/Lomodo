<script module lang="ts">
  import { filled, regular, small } from '../lib/icons.ts';

  export type IconName = keyof typeof regular | keyof typeof small;
</script>

<script lang="ts">
  let { name, solid = false }: { name: IconName; solid?: boolean } = $props();
  const size = $derived(name in small ? 16 : 20);
  const shape = $derived({ ...regular, ...small, ...(solid ? filled : {}) }[name]);
</script>

<svg width={size} height={size} viewBox="0 0 {size} {size}" fill="currentColor" aria-hidden="true"><path d={shape} /></svg>
