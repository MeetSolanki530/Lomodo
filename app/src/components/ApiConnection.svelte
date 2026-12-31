<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import CopyButton from './CopyButton.svelte';
  import Icon from './Icon.svelte';

  /** What another app needs first, always in sight: the address and the key. The rest is one click away. */
  let { app }: { app: App } = $props();
  const text = strings.api;
  const s = $derived(app.settings!);
  const address = $derived(app.status?.address ?? '');
  const command = $derived(app.model ? `lomodo serve ${app.model.short}` : 'lomodo serve');
  let show = $state(false);
  let asking = $state(false);
  let portError = $state(false);

  function port(value: string) {
    const number = Number(value);
    portError = !Number.isInteger(number) || number < 1024 || number > 65535;
    if (!portError) app.change({ port: number });
  }

  /** Nothing can answer yet, and nothing will load by itself. */
  const waits = $derived(!app.usable && !(app.settings?.autoLoad && app.models.length));

  async function generate() {
    asking = false;
    let key = '';
    if (!(await app.attempt(async () => { key = await app.backend.newKey(); }))) return;
    await app.change({ key });
    if (app.settings?.key === key) app.toasts.tell(strings.toasts.newKey);
  }
</script>

<div class="first">
  <label for="serves">{text.server}</label>
  <span class="switch"><input id="serves" type="checkbox" role="switch" checked={!app.status?.paused} onchange={(e) => app.attempt(() => app.backend.pauseApi(!e.currentTarget.checked))} /><span class="muted">{app.status?.paused ? text.switchOff : waits ? text.waits : text.on}</span></span>
  <label for="address">{text.address}</label>
  <span class="box"><input id="address" readonly value={`${address}/v1`} /><CopyButton label={text.address} value={`${address}/v1`} /></span>
  <label for="key">{text.key}</label>
  <span class="box">
    <input id="key" readonly type={show ? 'text' : 'password'} value={s.key} />
    <button class="plain icon" aria-label={show ? text.hide : text.show} title={show ? text.hide : text.show} onclick={() => (show = !show)}><Icon name={show ? 'hidden' : 'eye'} /></button>
    <CopyButton label={text.key} value={s.key} />
  </span>
  <button class="plain opener" popovertarget="connection">{text.connection}<Icon name="down" /></button>
</div>
<div id="connection" class="menu" popover aria-label={text.connection} ontoggle={() => (asking = false)}>
  <label for="anthropic">{text.anthropic}</label>
  <span class="box"><input id="anthropic" readonly value={address} /><CopyButton label={text.anthropic} value={address} /></span>
  <span>{text.renew}</span>
  {#if asking}<div class="ask"><p>{text.sure}</p><button class="danger" onclick={generate}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></div>
  {:else}<div><button onclick={() => (asking = true)}>{text.generate}</button></div>{/if}
  <label for="port">{text.port}</label>
  <div><input id="port" inputmode="numeric" value={s.port} aria-invalid={portError} aria-describedby="port-error" onchange={(e) => port(e.currentTarget.value)} />
    {#if portError}<span id="port-error" class="error">{text.portError}</span>{/if}</div>
  <span>{text.network}</span>
  <label><input type="checkbox" checked={s.network} onchange={(e) => app.change({ network: e.currentTarget.checked })} />{text.networkYes}</label>
  <label for="serve">{text.serve}</label>
  <span class="box"><input id="serve" readonly value={command} /><CopyButton label={text.serve} value={command} /></span>
</div>

<style>
  /* The field and its buttons are one thing. */
  .box { flex: 1; display: flex; align-items: center; min-width: 0; height: 32px; background: var(--ground); border: 1px solid var(--line); border-radius: 4px; }
  .box input { flex: 1; width: 0; min-width: 0; height: 30px !important; border: 0 !important; background: none !important; font-family: var(--mono); font-size: 13px; }
  .box :global(button) { flex: none; border: 0; min-height: 0; height: 30px; }
  .first { flex: none; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 6px 8px; padding: 10px 10px 4px 14px; border-bottom: 1px solid var(--line); }
  .switch { display: flex; align-items: center; gap: 10px; min-height: 28px; font-size: 13px; }
  .first label { font-size: 13px; color: var(--muted); }
  .first .box { height: 30px; }
  .first .box input { padding: 0 0 0 8px; font-size: 12px; letter-spacing: -0.2px; }
  .first .box :global(button) { width: 28px; padding: 0; }
  .first .opener { grid-column: 1 / -1; justify-self: start; min-height: 26px; margin-left: -10px; font-size: 13px; color: var(--muted); }
  .menu[popover] { position-area: bottom span-right; margin: 6px 0; width: min(520px, calc(100vw - 20px)); padding: 16px; user-select: auto; }
  .menu:popover-open { display: grid; grid-template-columns: 172px minmax(0, 1fr); align-items: center; gap: 14px 16px; }
  .menu > :nth-child(odd) { color: var(--muted); }
  #port { width: 84px; font-family: var(--mono); font-size: 13px; }
  .error { display: block; margin-top: 4px; font-size: 13px; }
  .ask { display: flex; flex-wrap: wrap; gap: 8px; }
  .ask p { width: 100%; }
</style>
