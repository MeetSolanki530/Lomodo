<script lang="ts">
  import type { Snippet } from 'svelte';
  import { strings } from '../../lib/strings.ts';
  import Choice from '../Choice.svelte';

  /** Input, settings and output side by side. */
  let { input, settings, output, tabs, json = $bindable('text') }: { input: Snippet; settings: Snippet; output: Snippet; /** The head of the middle. */ tabs: Snippet; json?: 'text' | 'json' } = $props();
  const text = strings.agents;
</script>

<div class="panes">
  <section aria-label={text.input}><div class="head"><h3>{text.input}</h3><Choice label={text.form} options={['text', 'json']} names={text.forms} value={json} onpick={(v) => (json = v)} /></div><div class="scroll sheet">{@render input()}</div></section>
  <section class="middle" aria-label={text.settings}><div class="head tight">{@render tabs()}</div>{@render settings()}</section>
  <section aria-label={text.output}><div class="head"><h3>{text.output}</h3></div><div class="scroll sheet">{@render output()}</div></section>
</div>

<style>
  .panes { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1fr); }
  section { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .middle { background: var(--ground); border-inline: 1px solid var(--line); }
  .head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 48px; padding: 0 14px 0 18px; border-bottom: 1px solid var(--line); }
  .tight { padding: 0 10px 0 6px; }
  h3 { font-size: 15px; font-weight: 650; }
  @media (max-width: 860px) { .panes { display: block; overflow-y: auto; } .middle { border: 0; border-block: 1px solid var(--line); } }
</style>
