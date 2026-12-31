<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { colour } from '../lib/code.ts';
  import { type Body, type Language, type Shown, example, languages } from '../lib/examples.ts';
  import { strings } from '../lib/strings.ts';
  import CopyButton from './CopyButton.svelte';
  import Install from './Install.svelte';

  /** What a tool does, as a program that does the same through the API. */
  let { app, id, body }: { app: App; id: Shown; body: Body } = $props();
  let language = $state<Language>('Python');
  const code = (key: string) => example(language, id, app.status?.address ?? '', key, '', body);
</script>

<div class="top"><span class="segments" role="radiogroup" aria-label={strings.tool.language}>{#each languages as one}<button type="button" class="plain" role="radio" aria-checked={language === one} data-content onclick={() => (language = one)}>{one}</button>{/each}</span>
  <CopyButton label={strings.api.example} value={code(app.settings?.key ?? '')} /></div>
<Install code={code('')} {language} />
<pre data-content>{@html colour(code('YOUR_API_KEY'), { Python: 'python', JavaScript: 'javascript', curl: 'bash' }[language])}</pre>
<p class="muted">{strings.tool.withKey}</p>

<style>
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  pre { margin: 0; padding: 14px 16px; background: var(--code); border: 1px solid var(--line); border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.6; }
  p { margin-top: 10px; font-size: 13px; }
</style>
