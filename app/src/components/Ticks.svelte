<script lang="ts">
  import Icon from './Icon.svelte';

  /** A list that opens like a select, and in which several things can be ticked. */
  interface One { id: string; name: string; about?: string }
  let { id, label, none, all, chosen, small = false, onpick }: { /** Stands in a bar, as wide as its words. */ small?: boolean; id: string; label: string; /** Shown while nothing is ticked. */ none: string; all: One[]; chosen: string[]; onpick: (id: string) => void } = $props();
  let field: HTMLElement;
  let list: HTMLElement;
  /** Always below its field, as high as the window allows there. */
  function place() { const at = field.getBoundingClientRect(); Object.assign(list.style, { left: `${Math.min(at.left, innerWidth - 320)}px`, top: `${at.bottom + 4}px`, width: `${Math.max(at.width, 300)}px`, maxHeight: `${Math.max(120, Math.min(320, innerHeight - at.bottom - 12))}px` }); }
  /** What was ticked can change the page around the field, so the open list goes with it. */
  const follow = (button: HTMLElement) => { const seen = new ResizeObserver(() => { if (list?.matches(':popover-open')) place(); }); for (let one: HTMLElement | null = button; one && one.tagName !== 'DIALOG'; one = one.parentElement) seen.observe(one); return () => seen.disconnect(); };
  const names = $derived(all.filter((o) => chosen.includes(o.id)).map((o) => o.name).join(', '));
</script>

<svelte:window onresize={() => { if (list.matches(':popover-open')) place(); }} />
<button type="button" id={id} class={['field', { small, plain: small }]} bind:this={field} {@attach follow} popovertarget="{id}-list" aria-label="{label}: {names || none}" title={names}><span class={{ muted: !names }} data-content>{names || none}</span><Icon name="down" /></button>
<div id="{id}-list" class="menu scroll" popover aria-label={label} bind:this={list} onbeforetoggle={(e) => { if (e.newState === 'open') place(); }}>
  {#each all as one (one.id)}<label><input type="checkbox" checked={chosen.includes(one.id)} onchange={() => onpick(one.id)} /><span class="words"><span data-content>{one.name}</span>{#if one.about}<span class="muted" data-content>{one.about}</span>{/if}</span></label>{/each}
</div>

<style>
  .field { display: flex; align-items: center; gap: 8px; width: 100%; padding: 0 9px 0 10px; font-weight: 400; text-align: left; background: var(--surface); }
  .field > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .field :global(svg) { flex: none; width: 15px; height: 15px; color: var(--muted); }
  .small { width: auto; max-width: 260px; min-height: 30px; height: 30px; padding: 0 8px; font-size: 13px; background: none; }
  .menu[popover] { position: fixed; position-area: none; position-try: none; inset: auto; margin: 0; overflow-y: auto; }
  label { align-items: flex-start !important; margin: 0 !important; padding: 7px 10px; border-radius: 4px; color: var(--text) !important; font-size: 14px !important; }
  label:hover { background: var(--hover); }
  input { margin-top: 1px; }
  .words { min-width: 0; display: grid; }
  .words .muted { font-size: 13px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; }
</style>
