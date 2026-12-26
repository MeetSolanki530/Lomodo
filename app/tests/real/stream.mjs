// Watches the page while the real model answers: node tests/real/stream.mjs [app address]
import { chromium } from '@playwright/test';
const url = process.argv[2] ?? 'http://127.0.0.1:5173';
const call = async (name, ...args) => (await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json()).result;
const before = (await call('chats')).map((c) => c.id);
await call('unload');
const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage({ viewport: { width: 1180, height: 740 } });
try {
  await page.goto(url);
  await page.getByRole('button', { name: /^Load / }).first().click();
  await page.getByRole('heading', { name: /is ready$/ }).waitFor({ timeout: 90_000 });
  await page.evaluate(() => {
    window.seen = []; window.slow = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) window.slow = Math.max(window.slow, e.duration); }).observe({ type: 'longtask' });
    let last = '';
    const look = () => {
      const body = document.querySelector('.answer > .body');
      const text = body?.innerText ?? '';
      if (text !== last) {
        last = text;
        const plain = body.cloneNode(true);
        plain.querySelectorAll('pre, code').forEach((e) => e.remove());
        const box = body.closest('[role=log]');
        let scroll = box; while (scroll && scroll.scrollHeight <= scroll.clientHeight + 1) scroll = scroll.parentElement;
        window.seen.push({ t: performance.now(), length: text.length, tags: [...new Set([...body.querySelectorAll('h1,h2,h3,h4,strong,li,table,pre')].map((e) => e.tagName))], raw: plain.textContent.match(/\*\*\S*|^\s*\|.*|```|\|\s*:?-{2,}|^#{1,4} .*/m)?.[0] ?? '', bottom: scroll ? Math.round(scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight) : 0 });
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.getByLabel('Message').fill('Explain how to make tea. Use a heading, a numbered list with bold words, a table of three teas with their water temperature, and a short Python code block that prints a timer.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'shots/stream-middle.png' });
  await page.getByRole('button', { name: 'Try again', exact: true }).waitFor({ timeout: 60_000 });
  await page.screenshot({ path: 'shots/stream-end.png' });
  const { seen, slow } = await page.evaluate(() => ({ seen: window.seen, slow: window.slow }));
  const gaps = seen.slice(1).map((s, i) => s.t - seen[i].t);
  const first = (tag) => seen.find((s) => s.tags.includes(tag));
  console.log(JSON.stringify({
    updatesOnScreen: seen.length, seconds: +((seen.at(-1).t - seen[0].t) / 1000).toFixed(1), charactersAtFirst: seen[0].length, charactersAtEnd: seen.at(-1).length,
    longestPauseMs: Math.round(Math.max(...gaps)), usualPauseMs: Math.round(gaps.sort((a, b) => a - b)[gaps.length >> 1]), longestFreezeMs: Math.round(slow),
    formattedWhileWriting: Object.fromEntries(['H1', 'H2', 'H3', 'STRONG', 'LI', 'TABLE', 'PRE'].map((t) => [t, first(t) ? `${Math.round((100 * first(t).length) / seen.at(-1).length)}% written` : 'not used'])),
    updatesShowingRawMarks: seen.filter((s) => s.raw).length, examples: [...new Set(seen.filter((s) => s.raw).map((s) => s.raw))].slice(0, 8), rawAtEnd: seen.at(-1).raw, farthestFromBottom: Math.max(...seen.map((s) => s.bottom)),
  }, null, 1));
} finally {
  await browser.close();
  await call('unload');
  for (const chat of await call('chats')) if (!before.includes(chat.id)) await call('removeChat', chat.id);
}
