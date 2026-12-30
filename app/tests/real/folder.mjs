// Tests two things that only the installed app has: the window of Windows that asks for a folder, and the logo when it closes.
// Set APP_HOME to a test folder. node tests/real/folder.mjs [folder of the app] [folder for pictures]
import { chromium } from '@playwright/test';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (!process.env.APP_HOME) throw new Error('Set APP_HOME to a test folder first.');
const folder = process.argv[2] ?? join(process.env.LOCALAPPDATA, 'Lomodo');
const pictures = process.argv[3];
const env = { ...process.env, APP_PAGE_KEY: 'test-key', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9334' };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let bad = 0;
const check = (name, ok, detail = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, detail); };

const place = mkdtempSync(join(tmpdir(), 'skill-'));
const skill = join(place, 'Größe & more');
mkdirSync(join(skill, 'refs'), { recursive: true });
writeFileSync(join(skill, 'SKILL.md'), '---\nname: boat-check\ndescription: Checks boats before a trip.\n---\nLook at the oil.');
writeFileSync(join(skill, 'refs', 'oil.txt'), '15W-40');

const app = spawn(join(folder, 'Lomodo.exe'), { env, stdio: 'ignore' });
const ended = new Promise((r) => app.once('exit', r));
/** Talks to the window by messages, so the keyboard and mouse of the person stay free. */
const command = (work, args) => ['powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.Text; using System.Drawing; using System.Runtime.InteropServices;
public static class W {
  delegate bool Each(IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Each e, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr w);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr w);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr w, uint m, IntPtr a, string t);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint m, IntPtr a, IntPtr b);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Rectangle r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr w, IntPtr dc, uint f);
  static string Class(IntPtr w) { var s = new StringBuilder(99); GetClassName(w, s, 99); return s.ToString(); }
  static string Text(IntPtr w) { var s = new StringBuilder(99); GetWindowText(w, s, 99); return s.ToString(); }
  static IntPtr Find(uint id, bool dialog) { var f = IntPtr.Zero; EnumWindows((w, l) => { uint p; GetWindowThreadProcessId(w, out p); if (p == id && IsWindowVisible(w) && (dialog ? Class(w) == "#32770" : Text(w) == "Lomodo" && Class(w) != "#32770")) f = w; return true; }, IntPtr.Zero); return f; }
  public static string Asks(uint id) { var d = Find(id, true); return d == IntPtr.Zero ? "" : Text(d) + "|" + (IsWindowEnabled(Find(id, false)) ? "free" : "held"); }
  public static void Answer(uint id, string path) { var d = Find(id, true); if (path != "") EnumChildWindows(d, (w, l) => { if (Class(w) == "Edit" && GetDlgCtrlID(w) == 1152) SendMessage(w, 0xC, IntPtr.Zero, path); return true; }, IntPtr.Zero); PostMessage(d, 0x111, (IntPtr)(path == "" ? 2 : 1), IntPtr.Zero); }
  public static void Close(uint id) { PostMessage(Find(id, false), 0x10, IntPtr.Zero, IntPtr.Zero); }
  public static void Picture(uint id, string file) { var d = Find(id, true); Rectangle r; GetWindowRect(d, out r); using (var b = new Bitmap(r.Width - r.X, r.Height - r.Y)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(d, dc, 2); g.ReleaseHdc(dc); } b.Save(file); } }
}
'@; ${work}`], { encoding: 'utf8', env: { ...process.env, ...Object.fromEntries(args.map((a, i) => [`ARG${i}`, String(a)])) } }];
const windows = (work, ...args) => execFileSync(...command(work, args)).trim();
const asks = () => windows('[W]::Asks($env:ARG0)', app.pid);
const until = async (work, seconds = 20) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(150)) { const found = await Promise.resolve().then(work).catch(() => false); if (found) return found; } return false; };

try {
  const page = await until(async () => (await chromium.connectOverCDP('http://127.0.0.1:9334')).contexts()[0]?.pages().find((p) => p.url().startsWith('http://127.0.0.1')));
  if (!page) throw new Error('The window did not open.');
  await until(() => page.evaluate(() => !document.querySelector('.opening')));
  await page.evaluate(() => { history.pushState(null, '', '/skills'); dispatchEvent(new PopStateEvent('popstate')); });
  const add = page.getByRole('button', { name: 'Add a folder' });
  await add.click();
  const asked = await until(asks);
  check('Windows asks for the folder, and the app waits', asked && String(asked).endsWith('held'), asked);
  await wait(700);
  if (pictures) windows('[W]::Picture($env:ARG0, $env:ARG1)', app.pid, join(pictures, 'folder.png'));
  windows('[W]::Answer($env:ARG0, "")', app.pid);
  check('Cancel changes nothing', await until(() => !asks()) && !(await page.getByRole('dialog').count()) && !(await page.getByRole('alert').count()));
  await add.click();
  await until(asks);
  await wait(700);
  // Windows may still be filling its window. What comes too early is ignored there, so it is said again.
  let tries = 0;
  await until(async () => { tries++; windows('[W]::Answer($env:ARG0, $env:ARG1)', app.pid, skill); await wait(500); return !asks(); });
  console.log('     answered after', tries);
  const box = page.getByRole('dialog', { name: 'Add this skill?' });
  check('the skill is looked at, without another question', await until(async () => (await box.count()) && (await box.innerText()).includes('boat-check')), (await page.getByRole('alert').allInnerTexts()).join());
  if (pictures) await page.screenshot({ path: join(pictures, 'folder-found.png') });
  await page.keyboard.press('Escape');

  // Closing. The page writes down what the logo does, because the window is gone afterwards.
  await page.evaluate(() => addEventListener('lomodo-closing', () => setTimeout(() => document.title = `leaving ${!!document.querySelector('.opening.closing .ground')}`, 60)));
  const settings = await fetch('http://127.0.0.1:41734/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-lomodo-page': 'test-key' }, body: '[]' }).then((r) => r.json());
  const calm = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const titled = page.waitForFunction(() => document.title.startsWith('leaving') && document.title, null, { polling: 20 }).then((t) => t.jsonValue(), (e) => e.message);
  let gone = 0;
  page.once('close', () => (gone = Date.now()));
  const seen = page.evaluate(() => new Promise((r) => addEventListener('lomodo-closing', () => r(Date.now())))).catch(() => 0);
  // Without waiting for it, because the page tells the time in between.
  void promisify(execFile)(...command('[W]::Close($env:ARG0)', [app.pid]));
  if (calm) check('Windows shows no movement, so it closes at once', await until(() => gone));
  else {
    const began = await seen;
    check('the logo is there while the window closes', (await titled) === 'leaving true', await titled);
    check('the window is gone soon after', began && await until(() => gone) && gone - began < 1500, `${gone - began} ms`);
  }
  const stays = settings.result.tray;
  check(stays ? 'the app stays next to the clock' : 'the app ends', stays ? app.exitCode === null : await Promise.race([ended.then(() => true), wait(8000).then(() => false)]));
} finally {
  if (app.exitCode === null) try { execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' }); } catch { /* already gone */ }
  await Promise.race([ended, wait(8000)]);
  if (app.exitCode === null) app.kill();
  rmSync(place, { recursive: true, force: true });
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
