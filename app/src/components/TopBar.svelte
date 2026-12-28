<script lang="ts">
  import type { App, Screen } from '../lib/app.svelte.ts';
  import { clock, memoryGb } from '../lib/format.ts';
  import { identity } from '../lib/identity.ts';
  import { strings } from '../lib/strings.ts';
  import Icon from './Icon.svelte';

  let { app }: { app: App } = $props();
  const text = strings.memory;
  const screens: Screen[] = ['chat', 'talk', 'transcribe', 'embeddings', 'decisions', 'models', 'downloads', 'api', 'settings'];
  const status = $derived(app.status);
  const label = $derived(
    status?.state === 'loading' ? text.loading(app.model?.name ?? '') : status?.state === 'failed' ? text.failed : (app.model?.name ?? text.choose),
  );
  let menu: HTMLElement;

  function pick(id: string) {
    menu.hidePopover();
    app.load(id);
  }
</script>

<header>
  <img src="/icon.svg" alt={identity.name} width="26" height="26" />
  <nav aria-label={strings.nav.label}>
    {#each screens as screen}
      <button aria-current={app.screen === screen ? 'page' : undefined} onclick={() => (app.screen = screen)}>{screen === 'downloads' && app.running ? strings.running(app.running) : screen === 'talk' && app.talking && app.screen !== 'talk' ? strings.talk.going(clock(app.call!.seconds)) : strings.nav[screen]}</button>
    {/each}
  </nav>
  <button class="model" popovertarget="model-menu">
    <span class="name" role="status">{label}</span>
    <Icon name="down" />
  </button>
  <div id="model-menu" popover aria-label={text.menu} bind:this={menu}>
    <ul data-content>
      {#each app.models as model (model.id)}
        <li class={{ on: model.id === status?.modelId }}>
          <span class="name">{model.name}</span>
          {#if model.id === status?.modelId}<button onclick={() => app.unload()}>{text.unload}</button>
          {:else}<button class="primary" disabled={status?.state === 'loading'} onclick={() => pick(model.id)}>{text.load}</button>{/if}
        </li>
      {:else}<li class="muted">{text.empty}</li>{/each}
    </ul>
    {#if status?.memoryTotal}
      <div class="memory">
        <span id="memory">{text.used}</span>
        <span class="amount">{text.of(memoryGb(status.memoryUsed), memoryGb(status.memoryTotal))}</span>
        <progress aria-labelledby="memory" max={status.memoryTotal} value={status.memoryUsed}></progress>
      </div>
    {/if}
    <button class="plain find" onclick={() => { menu.hidePopover(); app.screen = 'models'; }}>{text.find}</button>
  </div>
</header>

<style>
  header { display: flex; align-items: stretch; gap: 10px; height: 46px; padding: 0 10px 0 14px; background: var(--bar); color: var(--on-bar); }
  img { align-self: center; border-radius: 5px; box-shadow: 0 0 0 1px var(--bar-hover); }
  nav { display: flex; gap: 2px; padding-top: 8px; }
  nav button { border: 0; border-radius: 5px 5px 0 0; padding: 0 16px; color: var(--on-bar-soft); transition: none; }
  nav button:hover:not(:disabled) { background: var(--bar-hover); color: var(--on-bar); }
  nav button[aria-current], nav button[aria-current]:hover:not(:disabled) { background: var(--surface); color: var(--text); font-weight: 650; }
  header > :focus-visible, nav :focus-visible { outline-color: var(--spill); outline-offset: -3px; }
  .model { margin: 7px 0 7px auto; border-color: var(--on-bar-soft); display: flex; align-items: center; gap: 12px; min-width: 0; max-width: 340px; padding: 0 10px 0 14px; }
  .model:hover:not(:disabled), .model:active:not(:disabled) { background: var(--bar-hover); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .model .name { font-weight: 600; }
  [popover] {
    position: fixed; inset: 46px 10px auto auto; margin: 0; padding: 8px; width: min(360px, calc(100vw - 20px)); background: var(--surface); color: var(--text);
    border: 1px solid var(--line-strong); border-radius: 0 0 6px 6px; box-shadow: 0 8px 20px rgb(0 0 0 / 0.18);
  }
  ul { list-style: none; margin: 0; padding: 0; max-height: 50vh; overflow-y: auto; }
  li { display: flex; align-items: center; gap: 12px; min-height: 44px; padding: 5px 6px 5px 12px; border-radius: 5px; }
  li.on { background: var(--selected); }
  .memory { display: grid; grid-template-columns: 1fr auto; gap: 6px; padding: 14px 12px 12px; }
  .amount { font-variant-numeric: tabular-nums; }
  .memory progress { grid-column: 1 / -1; width: 100%; }
  .find { width: 100%; text-align: left; padding-left: 12px; }
  @media (max-width: 760px) { header { gap: 8px; padding: 0 6px; } img { display: none; } nav { gap: 0; } nav button { padding: 0 5px; } .model { max-width: 150px; gap: 4px; padding: 0 8px; } }
</style>
