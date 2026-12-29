<script lang="ts">
  import { NodeResizer } from '@xyflow/svelte';
  import { type GraphNode, noteNode } from '../../lib/agents/graph.ts';
  import type { Studio } from '../../lib/agents/studio.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import Formatted from '../Formatted.svelte';
  import Icon from '../Icon.svelte';

  /** A text on the canvas, behind the agents. A double click writes in it. */
  let { data }: { data: { node: GraphNode; studio: Studio; fixed: boolean } } = $props();
  const text = strings.agents;
  const note = $derived(data.node.note!);
  const studio = $derived(data.studio);
  const chosen = $derived(studio.node === noteNode(note.id));
  // A new one is empty and waits for its text.
  // svelte-ignore state_referenced_locally
  let writing = $state(!data.fixed && !data.node.note!.text);
  const focus = (box: HTMLTextAreaElement) => box.focus();
</script>

{#if !data.fixed}
  <NodeResizer minWidth={140} minHeight={80} isVisible={chosen && !writing} color="var(--action)" onResizeEnd={(_, { x, y, width, height }) => studio.changeNote(note.id, { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })} />
{/if}
<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (the button in it does the same) -->
<div class={['note', { chosen }]} onclick={() => { if (!data.fixed) studio.node = noteNode(note.id); }} ondblclick={() => (writing = !data.fixed)}>
  {#if writing}
    <textarea class="nodrag nowheel nopan scroll" aria-label={text.noteText} placeholder={text.noteHint} {@attach focus} value={note.text} oninput={(e) => studio.changeNote(note.id, { text: e.currentTarget.value })} onblur={() => (writing = false)} onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Escape') writing = false; }}></textarea>
  {:else}
    <div class="said"><Formatted source={note.text || text.noteHint} /></div>
    {#if !data.fixed}
      <span class="tools"><button class="plain icon nodrag" aria-label={text.editNote} title={text.editNote} onclick={() => (writing = true)}><Icon name="edit" /></button><button class="plain icon nodrag" aria-label={text.removeNote} title={text.removeNote} onclick={() => { studio.node = noteNode(note.id); studio.removeChosen(); }}><Icon name="remove" /></button></span>
    {/if}
  {/if}
</div>

<style>
  .note { position: relative; width: 100%; height: 100%; padding: 10px 12px; overflow: hidden; background: color-mix(in srgb, var(--spill) 14%, var(--ground)); color: var(--text); border: 1px solid color-mix(in srgb, var(--spill) 30%, var(--ground)); border-radius: 4px; text-align: left; }
  .chosen { border-color: var(--action); }
  .said { --text: 14px; }
  textarea { width: 100%; height: 100%; padding: 0; border: 0; background: none; resize: none; outline: none; font-size: 14px; line-height: 1.5; }
  .tools { position: absolute; top: 4px; right: 4px; display: none; }
  .note:is(:hover, :focus-within) .tools { display: flex; }
  .tools button { width: 28px; min-height: 28px; background: var(--panel); }
</style>
