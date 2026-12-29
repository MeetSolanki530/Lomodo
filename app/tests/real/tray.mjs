// Tests the installed app: closing to the tray, opening again, "lomodo serve", and a window that joins it.
// Set APP_HOME to a test folder with a model. node tests/real/tray.mjs [folder of the app]
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';

const home = process.env.APP_HOME;
if (!home) throw new Error('Set APP_HOME to a test folder first.');
const folder = process.argv[2] ?? join(process.env.LOCALAPPDATA, 'Lomodo');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const env = { ...process.env, APP_PAGE_KEY: 'test-key', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9334' };
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const ours = () => ps(`@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${folder}\\*' -or $_.Name -eq 'llama-server.exe' -or ($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*${home}*') } | ForEach-Object Name | Sort-Object -Unique) -join ' '`);
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };
const call = (name, ...args) => fetch(`http://127.0.0.1:41734/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-lomodo-page': 'test-key' }, body: JSON.stringify(args) }).then((r) => r.json()).then((r) => r.result);
const until = async (work, seconds = 20) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) if (await Promise.resolve().then(work).catch(() => false)) return true; return false; };
const window = () => { const child = spawn(join(folder, 'Lomodo.exe'), { env, stdio: 'ignore' }); child.ended = new Promise((r) => child.once('exit', r)); return child; };
async function page() {
  let found;
  await until(async () => {
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9334');
    found = browser.contexts()[0]?.pages().find((p) => p.url().startsWith('http://127.0.0.1'));
    if (!found) await browser.close();
    return found;
  });
  if (!found) throw new Error('The window did not open.');
  return found;
}
/** What the X button sends, to the window with our title. The app has another, invisible window that Windows may take for the main one. */
const close = () => ps(`Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'; [void][W.U]::PostMessage([W.U]::FindWindow('Tauri Window', 'Lomodo'), 0x112, [IntPtr]0xF060, [IntPtr]::Zero)`);
/** Asks Windows itself where the icon next to the clock is. An answer means that it is there, also behind the small arrow. */
const icon = () => ps(`Add-Type -Name T -Namespace W -MemberDefinition '[StructLayout(LayoutKind.Sequential)] public struct Id { public int size; public IntPtr window; public uint id; public Guid guid; } [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("shell32.dll")] public static extern int Shell_NotifyIconGetRect(ref Id i, out Guid r); public static bool Has(uint pid) { IntPtr h = IntPtr.Zero; while ((h = FindWindowEx(IntPtr.Zero, h, "tray_icon_app", null)) != IntPtr.Zero) { uint owner; GetWindowThreadProcessId(h, out owner); if (owner != pid) continue; for (uint n = 0; n < 20; n++) { Id i = new Id(); i.size = Marshal.SizeOf(typeof(Id)); i.window = h; i.id = n; Guid r; if (Shell_NotifyIconGetRect(ref i, out r) == 0) return true; } } return false; }'; [W.T]::Has(${app.pid})`) === 'True';
let api;
const answers = () => fetch(`http://127.0.0.1:${api.port}/v1/models`, { headers: { Authorization: `Bearer ${api.key}` } }).then((r) => r.ok);

let app = window();
let serve;
try {
  await page();
  api = await call('settings');
  await call('saveSettings', { ...api, tray: false });
  await wait(300);
  check('the icon is there with the setting off too', await until(() => icon()));
  await call('saveSettings', { ...api, tray: true });
  check('the icon appears with the setting on', await until(icon));
  const [model] = await fetch('http://127.0.0.1:41734/app/events', { headers: { 'x-lomodo-page': 'test-key' } }).then(async (r) => {
    const reader = r.body.getReader(); let text = '';
    while (!/"type":"models".*\n\n/.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    return JSON.parse(text.split('\n').find((l) => l.includes('"type":"models"')).slice(6)).models;
  });
  close();
  check('without a model: the window closes', await until(() => !ours().includes('msedgewebview2')), ours());
  check('without a model: icon and API stay', icon() && await answers() && !ours().includes('llama-server'));
  await window().ended;
  check('without a model: opens again', await (await page()).getByRole('navigation').isVisible());
  await call('load', model.id);
  await wait(500);
  close();
  check('the window closes and frees its memory', await until(() => !ours().includes('msedgewebview2')), ours());
  check('the API goes on without a window', await answers());
  for (let i = 1; i <= 3; i++) {
    const second = window();
    await second.ended;
    const began = Date.now();
    const p = await page();
    check(`opens again (${i})`, await p.getByRole('navigation').isVisible(), `${Date.now() - began} ms`);
    if (i < 3) { close(); await until(() => !ours().includes('msedgewebview2')); }
  }
  check('still the same program', app.exitCode === null);
  await call('saveSettings', { ...api, tray: false });
  await wait(300);
  close();
  check('with the setting off, closing ends everything', await until(() => ours() === ''), ours());

  serve = spawn(join(folder, 'service/cli/lomodo.exe'), ['serve', model.id], { env });
  let said = '';
  serve.stdout.on('data', (d) => (said += d)); serve.stderr.on('data', (d) => (said += d));
  check('lomodo serve', await until(() => said.includes('is ready'), 40), said.replaceAll('\n', ' | '));
  check('its API answers', await answers());
  app = window();
  const joined = await page();
  check('a window joins it', await until(() => joined.locator('form [popovertarget=chat-model-menu]').innerText().then((t) => t.trim() === model.name)), await joined.locator('form [popovertarget=chat-model-menu]').innerText());
  close();
  await app.ended;
  check('closing that window leaves it running', await answers());
  serve.kill();
  check('nothing is left after it ends', await until(() => ours() === ''), ours());
} finally {
  if (app.exitCode === null) app.kill();
  serve?.kill();
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
