<script lang="ts">
  import { iconOf } from '../lib/agents/graph.ts';
  import { strings } from '../lib/strings.ts';
  import { labelOf, useOf } from '../lib/tools.ts';
  import Chips from './Chips.svelte';

  /** Tools that are used here. */
  let { keys, onremove }: { keys: string[]; onremove: (key: string) => void } = $props();
</script>

<Chips items={keys.map((key) => ({ key, name: labelOf(key), icon: iconOf(useOf(key)) }))} remove={strings.tools.takeOff} {onremove} />
