<script lang="ts">
  import type { Snippet } from 'svelte';
  import { strings } from '../lib/strings.ts';
  import Icon, { type IconName } from './Icon.svelte';

  /** The frame of everything in the lower right corner: a sign, one line of words, buttons, and a button that puts it away. What belongs to it stands below. */
  interface Props { /** Only one short line, with 'brief' at its end. */ folded?: boolean; onfold?: (now: boolean) => void; brief?: string; /** 0 to 1, a thin line below the folded one. */ share?: number | null; sign: IconName; tone?: 'plain' | 'gpu' | 'cpu' | 'error'; label?: string; words: Snippet; actions?: Snippet; more?: Snippet; onclose?: () => void }
  let { folded = false, onfold, brief = '', share = null, sign, tone = 'plain', label, words, actions, more, onclose }: Props = $props();
</script>

<div class={['toast', tone, { folded }]} role={tone === 'error' ? 'alert' : label ? 'region' : undefined} aria-label={label}>
  <div class="head">
  <span class="sign"><Icon name={sign} /></span>
  <div class="words">{@render words()}</div>
  {#if folded}<span class="muted brief">{brief}</span>{:else}{@render actions?.()}{/if}
  {#if onfold}<button class="plain icon" aria-label={folded ? strings.larger : strings.smaller} title={folded ? strings.larger : strings.smaller} aria-expanded={!folded} onclick={() => onfold(!folded)}><Icon name={folded ? 'maximize' : 'minimize'} /></button>{/if}
  {#if onclose}<button class="plain icon" aria-label={strings.dismiss} title={strings.dismiss} onclick={onclose}><Icon name="close" /></button>{/if}
  </div>
  {#if folded && share !== null}<i class="thin" style:--share={share}></i>{/if}
  {#if more && !folded}<div class="more">{@render more()}</div>{/if}
</div>

<style>
  .toast { pointer-events: auto; width: 100%; padding: 7px 8px 7px 14px; background: var(--panel); border: 1px solid var(--line-strong); border-radius: 8px; box-shadow: var(--shadow); font-size: 14px; line-height: 1.4; animation: arrive 180ms ease-out; }
  .head { display: flex; align-items: center; gap: 10px; min-height: 30px; }
  .folded { position: relative; justify-self: end; width: 290px; padding: 3px 6px 4px 12px; overflow: hidden; }
  .folded .words { overflow: hidden; }
  .folded .words :global(*) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .brief { flex: none; font-size: 13px; font-variant-numeric: tabular-nums; }
  .thin { position: absolute; inset: auto 0 0; height: 3px; background: var(--action); transform: scaleX(var(--share)); transform-origin: left; transition: transform 500ms linear; }
  .folded .head { gap: 8px; font-size: 13px; }
  .head :global(.icon + .icon) { margin-left: -8px; }
  .sign { flex: none; display: grid; color: var(--muted); }
  .sign :global(svg) { width: 16px; height: 16px; }
  .gpu .sign { color: var(--gpu-text); }
  .cpu .sign { color: var(--spill-text); }
  .error, .error .sign { color: var(--danger); }
  .words { flex: 1; min-width: 0; max-height: 40vh; overflow: auto; overflow-wrap: anywhere; text-wrap-style: balance; }
  .head > :global(button) { flex: none; min-height: 30px; font-size: 14px; }
  .icon { width: 30px; min-height: 30px; color: var(--muted); }
  .icon :global(svg) { width: 14px; height: 14px; }
  .more { display: grid; gap: 6px; padding: 4px 6px 5px 26px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
  @keyframes arrive { from { opacity: 0; transform: translateY(8px); } }
</style>
