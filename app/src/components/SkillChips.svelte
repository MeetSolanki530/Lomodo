<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import Chips from './Chips.svelte';

  /** Skills that are used here. */
  let { app, names, onremove }: { app: App; names: string[]; onremove: (name: string) => void } = $props();
  const text = strings.skills;
  const isOff = (name: string) => !app.skills.some((s) => s.name === name && s.on);
</script>

<Chips items={names.map((name) => ({ key: name, name, icon: 'skills', ...(isOff(name) ? { note: text.off } : {}) }))} remove={text.takeOff} {onremove} />
