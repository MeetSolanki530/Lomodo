<script lang="ts">
  import type { App } from '../../lib/app.svelte.ts';
  import { colour } from '../../lib/code.ts';
  import { type Language, example, languages } from '../../lib/examples.ts';
  import type { Request } from '../../lib/playground.svelte.ts';
  import { strings } from '../../lib/strings.ts';
  import CopyButton from '../CopyButton.svelte';
  import Icon from '../Icon.svelte';

  /** The settings and the conversation as a program. */
  let { app, request, language = $bindable(), onclose }: { app: App; request: Request | null; language: Language; onclose: () => void } = $props();
  const text = strings.api;
  const code = (key: string) => (request ? example(language, request.id, app.status?.address ?? '', key, '', request.body) : '');
  const packages: Partial<Record<Request['id'], string>> = { messages: 'anthropic', decide: 'typesafe-sdk' };
  const maker = $derived(packages[request?.id ?? 'chat'] ?? 'openai');
  const install = $derived(language === 'Python' ? `pip install ${maker}` : language === 'JavaScript' ? `npm install ${{ openai: 'openai', anthropic: '@anthropic-ai/sdk', 'typesafe-sdk': '@typesafe-ai/sdk' }[maker]}` : '');
</script>

<aside aria-label={text.example}>
  <div class="top">
    <span class="segments" role="radiogroup" aria-label={text.language}>{#each languages as option}<button class="plain" role="radio" aria-checked={language === option} data-content onclick={() => (language = option)}>{option}</button>{/each}</span>
    <span class="end">{#if request}<CopyButton label={text.example} value={code(app.settings!.key)} />{/if}<button class="plain icon" aria-label={text.play.closeCode} title={text.play.closeCode} onclick={onclose}><Icon name="close" /></button></span>
  </div>
  <div class="scroll body">
    {#if request}
      <pre data-content>{@html colour(code('YOUR_API_KEY'), { Python: 'python', JavaScript: 'javascript', curl: 'bash' }[language])}</pre>
      <p class="muted">{text.withKey}</p>
      {#if install}<p><code data-content>{install}</code></p>{/if}
    {:else}<p class="muted">{text.broken}</p>{/if}
  </div>
</aside>

<style>
  aside { flex: none; width: clamp(340px, 33%, 480px); min-height: 0; display: flex; flex-direction: column; background: var(--ground); border-left: 1px solid var(--line); }
  .top { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 48px; padding: 0 10px 0 16px; border-bottom: 1px solid var(--line); }
  .end { display: flex; gap: 2px; }
  .body { flex: 1; padding: 16px 18px 24px; }
  pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  p { margin-top: 16px; font-size: 13px; }
  @media (max-width: 1000px) { aside { position: absolute; z-index: 2; inset: 0 0 0 auto; width: min(440px, 100%); box-shadow: var(--shadow); } }
</style>
