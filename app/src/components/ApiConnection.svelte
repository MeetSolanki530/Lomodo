<script lang="ts">
  import type { App } from '../lib/app.svelte.ts';
  import { strings } from '../lib/strings.ts';
  import CopyButton from './CopyButton.svelte';
  import Icon from './Icon.svelte';

  /** What another app needs first: the address and the key. The rest is one click away. */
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

  async function generate() {
    asking = false;
    await app.attempt(async () => app.change({ key: await app.backend.newKey() }));
  }
</script>

<header>
  <div class="field address"><label for="address">{text.address}</label><span class="box"><input id="address" readonly value={`${address}/v1`} /><CopyButton label={text.address} value={`${address}/v1`} /></span></div>
  <div class="field key"><label for="key">{text.key}</label><span class="box">
    <input id="key" readonly type={show ? 'text' : 'password'} value={s.key} />
    <button class="plain icon" aria-label={show ? text.hide : text.show} title={show ? text.hide : text.show} onclick={() => (show = !show)}><Icon name={show ? 'hidden' : 'eye'} /></button>
    <CopyButton label={text.key} value={s.key} />
  </span></div>
  <button class="plain opener" popovertarget="connection">{text.connection}<Icon name="down" /></button>
  <div id="connection" class="menu" popover aria-label={text.connection} ontoggle={() => (asking = false)}>
    <label for="port">{text.port}</label>
    <div><input id="port" inputmode="numeric" value={s.port} aria-invalid={portError} aria-describedby="port-error" onchange={(e) => port(e.currentTarget.value)} />
      {#if portError}<span id="port-error" class="error">{text.portError}</span>{/if}</div>
    <span>{text.network}</span>
    <label><input type="checkbox" checked={s.network} onchange={(e) => app.change({ network: e.currentTarget.checked })} />{text.networkYes}</label>
    <label for="anthropic">{text.anthropic}</label>
    <span class="box"><input id="anthropic" readonly value={address} /><CopyButton label={text.anthropic} value={address} /></span>
    <label for="serve">{text.serve}</label>
    <span class="box"><input id="serve" readonly value={command} /><CopyButton label={text.serve} value={command} /></span>
    <span>{text.renew}</span>
    {#if asking}<div class="ask"><p>{text.sure}</p><button class="danger" onclick={generate}>{text.yes}</button><button onclick={() => (asking = false)}>{text.keep}</button></div>
    {:else}<div><button onclick={() => (asking = true)}>{text.generate}</button></div>{/if}
  </div>
</header>

<style>
  header { flex: none; display: flex; align-items: center; gap: 10px 24px; min-height: 56px; padding: 10px 16px; border-bottom: 1px solid var(--line); }
  .field { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .field label { flex: none; color: var(--muted); }
  .address { flex: 0 1 330px; }
  .key { flex: 0 1 420px; }
  /* The field and its buttons are one thing. */
  .box { flex: 1; display: flex; align-items: center; min-width: 0; height: 32px; background: var(--ground); border: 1px solid var(--line); border-radius: 4px; }
  .box input { flex: 1; width: 0; min-width: 0; height: 30px !important; border: 0 !important; background: none !important; font-family: var(--mono); font-size: 13px; }
  .box :global(button) { flex: none; border: 0; min-height: 0; height: 30px; }
  header > .opener { margin-left: auto; flex: none; }
  .menu[popover] { width: min(520px, calc(100vw - 20px)); padding: 16px; user-select: auto; }
  .menu:popover-open { display: grid; grid-template-columns: 172px minmax(0, 1fr); align-items: center; gap: 14px 16px; }
  .menu > :nth-child(odd) { color: var(--muted); }
  #port { width: 84px; font-family: var(--mono); font-size: 13px; }
  .error { display: block; margin-top: 4px; font-size: 13px; }
  .ask { display: flex; flex-wrap: wrap; gap: 8px; }
  .ask p { width: 100%; }
  @media (max-width: 1000px) { .field label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } header { gap: 10px; } }
</style>
