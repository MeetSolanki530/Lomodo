<script lang="ts" generics="T extends string">
  /** One switch with its positions side by side. */
  let { label, options, names, value, onpick }: { label: string; options: readonly T[]; names: Record<T, string>; value: T; onpick: (value: T) => void } = $props();
</script>

<span class="segments" role="radiogroup" aria-label={label}>
  {#each options as option (option)}<button type="button" class="plain" role="radio" aria-checked={value === option} onclick={() => onpick(option)}>{names[option]}</button>{/each}
</span>
