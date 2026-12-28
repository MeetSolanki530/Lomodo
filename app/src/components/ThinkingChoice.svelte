<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';
  import { strings } from '../lib/strings.ts';

  /** One row of the model menu. Pointing at it opens how the model thinks, to its right. */
  interface Props { choices: string[]; chosen: string; name: string; locked: boolean; onpick: (choice: string) => void; row: Snippet<[HTMLButtonAttributes]> }
  let { choices, chosen, name, locked, onpick, row }: Props = $props();
  const text = strings.thinking;
  const opens = $derived(choices.length > 1 && !locked);
  let line: HTMLElement;
  let side = $state<HTMLElement>();
  let open = $state(false);

  // The row is its anchor, so it stands beside it, or on the other side where there is no room.
  const show = () => { if (opens && !open) side?.showPopover({ source: line.querySelector('button')! }); };
  const hide = () => { if (open) side?.hidePopover(); };
  // The way from the row to its choices crosses the edge of the menu.
  let leaving = 0;
  const enter = () => { clearTimeout(leaving); show(); };
  const leave = (event: PointerEvent) => { if (event.pointerType === 'mouse') leaving = window.setTimeout(hide, 150); };
  /** The arrows work as in the menus of Windows. */
  function key(event: KeyboardEvent) {
    const options = [...(side?.querySelectorAll('button') ?? [])];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowRight' && at < 0 && opens) { show(); (options.find((o) => o.ariaChecked === 'true') ?? options[0])?.focus(); }
    else if (event.key === 'ArrowLeft' && at >= 0) { line.querySelector('button')!.focus(); hide(); }
    else if (['ArrowDown', 'ArrowRight'].includes(event.key) && at >= 0) options[(at + 1) % options.length]!.focus();
    else if (event.key === 'ArrowUp' && at >= 0) options.at(at - 1)!.focus();
    else return;
    event.preventDefault();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (the buttons inside do the work) -->
<li bind:this={line} onpointerenter={enter} onpointerleave={leave} onkeydown={key}>
  {@render row(opens ? { 'aria-haspopup': 'true', 'aria-expanded': open } : {})}
  {#if choices.length > 1}
    <div class="menu side" popover role="radiogroup" aria-label={text.of(name)} bind:this={side} ontoggle={(e) => (open = e.newState === 'open')}>
      <span class="muted">{text.label}</span>
      <span class="segments">
        {#each choices as choice (choice)}
          <button type="button" class="plain" role="radio" aria-checked={choice === chosen} onclick={() => onpick(choice)}>{text.levels[choice] ?? choice}</button>
        {/each}
      </span>
    </div>
  {/if}
</li>

<style>
  li { position: relative; }
  .side[popover] { position-area: right span-bottom; position-try-fallbacks: left span-bottom, bottom span-left, top span-left; margin: -5px 4px; padding: 6px 6px 6px 12px; }
  .side:popover-open { display: flex; align-items: center; gap: 12px; white-space: nowrap; }
</style>
