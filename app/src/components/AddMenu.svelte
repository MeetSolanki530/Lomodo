<script lang="ts">
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  interface Props { /** No model is chosen yet. */ none?: boolean; sees: boolean; hears: boolean; onfiles: (files: Iterable<File>) => void; /** Endings of text files, where those are possible. */ texts?: string; onskill?: () => void; ontool?: () => void }
  let { none = false, sees, hears, onfiles, texts, onskill, ontool }: Props = $props();
  const text = strings.add;
  const kinds = $derived([
    { name: text.image, icon: 'picture', formats: text.images, accept: 'image/*', can: sees, cannot: none ? text.noModel : text.noImages },
    { name: text.sound, icon: 'wave', formats: text.sounds, accept: 'audio/*', can: hears, cannot: none ? text.noModel : text.noSounds },
    ...(texts ? [{ name: text.file, icon: 'file', formats: text.files, accept: texts, can: true, cannot: '' }] as const : []),
  ] as const);
  let menu: HTMLElement;
  let picker: HTMLInputElement;

  function choose(accept: string) {
    menu.hidePopover();
    picker.accept = accept;
    picker.click();
  }
</script>

<button type="button" class="plain icon opener" aria-label={text.label} title={text.label} popovertarget="add-menu" disabled={!sees && !hears && !texts}><Icon name="plus" /></button>
<div id="add-menu" class="menu" popover aria-label={text.label} bind:this={menu}>
    {#each kinds as kind (kind.name)}
      <button type="button" class="plain row" disabled={!kind.can} onclick={() => choose(kind.accept)}>
        <Icon name={kind.icon} /><span><span class="kind">{kind.name}</span><span class="muted">{kind.can ? kind.formats : kind.cannot}</span></span>
      </button>
    {/each}
    {#if onskill}<button type="button" class="plain row" onclick={() => { menu.hidePopover(); onskill(); }}><Icon name="skills" /><span><span class="kind">{strings.skills.choose}</span><span class="muted">{strings.skills.chooseHelp}</span></span></button>{/if}
    {#if ontool}<button type="button" class="plain row" onclick={() => { menu.hidePopover(); ontool(); }}><Icon name="tool" /><span><span class="kind">{strings.tools.choose}</span><span class="muted">{strings.tools.chooseHelp}</span></span></button>{/if}
</div>
<input bind:this={picker} type="file" multiple hidden onchange={() => { onfiles(picker.files ?? []); picker.value = ''; }} />

<style>
  .opener { justify-content: center; padding: 0; width: 32px; height: 32px; flex: none; }
  .menu[popover] { position-area: bottom span-right; position-try-fallbacks: top span-right; }
  .row { gap: 14px; padding: 7px 16px 7px 12px; }
  .row > span { display: grid; }
  .row > span .muted { font-size: 13px; }
</style>
