<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import type { SkillDraft } from '../lib/backend/types.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';
  import Sheet from './Sheet.svelte';

  /** What is in a skill from outside, before anything of it is kept. */
  let { app, draft, onclose }: { app: App; draft: SkillDraft; onclose: () => void } = $props();
  const text = strings.skills;
  const programs = $derived(draft.files.some((f) => f.program));
  async function add(on: boolean) { if (await app.attempt(() => app.backend.addSkill(draft.id, on))) { app.toasts.tell(strings.toasts.added(draft.name)); onclose(); } }
</script>

<Sheet title={text.look} close={text.close} width={640} {onclose}>
  <div>
    <h3 data-content>{draft.name}</h3><p data-content>{draft.description}</p>
    {#if draft.licence}<p class="muted">{text.licence(draft.licence)}</p>{/if}{#if draft.needs}<p class="muted">{text.needs(draft.needs)}</p>{/if}
    {#if draft.replaces}<p class="replaces">{text.replaces}</p>{/if}
  </div>
  <ul data-content>
    <li><Icon name="file" /><span>SKILL.md</span><span class="muted">{text.instructions(draft.tokens)}</span></li>
    {#each draft.files as file (file.path)}<li class={{ program: file.program }}><Icon name={file.program ? 'console' : 'file'} /><span>{file.path}</span><span class="muted">{file.program ? `${text.program}, ` : ''}{text.size(file.bytes)}</span></li>{/each}
  </ul>
  {#if programs}<div class="warn"><h3>{text.programs}</h3><p>{text.programsHelp}</p></div>{/if}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (to read it with the keys) -->
  <pre class="scroll" tabindex="0" aria-label={text.text}>{draft.text}</pre>
  {#snippet foot()}<button type="button" onclick={onclose}>{text.cancel}</button><button type="button" onclick={() => add(false)}>{text.addOff}</button><button type="button" class="primary" onclick={() => add(true)}>{text.addOn}</button>{/snippet}
</Sheet>

<style>
  h3 { margin: 0; font-size: 15px; font-weight: 650; }
  p { font-size: 14px; overflow-wrap: anywhere; }
  p.muted, .replaces { font-size: 13px; margin-top: 4px; }
  ul { list-style: none; margin: 0; padding: 0; max-height: 200px; overflow-y: auto; border: 1px solid var(--line); border-radius: 4px; }
  li { display: flex; align-items: center; gap: 10px; min-height: 38px; padding: 4px 12px; }
  li + li { border-top: 1px solid var(--line); }
  li > :global(svg) { flex: none; }
  li span:first-of-type { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  li .muted { font-size: 13px; }
  .program > :global(svg) { color: var(--spill-text); }
  .warn { padding: 12px 14px; border: 1px solid var(--spill); border-radius: 4px; }
  .warn p { margin-top: 2px; font-size: 13px; }
  pre { max-height: 240px; margin: 0; padding: 12px 14px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
</style>
