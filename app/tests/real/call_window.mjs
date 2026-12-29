// The small window of a call over other programs, in the real window: node tests/real/call_window.mjs <folder of the app> <question.wav>
// Set APP_HOME to a test folder with a model that hears, and MODEL to a part of its name. It opens an empty window of its own for a moment, as the other program.
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

if (!process.env.APP_HOME) throw new Error('Set APP_HOME to a test folder first.');
const [folder, question] = process.argv.slice(2);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let bad = 0;
const check = (name, ok, more = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, more); };
const until = async (what, seconds = 10) => { for (let i = 0; i < seconds * 5; i++) { const got = await what(); if (got) return got; await wait(200); } return null; };
const app = spawn(join(folder, 'Lomodo.exe'), { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9334' }, stdio: 'ignore' });
/** Windows of the app: title, place, whether on top of all others. And which program is in front. */
const windows = () => JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', `
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class W { delegate bool E(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(E e, IntPtr l); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [StructLayout(LayoutKind.Sequential)] public struct R { public int l,t,r,b; } [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
public static List<string> Of(uint p) { var all = new List<string>(); EnumWindows((h,l)=>{ uint q; GetWindowThreadProcessId(h,out q); if(q==p && IsWindowVisible(h)){ var s=new StringBuilder(99); GetWindowText(h,s,99); R r; GetWindowRect(h,out r); all.Add(s+"|"+(r.r-r.l)+"|"+(r.b-r.t)+"|"+r.l+"|"+r.t+"|"+((GetWindowLong(h,-20)&8)!=0)); } return true; }, IntPtr.Zero); return all; }
public static uint Front() { uint q; GetWindowThreadProcessId(GetForegroundWindow(), out q); return q; } }
'@
ConvertTo-Json @{ all=@([W]::Of(${app.pid})); front=[W]::Front() }`], { encoding: 'utf8' }));
/** An empty window that comes to the front. Windows only lets a program do that after a key. */
const other = () => spawn('powershell', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'Another program'; $f.Width = 700; $f.Height = 400; $f.Add_Shown({ (New-Object -ComObject WScript.Shell).SendKeys('%'); $f.TopMost = $true; $f.Activate(); $f.TopMost = $false }); [void]$f.ShowDialog()"], { stdio: 'ignore' });
let program;
try {
  const browser = await until(() => chromium.connectOverCDP('http://127.0.0.1:9334').catch(() => null), 30);
  const pages = () => browser.contexts().flatMap((c) => c.pages());
  const page = await until(() => pages().find((p) => p.url().startsWith('http://127.0.0.1') && !p.url().includes('call-window')), 20);
  page.on('pageerror', (e) => check('no error on the page', false, e.message));
  const button = (name) => page.getByRole('button', { name, exact: true });
  const small = () => pages().find((p) => p.url().includes('/call-window'));
  await page.evaluate(() => {
    const context = new AudioContext();
    const out = context.createMediaStreamDestination();
    navigator.mediaDevices.getUserMedia = async () => out.stream.clone();
    window.speak = async (text) => { await context.resume(); const part = context.createBufferSource(); part.buffer = await context.decodeAudioData(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer); part.connect(out); part.start(); };
  });
  await page.getByRole('navigation').getByRole('button', { name: 'Talk', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^Load .*${process.env.MODEL ?? ''}`, 'i') }).first().click();
  await button('Start call').click({ timeout: 90_000 });
  await page.getByRole('heading', { name: 'Listening', exact: true }).waitFor({ timeout: 40_000 });
  await wait(900);
  check('no small window while the app is in front', !small());
  program = other();
  const far = await until(small);
  check('opens over another program', Boolean(far));
  await wait(700);
  const now = windows();
  const [, width, height, left, top, topmost] = (now.all.find((w) => / call\|/.test(w)) ?? '').split('|');
  check('stays on top', topmost === 'True', `${width} x ${height} at ${left}, ${top}`);
  check('does not take the keyboard away', now.front !== app.pid);
  await page.evaluate((text) => window.speak(text), readFileSync(question).toString('base64'));
  check('shows the answer while the app is hidden', Boolean(await until(async () => (await far.locator('.line').innerText()).length > 12 && (await far.locator('.line').innerText()), 25)), await far.locator('.line').innerText());
  await far.screenshot({ path: 'shots/call-window.png' });
  await far.getByRole('button', { name: 'Mute' }).click();
  check('its buttons work', Boolean(await until(() => button('Unmute').count())));
  check('and it stays open', Boolean(small()));
  await far.getByRole('button', { name: 'Back to the call' }).click();
  check('goes away when the app comes back', Boolean(await until(() => !small())));
  program.kill();
  program = other();
  check('comes again', Boolean(await until(small)));
  await small().getByRole('button', { name: 'Hang up' }).click();
  check('goes away with the call', Boolean(await until(() => !small())));
  check('the call is kept', Boolean(await until(() => page.getByRole('region', { name: 'Calls' }).count())));
  await browser.close();
} catch (error) { check('ran to the end', false, error.message); } finally { program?.kill(); app.kill(); }
console.log(bad ? `\n${bad} failed` : '\nall right');
process.exit(bad ? 1 : 0);
