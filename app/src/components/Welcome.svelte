<script lang="ts">
  import { tick } from 'svelte';
  import type { App } from '../lib/app.svelte.ts';
  import type { Settings } from '../lib/backend/types.ts';
  import { memoryGb } from '../lib/format.ts';
  import { strings } from '../lib/strings.ts';
  import Choice from './Choice.svelte';
  import Colours from './Colours.svelte';
  import Mark from './Mark.svelte';
  import Suggest from './Suggest.svelte';

  /** The first start: a name and the look, a first model, how the app runs, and what may use the internet. Each choice counts at once, and nothing has to be chosen. */
  let { app }: { app: App } = $props();
  const text = strings.welcome;
  const s = $derived(app.settings!);
  const screens = ['look', 'model', 'runs', 'internet'] as const;
  let at = $state(0);
  const now = $derived(screens[at]!);
  let head = $state<HTMLElement>();
  async function go(to: number) {
    if (to >= screens.length) return finish();
    at = to;
    await tick();
    // The heading says to a screen reader that something new is there.
    head?.focus();
  }
  function finish() { app.screen = 'chat'; void app.change({ welcomed: true }); }

  let offline = $state(false);
  const pc = $derived(app.status ? text.pc(app.status.device ? text.card(app.status.device, memoryGb(app.status.memoryTotal)) : '', memoryGb(app.status.ramTotal)) : '');
</script>

{#snippet row(id: keyof Pick<Settings, 'apiStart' | 'tray' | 'startup' | 'toolsAsk' | 'updates'>)}
  <label class="line"><span><span class="what">{text.lines[id][0]}</span><span class="muted">{text.lines[id][1]}</span></span><input type="checkbox" role="switch" checked={s[id]} onchange={(e) => app.change({ [id]: e.currentTarget.checked })} /></label>
{/snippet}

<div class="welcome">
  <header><Mark size={28} /><span class="name">Lomodo</span><button type="button" class="plain" onclick={finish}>{text.skip}</button></header>
  <form class="scroll" onsubmit={(e) => { e.preventDefault(); void go(at + 1); }}>
    <div class="column">
      <h1 bind:this={head} tabindex="-1">{text.titles[now]}</h1>
      <p class="muted about">{now === 'model' ? pc : text.about[now]}</p>
      {#if now === 'look'}
        <label class="field" for="first-name">{text.first}</label>
        <!-- svelte-ignore a11y_autofocus -->
        <input id="first-name" maxlength="40" autocomplete="off" spellcheck="false" autofocus placeholder={text.firstHint} value={s.userName === 'User' ? '' : s.userName} oninput={(e) => void app.change({ userName: e.currentTarget.value.trim().split(/\s+/)[0] || 'User' })} />
        <span class="field">{strings.settings.theme}</span>
        <Choice label={strings.settings.theme} options={['system', 'light', 'dark']} names={strings.settings.themes} value={s.theme} onpick={(theme) => app.change({ theme })} />
        <span class="field">{strings.settings.accent}</span>
        <Colours label={strings.settings.accent} value={s.accent} onpick={(accent) => app.change({ accent })} />
      {:else if now === 'model'}
        <Suggest {app} ids={['small', 'qwen', 'omni']} onoffline={() => (offline = true)} />
        <p class="muted small">{offline ? text.offline : text.later}</p>
      {:else if now === 'runs'}{@render row('apiStart')}{@render row('tray')}{@render row('startup')}
      {:else}{@render row('toolsAsk')}{@render row('updates')}<p class="muted small">{text.stays}</p>{/if}
      {#if app.problem}<p class="error" role="alert">{app.problem}</p>{/if}
      <div class="foot"><span class="muted">{text.step(at + 1, screens.length)}</span>{#if at}<button type="button" onclick={() => go(at - 1)}>{text.back}</button>{/if}<button class="primary">{at === screens.length - 1 ? text.start : text.next}</button></div>
    </div>
  </form>
</div>

<style>
  .welcome { height: 100%; display: flex; flex-direction: column; background: var(--surface); }
  header { flex: none; display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 16px 0 20px; }
  .name { flex: 1; font-size: 18px; font-weight: 700; }
  form { flex: 1; min-height: 0; display: flex; }
  .column { width: min(560px, 100%); margin: auto; padding: 24px 24px 72px; display: flex; flex-direction: column; align-items: flex-start; }
  h1 { font-size: 30px; font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; outline: none; }
  .about { margin: 8px 0 14px; font-size: 16px; }
  .field { margin: 18px 0 8px; font-size: 14px; color: var(--muted); }
  #first-name { width: min(320px, 100%); height: 38px; font-size: 16px; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 24px; width: 100%; min-height: 72px; padding: 12px 0; border-top: 1px solid var(--line); }
  .line > span { display: grid; gap: 2px; }
  .what { font-weight: 600; }
  .small { width: 100%; padding-top: 14px; border-top: 1px solid var(--line); font-size: 14px; }
  .error { margin-top: 12px; }
  .foot { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 32px; }
  .foot > span { flex: 1; font-size: 14px; }
  .foot button { min-width: 92px; min-height: 38px; }
</style>
