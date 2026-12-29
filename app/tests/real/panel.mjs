// Clicks through the live test of the API page with a real model, with every kind of request and every switch.
// node tests/real/panel.mjs <model id> [address] [part of an endpoint name]
import { chromium } from '@playwright/test';

const [id, app = 'http://127.0.0.1:41734', only = ''] = process.argv.slice(2);
const call = async (name, ...args) => {
  const body = await (await fetch(`${app}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })).json();
  if (body.error) throw new Error(body.error.message);
  return body.result;
};
let bad = 0;
const browser = await chromium.launch({ channel: 'msedge' });
try {
  await call('load', id);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(app);
  await page.getByRole('navigation').getByRole('button', { name: 'API', exact: true }).click();
  await page.getByRole('tab', { name: 'Full API list' }).click();
  const result = page.locator('.result');
  const send = page.getByRole('button', { name: 'Send', exact: true });

  async function run(name, wanted, streamed, thinks) {
    await send.click();
    await page.getByRole('button', { name: 'Stop', exact: true }).waitFor({ timeout: 3000 }).catch(() => {});
    // The text must grow on the page, not only arrive in several events.
    const sizes = new Set();
    const end = Date.now() + 180_000;
    while (await send.count() === 0 && Date.now() < end) { sizes.add(await result.locator('.read').allInnerTexts().then((t) => t.join('').length).catch(() => 0)); await page.waitForTimeout(40); }
    const head = (await result.locator('h3').innerText({ timeout: 2000 }).catch(() => 'no answer')).replace(/\s+/g, ' ');
    const parts = await result.locator('.read').allInnerTexts();
    const thought = await result.locator('.read.muted').count() > 0;
    const answer = parts.slice(thought ? 1 : 0).join(' | ');
    const problems = [
      !/Answer: 200/.test(head) && 'status', !wanted(answer) && 'answer', streamed && !/first words after/.test(head) && 'not streamed',
      streamed && thinks && sizes.size < 3 && `did not grow (${sizes.size})`, thinks !== undefined && thought !== thinks && (thinks ? 'no thinking shown' : 'thinks although off'),
    ].filter(Boolean);
    if (problems.length) bad++;
    console.log(problems.length ? 'FAIL' : 'ok  ', name, '|', head, '|', answer.replace(/\s+/g, ' ').slice(0, 110), problems.join(', '));
    if (problems.length) console.log('     ', (await result.innerText()).slice(0, 600));
  }
  const json = (text) => { try { const { day, bring } = JSON.parse(text); return /thursday/i.test(day) && /ray/i.test(bring); } catch { return false; } };
  const wanted = { 'Plain text': (t) => /yeast|proof|rise|rose|ferment/i.test(t), 'JSON by schema': json, 'Tool call': (t) => /track_parcel\(.*2218.*\)/is.test(t), Picture: (t) => /blue/i.test(t),
    'Typed question': (t) => /egg|onion|bread|toast/i.test(t), 'Spoken question': (t) => t.trim().length > 3 };

  for (const endpoint of ['Chat with a model', 'Ask, and keep the answer', 'Chat in the Anthropic form', 'Read a text aloud', 'Write down a recording', 'Talk with a model live'].filter((e) => e.includes(only))) {
    const row = page.getByRole('button', { name: new RegExp(`${endpoint}$`) });
    await row.click();
    if (await send.isDisabled()) { console.log('--  ', endpoint, 'needs another model'); continue; }
    const test = page.getByLabel('Test', { exact: true });
    const kinds = await test.count() ? await test.locator('option').allInnerTexts() : [''];
    const [stream, think] = [page.getByLabel('Stream', { exact: true }), page.getByLabel('Thinking', { exact: true })];
    const [streams, thinks] = [await stream.count() ? [false, true] : [undefined], await think.count() ? [false, true] : [undefined]];
    for (const kind of kinds) {
      if (kind) await test.selectOption(kind);
      for (const s of streams) for (const t of thinks) {
        if (s !== undefined) await stream.setChecked(s);
        if (t !== undefined) await think.setChecked(t);
        const voice = endpoint === 'Talk with a model live';
        // Text to speech answers with sound only.
        await run([endpoint, kind, s ? 'stream' : '', t ? 'think' : ''].filter(Boolean).join(', '), endpoint === 'Read a text aloud' ? () => true : wanted[kind] ?? ((x) => x.length > 5), s || voice, t);
        if (voice || endpoint === 'Read a text aloud') {
          const seconds = await page.evaluate(async () => { const a = document.querySelector('.result audio'); if (!a) return 0; const c = new AudioContext(); return (await c.decodeAudioData(await (await fetch(a.src)).arrayBuffer())).duration; });
          if (!(seconds > 0.4)) bad++;
          console.log(seconds > 0.4 ? 'ok  ' : 'FAIL', `  sound of ${seconds.toFixed(1)} s`);
        }
      }
    }
    await page.screenshot({ path: `shots/panel-${endpoint.replace(/ /g, '-')}.png`, fullPage: true });
  }
} finally {
  await browser.close();
  await call('unload').catch(() => {});
}
console.log(bad ? `${bad} wrong` : 'all right');
process.exitCode = bad ? 1 : 0;
