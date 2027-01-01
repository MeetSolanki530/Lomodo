<script lang="ts">
  import { onMount } from 'svelte';
  import CallPop from './components/call/CallPop.svelte';
  import DownloadBox from './components/DownloadBox.svelte';
  import LoadBox from './components/LoadBox.svelte';
  import Icon from './components/Icon.svelte';
  import Opening from './components/Opening.svelte';
  import Sidebar from './components/Sidebar.svelte';
  import StatusBar from './components/StatusBar.svelte';
  import PlayTabs from './components/PlayTabs.svelte';
  import Progress from './components/Progress.svelte';
  import UpdateBox from './components/UpdateBox.svelte';
  import Welcome from './components/Welcome.svelte';
  import Tip from './components/Tip.svelte';
  import Toasts from './components/Toasts.svelte';
  import { App, PARTS, inPlay } from './lib/app.svelte.ts';
  import { createBackend } from './lib/backend/index.ts';
  import { corner } from './lib/corner.ts';
  import { shareCall } from './lib/call/window.svelte.ts';
  import RightClick from './components/RightClick.svelte';
  import { dress, paint } from './lib/accent.ts';
  import { identity } from './lib/identity.ts';
  import { isBrowserKey } from './lib/keys.ts';
  import { capOn } from './lib/season/days.ts';
  import { wears } from './lib/season/now.svelte.ts';
  import { strings } from './lib/strings.ts';
  import ApiScreen from './screens/ApiScreen.svelte';
  import ChatScreen from './screens/ChatScreen.svelte';
  import DecisionsScreen from './screens/DecisionsScreen.svelte';
  import DownloadsScreen from './screens/DownloadsScreen.svelte';
  import LibraryScreen from './screens/LibraryScreen.svelte';
  import HistoryScreen from './screens/HistoryScreen.svelte';
  import ModelsScreen from './screens/ModelsScreen.svelte';
  import EmbeddingsScreen from './screens/EmbeddingsScreen.svelte';
  import TranscribeScreen from './screens/TranscribeScreen.svelte';
  import SpeechScreen from './screens/SpeechScreen.svelte';
  import ImagesScreen from './screens/ImagesScreen.svelte';
  import TalkScreen from './screens/TalkScreen.svelte';
  import SettingsScreen from './screens/SettingsScreen.svelte';
  import ProjectScreen from './screens/ProjectScreen.svelte';
  import CharactersScreen from './screens/CharactersScreen.svelte';
  import SkillsScreen from './screens/SkillsScreen.svelte';

  const screens = ['chat', 'talk', 'downloads', 'history', 'models', 'characters', 'agents', 'tools', 'skills', 'transcribe', 'speech', 'images', 'embeddings', 'decisions', 'library', 'tasks', 'api', 'settings'] as const;
  const app = new App(createBackend());
  /** The logo comes together once for each window, and never for somebody who wants no movement. */
  let opening = $state(!sessionStorage.getItem('opened') && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  sessionStorage.setItem('opened', 'yes');
  /** The window says so before it closes. It asks Windows itself whether movement is wanted. */
  let closing = $state(false);
  // Each screen has its own address, so reload, Back and Forward work.
  const fromAddress = () => {
    const [, project] = /^\/project\/([\w-]+)$/.exec(location.pathname) ?? [];
    if (project) app.projectId = project;
    app.part = PARTS.find((name) => location.pathname === `/settings/${name}`) ?? '';
    app.screen = project ? 'project' : screens.find((name) => location.pathname.split('/')[1] === name) ?? 'chat';
  };
  fromAddress();
  $effect(() => {
    const path = app.screen === 'chat' ? '/' : app.screen === 'project' ? `/project/${app.projectId}` : app.screen === 'settings' && app.part ? `/settings/${app.part}` : `/${app.screen}`;
    if (location.pathname !== path) history.pushState(null, '', path);
  });
  onMount(() => {
    app.start();
    const leave = () => (closing = true);
    addEventListener('lomodo-closing', leave);
    return () => { removeEventListener('lomodo-closing', leave); app.close(); };
  });

  $effect(() => {
    const choice = app.settings?.theme ?? 'system';
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const theme = choice === 'system' ? (dark.matches ? 'dark' : 'light') : choice;
      document.documentElement.dataset.theme = theme;
      // For the small window of a call.
      localStorage.setItem('theme', theme);
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  });

  /** The app may stay open over the first or the last day of a season. */
  let today = $state(new Date());
  $effect(() => { const hour = setInterval(() => (today = new Date()), 30 * 60_000); return () => clearInterval(hour); });
  $effect.pre(() => { wears.cap = app.settings !== null && capOn(app.settings.season, today); });
  $effect(() => { if (app.settings) paint(app.settings.accent, app.settings.tint, app.settings.iconAccent); });
  $effect(() => { if (app.settings) dress(app.settings); });

  /** In the finished app only. While it is developed, a reload is needed. */
  function noBrowser(event: KeyboardEvent) { if (import.meta.env.PROD && isBrowserKey(event)) event.preventDefault(); }
  function shortcut(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.shiftKey) return;
    const screen = screens[Number(event.key) - 1];
    if (screen) app.screen = screen;
    else if (event.key === 'n') app.openChat(null);
    else return;
    event.preventDefault();
  }
  // Characters have their own page. Whoever goes to the Chat page from there finds a new chat.
  $effect(() => { if (app.screen === 'chat' && app.character) void app.openChat(null); });
  /** A call has the whole window for itself. On every other page it goes on in small. */
  const calling = $derived(app.talking && app.screen === 'talk');
  let before = $state<typeof app.screen>('chat');
  $effect(() => { if (app.screen !== 'talk') before = app.screen; });
  // The same small call over other programs: the app has a window for it, a browser its picture in picture.
  $effect(() => {
    if (!app.talking) return;
    const call = app.call!;
    const own = '__TAURI_INTERNALS__' in window;
    const theme = document.documentElement.dataset.theme;
    const show = () => { app.screen = 'talk'; window.focus(); void app.backend.callWindow('show').catch(() => {}); };
    const end = shareCall(call, show);
    if (own) void app.backend.callWindow('on').catch(() => {});
    const pictures = (window as unknown as { documentPictureInPicture?: { requestWindow(size: { width: number; height: number }): Promise<Window>; window: Window | null } }).documentPictureInPicture;
    if (!own && pictures) {
      const open = async () => {
        const small = await pictures.requestWindow({ width: 372, height: 262 });
        small.document.body.style.margin = '0';
        const frame = small.document.createElement('iframe');
        frame.src = `${location.origin}/call-window?theme=${theme}`;
        frame.style.cssText = 'display:block;width:100vw;height:100vh;border:0';
        small.document.body.append(frame);
      };
      // The browser asks for it when another tab is opened during a call.
      try { navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => void open().catch(() => {})); } catch { /* Older browsers. */ }
    }
    const close = () => pictures?.window?.close();
    const seen = () => { if (document.visibilityState === 'visible') close(); };
    document.addEventListener('visibilitychange', seen);
    return () => {
      document.removeEventListener('visibilitychange', seen);
      close();
      end();
      if (own) void app.backend.callWindow('off').catch(() => {});
      try { navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, null); } catch { /* Older browsers. */ }
    };
  });
  /** A new version that was not put aside yet. Settings shows it by itself, and a call is not disturbed. */
  const news = strings.settings.updates;
  let seen = $state(localStorage.getItem('update-seen') ?? '');
  const fresh = $derived(app.screen !== 'settings' && !calling && app.update.state === 'found' && app.update.version !== seen ? app.update.version! : '');
  /** On its way, or ready to install. */
  const coming = $derived(app.screen !== 'settings' && !app.talking && (['downloading', 'verifying'].includes(app.update.state) || (app.update.state === 'ready' && `${app.update.version} ready` !== seen)));
  /** The cards of downloads as one short line each. Remembered on this PC. */
  let folded = $state(localStorage.getItem('cards') === 'small');
  function fold(now: boolean) { folded = now; localStorage.setItem('cards', now ? 'small' : 'large'); }
  const putAside = (what: string) => { seen = what; localStorage.setItem('update-seen', what); };
  function showUpdate() {
    app.show('settings/updates');
  }
</script>

<svelte:head><title>{identity.name}</title></svelte:head>
<svelte:window onkeydowncapture={noBrowser} onkeydown={shortcut} onpopstate={fromAddress} />
{#if closing}<Opening closing ready ondone={() => (closing = false)} />
{:else if opening}<Opening ready={app.settings !== null} ondone={() => (opening = false)} />{/if}

{#if app.settings && !app.settings.welcomed}<Welcome {app} />{:else}
<div class="frame">
 <div class="middle">
  {#if !calling}<Sidebar {app} />{/if}
  <div class="page">
  {#if inPlay(app.screen)}<PlayTabs {app} />{/if}
  {#if app.status?.setup}
    {const { state, done, total, error } = $derived(app.status.setup)}
    <div class={['notice', { error: state === 'failed' }]} role="status">
      <p>{state === 'failed' ? strings.engine.failed(error ?? '') : state === 'unpacking' ? strings.engine.unpacking : strings.engine.downloading}</p>
      {#if state === 'failed'}<button onclick={() => app.attempt(() => app.backend.setUpEngine())}>{strings.engine.again}</button>
      {:else if state === 'downloading'}<span class="amount">{strings.engine.amount(done, total)}</span><div class="slot"><Progress value={done} max={total} label={strings.engine.downloading} /></div>{/if}
    </div>
  {:else if fresh}
    <div class="notice" role="status"><p>{news.notice(fresh)}</p>
      <span><button onclick={showUpdate}>{news.show}</button><button class="plain icon" aria-label={strings.dismiss} onclick={() => putAside(fresh)}><Icon name="close" /></button></span>
    </div>
  {:else if app.status?.onlyCpu && app.model && app.ready}
    <div class="notice" role="status"><p>{strings.onlyCpu(app.model.name)}</p><button onclick={() => app.load(app.model!.id)}>{strings.reload}</button></div>
  {:else if app.status?.stale && app.model}
    <div class="notice"><p>{strings.stale}</p><button onclick={() => app.load(app.model!.id)}>{strings.reload}</button></div>
  {/if}
  <main aria-label={(app.screen === 'chat' && app.chat?.title) || strings.nav[app.screen]}>
    {#if app.screen === 'chat'}<ChatScreen {app} />
    {:else if app.screen === 'talk'}<TalkScreen {app} onback={() => (app.screen = before)} />
    {:else if app.screen === 'transcribe'}<TranscribeScreen {app} />
    {:else if app.screen === 'speech'}<SpeechScreen {app} />
    {:else if app.screen === 'images'}<ImagesScreen {app} />
    {:else if app.screen === 'library'}<LibraryScreen {app} />
    {:else if app.screen === 'tasks'}{#await import('./screens/TasksScreen.svelte') then { default: TasksScreen }}<TasksScreen {app} />{/await}
    {:else if app.screen === 'embeddings'}<EmbeddingsScreen {app} />
    {:else if app.screen === 'decisions'}<DecisionsScreen {app} />
    {:else if app.screen === 'agents'}{#await import('./screens/AgentsScreen.svelte') then { default: AgentsScreen }}<AgentsScreen {app} />{/await}
    {:else if app.screen === 'tools'}{#await import('./screens/ToolsScreen.svelte') then { default: ToolsScreen }}<ToolsScreen {app} />{/await}
    {:else if app.screen === 'models'}<ModelsScreen {app} />
    {:else if app.screen === 'skills'}<SkillsScreen {app} />
    {:else if app.screen === 'characters'}<CharactersScreen {app} />
    {:else if app.screen === 'project'}{#if app.project}{#key app.project.id}<ProjectScreen {app} project={app.project} />{/key}{:else}<ChatScreen {app} />{/if}
    {:else if app.screen === 'downloads'}<DownloadsScreen {app} />
    {:else if app.screen === 'history'}<HistoryScreen {app} />
    {:else if app.screen === 'api'}<ApiScreen {app} />
    {:else}<SettingsScreen {app} />{/if}
  </main>
  </div>
 </div>
 {#if !calling}<StatusBar {app} />{/if}
 {#if app.talking && !calling}<CallPop {app} />{/if}
 <div class="corner" {@attach corner}>
  <Toasts {app} />
  {#if !calling}<LoadBox {app} {folded} onfold={fold} />{/if}
  <!-- Both pages show it by themselves. -->
  {#if app.screen !== 'history' && app.screen !== 'downloads' && !calling}<DownloadBox {app} {folded} onfold={fold} />{/if}
  {#if coming}<UpdateBox {app} {folded} onfold={fold} onhide={() => putAside(`${app.update.version} ready`)} />{/if}
 </div>
</div>
{/if}
<Tip />
<RightClick />

<style>
  .frame { height: 100%; display: flex; flex-direction: column; }
  .middle { flex: 1; min-height: 0; display: flex; }
  .page { overflow: hidden; flex: 1; min-width: 0; display: flex; flex-direction: column; }
  main { flex: 1; min-height: 0; display: flex; }
  /* What happened and what is on its way. */
  .corner { position: fixed; z-index: 6; right: 16px; bottom: 44px; width: min(330px, calc(100vw - 32px)); display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; pointer-events: none; }
  .amount { margin-left: auto; font-variant-numeric: tabular-nums; }
  .notice button { color: var(--text); }
  .notice span:has(button) { display: flex; align-items: center; gap: 4px; }
  .notice .slot { width: 160px; }
  .notice { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 6px 20px; min-height: 44px; background: var(--ground); border-bottom: 1px solid var(--line); }
</style>
