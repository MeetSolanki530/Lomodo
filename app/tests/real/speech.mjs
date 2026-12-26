// Speech in every language of the model's page, with and without naming the language, through the public API:
// node tests/real/speech.mjs <model id> [app address]
import { writeFileSync } from 'node:fs';
const [id, url = 'http://127.0.0.1:5173'] = process.argv.slice(2);
const call = async (name, ...args) => (await (await fetch(`${url}/app/call/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(args) })).json()).result;
const TEXT = {
  en: 'The weather is lovely today, so we are going to the park.', ar: 'الطقس جميل اليوم، لذلك سنذهب إلى الحديقة.', da: 'Vejret er dejligt i dag, så vi går i parken.', de: 'Das Wetter ist heute schön, deshalb gehen wir in den Park.',
  el: 'Ο καιρός είναι υπέροχος σήμερα, οπότε πάμε στο πάρκο.', fi: 'Sää on tänään ihana, joten menemme puistoon.', fr: "Il fait beau aujourd'hui, alors nous allons au parc.", he: 'מזג האוויר נפלא היום, אז אנחנו הולכים לפארק.',
  it: 'Oggi il tempo è bellissimo, quindi andiamo al parco.', ja: '今日は天気がいいので、公園に行きます。', ko: '오늘은 날씨가 좋아서 공원에 갑니다.', nl: 'Het weer is vandaag prachtig, dus we gaan naar het park.',
  pl: 'Dzisiaj jest piękna pogoda, więc idziemy do parku.', pt: 'O tempo está lindo hoje, então vamos ao parque.', es: 'Hoy hace muy buen tiempo, así que vamos al parque.', sv: 'Vädret är härligt idag, så vi går till parken.',
  tr: 'Bugün hava çok güzel, bu yüzden parka gidiyoruz.', zh: '今天天气很好，所以我们去公园。',
};
const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
/** 100 is the same text, letter by letter. */
function same(a, b) {
  [a, b] = [plain(a), plain(b)];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return Math.max(0, Math.round(100 * (1 - row[b.length] / Math.max(a.length, b.length))));
}
await call('load', id);
const { port, key } = await call('settings');
const api = `http://127.0.0.1:${port}/v1`, headers = { Authorization: `Bearer ${key}` };
const rows = {};
try {
  for (const [lang, input] of Object.entries(TEXT)) {
    rows[lang] = {};
    for (const [name, extra] of [['unnamed', { voice: 'female' }], ['female', { voice: 'female', lang }], ['male', { voice: 'male', lang }]]) {
      const r = await fetch(`${api}/audio/speech`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ input, seed: 1, ...extra }) });
      if (!r.ok) { rows[lang][name] = (await r.text()).slice(0, 120); continue; }
      const wav = Buffer.from(await r.arrayBuffer());
      writeFileSync(`tests/real/results/listen-${lang}-${name}.wav`, wav);
      const form = new FormData(); form.append('model', id); form.append('language', lang); form.append('file', new Blob([wav], { type: 'audio/wav' }), 'a.wav');
      const heard = (await (await fetch(`${api}/audio/transcriptions`, { method: 'POST', headers, body: form })).json()).text ?? '';
      rows[lang][name] = { same: same(input, heard), seconds: +((wav.length - 44) / wav.readUInt32LE(28)).toFixed(1), heard };
    }
    const cell = (n) => typeof rows[lang][n] === 'string' ? rows[lang][n] : `${rows[lang][n].same}%`.padStart(4);
    console.log(lang, 'unnamed', cell('unnamed'), '| named: female', cell('female'), 'male', cell('male'), '|', rows[lang].female.heard ?? '');
  }
} finally { await call('unload'); }
writeFileSync('tests/real/results/speech.json', JSON.stringify(rows, null, 2));
