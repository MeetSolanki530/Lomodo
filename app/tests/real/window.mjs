// Drives the window of the installed app with the real model: node tests/real/window.mjs [folder of the app]
// Set APP_HOME to a test folder with a model, so your own chats stay as they are.
// With several models there, set MODEL to a part of the name of the one to use, such as Omni.
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';

if (!process.env.APP_HOME) throw new Error('Set APP_HOME to a test folder first.');
const folder = process.argv[2] ?? join(process.env.LOCALAPPDATA, 'Lomodo');
const exe = join(folder, 'Lomodo.exe');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ours = () => JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command',
  `ConvertTo-Json @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${folder}\\*' -or $_.ExecutablePath -like '${process.env.APP_HOME}\\*' } | Select-Object ProcessId,Name,@{n='mb';e={[int]($_.WorkingSetSize/1MB)}})`], { encoding: 'utf8' }) || '[]');
const start = () => spawn(exe, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333' }, stdio: 'ignore' });
const result = {};
const check = (name, value) => { result[name] = value; console.log(name, JSON.stringify(value)); };

async function connect() {
  for (let left = 60; left; left--) {
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null);
    const page = browser?.contexts()[0]?.pages().find((p) => p.url().startsWith('http://127.0.0.1'));
    if (page) return { browser, page };
    await browser?.close();
    await wait(250);
  }
  throw new Error('The window did not open.');
}

let began = Date.now();
let app = start();
try {
  let { page } = await connect();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const load = page.getByRole('button', { name: new RegExp(`^Load .*${process.env.MODEL ?? ''}`, 'i') }).first();
  await load.waitFor();
  check('openSeconds', (Date.now() - began) / 1000);
  check('address', page.url());
  check('maximised', execFileSync('powershell', ['-NoProfile', '-Command',
    `Add-Type -Name W -Namespace U -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsZoomed(System.IntPtr h);'; [U.W]::IsZoomed((Get-Process -Id ${app.pid}).MainWindowHandle)`], { encoding: 'utf8' }).trim() === 'True');
  check('idle', ours());
  began = Date.now();
  await load.click();
  await page.getByRole('heading', { name: /is ready$/ }).waitFor({ timeout: 90_000 });
  check('loadSeconds', (Date.now() - began) / 1000);
  const ask = async (text) => {
    await page.getByLabel('Message').fill(text);
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Try again', exact: true }).waitFor({ timeout: 90_000 });
    return page.getByRole('log').locator('.answer').last();
  };
  const maths = await ask('Solve step by step with LaTeX formulas: what is 2/3 of 12, and what are the solutions of x^2 = 16?');
  check('maths', { text: (await maths.locator('> .body').innerText()).slice(0, 400), formulas: await maths.locator('math').count(), raw: /\\frac|\\\(|\\\[|\$\$/.test(await maths.locator('> .body').innerText()) });
  await page.screenshot({ path: 'shots/window-maths.png' });
  const settings = await page.evaluate(() => fetch('/app/call/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' }).then((r) => r.json()));
  const api = await fetch(`http://127.0.0.1:${settings.result.port}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.result.key}` }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Reply with the word ready.' }] }) });
  check('api', [api.status, (await api.json()).choices?.[0]?.message?.content]);
  await page.getByRole('button', { name: 'Read aloud' }).last().click();
  await page.getByRole('button', { name: 'Stop reading' }).waitFor({ timeout: 10_000 });
  await wait(3000);
  await page.getByRole('button', { name: 'Stop reading' }).click();
  // An address of another site must not replace the app. Mail and web links are not clicked here, because they would open your browser.
  await page.evaluate(() => { location.href = 'file:///C:/Windows/win.ini'; }).catch(() => {});
  await wait(500);
  check('staysHome', page.url());
  const second = start();
  check('secondStartEnds', await Promise.race([new Promise((r) => second.once('exit', () => r(true))), wait(5000).then(() => false)]));
  check('running', ours());
  check('errors', errors);
  // A polite close, as with the X button.
  execFileSync('taskkill', ['/PID', String(app.pid)], { stdio: 'ignore' });
  await Promise.race([new Promise((r) => app.once('exit', r)), wait(8000)]);
  await wait(500);
  check('leftAfterClose', ours());

  app = start();
  ({ page } = await connect());
  await page.getByRole('button', { name: new RegExp(`^Load .*${process.env.MODEL ?? ''}`, 'i') }).first().click();
  check('chatKept', await page.getByRole('button', { name: /^Solve step/ }).count() > 0);
  // Asked from the service, so it also works when someone clicks in the window meanwhile.
  await page.waitForFunction(async () => {
    const reader = (await fetch('/app/events')).body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    return first.includes('"state":"running"');
  }, undefined, { timeout: 60_000, polling: 500 });
  check('beforeCrash', ours().map((p) => p.Name));
  execFileSync('taskkill', ['/PID', String(app.pid), '/F'], { stdio: 'ignore' });
  await wait(1500);
  check('leftAfterCrash', ours());
} finally {
  if (app.exitCode === null) app.kill();
}
process.exit(0);
