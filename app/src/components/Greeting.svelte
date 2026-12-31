<script lang="ts">
  /** A greeting with the name of the person in the colour of the app. */
  let { words, name }: { words: string; name: string } = $props();
  const first = $derived(name.trim().split(/\s+/)[0] ?? '');
  const at = $derived(first ? words.indexOf(first) : -1);
</script>

<h1>{#if at < 0}{words}{:else}{words.slice(0, at)}<span>{first}</span>{words.slice(at + first.length)}{/if}</h1>

<style>
  h1 { text-wrap: balance; }
  span { color: var(--action); font-weight: 700; }
</style>
