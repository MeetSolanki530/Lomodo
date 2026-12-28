<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './components/Icon.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import StatusBar from './components/StatusBar.svelte';
  import { App } from './lib/app.svelte.ts';
  import { createBackend } from './lib/backend/index.ts';
  import { identity } from './lib/identity.ts';
  import { strings } from './lib/strings.ts';
  import ApiScreen from './screens/ApiScreen.svelte';
  import ChatScreen from './screens/ChatScreen.svelte';
  import DecisionsScreen from './screens/DecisionsScreen.svelte';
  import DownloadsScreen from './screens/DownloadsScreen.svelte';
  import ModelsScreen from './screens/ModelsScreen.svelte';
  import EmbeddingsScreen from './screens/EmbeddingsScreen.svelte';
  import TranscribeScreen from './screens/TranscribeScreen.svelte';
  import TalkScreen from './screens/TalkScreen.svelte';
  import SettingsScreen from './screens/SettingsScreen.svelte';

  const screens = ['chat', 'talk', 'transcribe', 'embeddings', 'decisions', 'models', 'downloads', 'api', 'settings'] as const;
  const app = new App(createBackend());
  // Each screen has its own address, so reload, Back and Forward work.
  const fromAddress = () => (app.screen = screens.find((name) => location.pathname === `/${name}`) ?? 'chat');
  fromAddress();
  $effect(() => {
    const path = app.screen === 'chat' ? '/' : `/${app.screen}`;
    if (location.pathname !== path) history.pushState(null, '', path);
  });
  onMount(() => {
    app.start();
    return () => app.close();
  });

  $effect(() => {
    const choice = app.settings?.theme ?? 'system';
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      (document.documentElement.dataset.theme = choice === 'system' ? (dark.matches ? 'dark' : 'light') : choice);
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  });

  function shortcut(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.shiftKey) return;
    const screen = screens[Number(event.key) - 1];
    if (screen) app.screen = screen;
    else if (event.key === 'n') app.openChat(null);
    else return;
    event.preventDefault();
  }
  const problem = $derived(app.problem || (app.status?.state === 'failed' ? app.status.error : ''));
</script>

<svelte:head><title>{identity.name}</title></svelte:head>
<svelte:window onkeydown={shortcut} onpopstate={fromAddress} />

<div class="frame">
 <div class="middle">
  <Sidebar {app} />
  <div class="page">
  {#if problem}
    <div class="notice error" role="alert">
      <p>{problem}</p>
      {#if app.problem}<button class="plain icon" aria-label={strings.dismiss} onclick={() => (app.problem = '')}><Icon name="close" /></button>{/if}
    </div>
  {:else if app.status?.setup}
    {const { state, done, total, error } = $derived(app.status.setup)}
    <div class={['notice', { error: state === 'failed' }]} role="status">
      <p>{state === 'failed' ? strings.engine.failed(error ?? '') : state === 'unpacking' ? strings.engine.unpacking : strings.engine.downloading}</p>
      {#if state === 'failed'}<button onclick={() => app.attempt(() => app.backend.setUpEngine())}>{strings.engine.again}</button>
      {:else if state === 'downloading'}<span class="amount">{strings.engine.amount(done, total)}</span><progress max={total} value={done} aria-label={strings.engine.downloading}></progress>{/if}
    </div>
  {:else if app.status?.stale && app.model}
    <div class="notice"><p>{strings.stale}</p><button onclick={() => app.load(app.model!.id)}>{strings.reload}</button></div>
  {/if}
  <main aria-label={strings.nav[app.screen]}>
    {#if app.screen === 'chat'}<ChatScreen {app} />
    {:else if app.screen === 'talk'}<TalkScreen {app} />
    {:else if app.screen === 'transcribe'}<TranscribeScreen {app} />
    {:else if app.screen === 'embeddings'}<EmbeddingsScreen {app} />
    {:else if app.screen === 'decisions'}<DecisionsScreen {app} />
    {:else if app.screen === 'models'}<ModelsScreen {app} />
    {:else if app.screen === 'downloads'}<DownloadsScreen {app} />
    {:else if app.screen === 'api'}<ApiScreen {app} />
    {:else}<SettingsScreen {app} />{/if}
  </main>
  </div>
 </div>
 <StatusBar {app} />
</div>

<style>
  .frame { height: 100%; display: flex; flex-direction: column; }
  .middle { flex: 1; min-height: 0; display: flex; }
  .page { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  main { flex: 1; min-height: 0; display: flex; }
  .amount { margin-left: auto; font-variant-numeric: tabular-nums; }
  .notice button { color: var(--text); }
  .notice progress { width: 160px; }
  .notice { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 6px 20px; min-height: 44px; background: var(--ground); border-bottom: 1px solid var(--line); }
</style>
