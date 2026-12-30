// Awkward files, read in a real browser: node tests/real/hard_files.mjs <address of the dev server>
import { createHash } from 'node:crypto';
import { chromium } from '@playwright/test';
import { writeZip } from '../../src/lib/zip.ts';
const address = process.argv[2]; const enc = (t) => new TextEncoder().encode(t);
const browser = await chromium.launch({ channel: 'msedge' }); const page = await browser.newPage(); const maker = await browser.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(address);
const pdf = async (html) => { await maker.setContent(html); return maker.pdf({ format: 'A4' }); };
const w = (body) => `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:v"><w:body>${body}</w:body></w:document>`;
const p = (t) => `<w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const word = (xml) => Buffer.from(writeZip([{ path: 'word/document.xml', data: enc(xml) }]));
/** The old RC4 protection of PDF, with a password that nobody knows. */
function locked() {
  const pad = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex');
  const md5 = (...b) => createHash('md5').update(Buffer.concat(b)).digest();
  const rc4 = (key, data) => { const s = Array.from({ length: 256 }, (_, i) => i); for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; [s[i], s[j]] = [s[j], s[i]]; } let a = 0, b = 0; return Buffer.from(data.map((v) => { a = (a + 1) & 255; b = (b + s[a]) & 255; [s[a], s[b]] = [s[b], s[a]]; return v ^ s[(s[a] + s[b]) & 255]; })); };
  const pass = Buffer.concat([Buffer.from('secret'), pad]).subarray(0, 32); const id = Buffer.alloc(16, 7);
  const o = rc4(md5(pass).subarray(0, 5), pass); const perm = Buffer.alloc(4); perm.writeInt32LE(-4); const key = md5(pass, o, perm, id).subarray(0, 5); const u = rc4(key, pad);
  const parts = ['%PDF-1.4\n']; const at = []; const add = (t) => { at.push(Buffer.concat(parts.map((x) => Buffer.from(x, 'latin1'))).length); parts.push(t); };
  add('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n'); add('2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'); add('3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\n');
  add(`4 0 obj<</Filter/Standard/V 1/R 2/O<${o.toString('hex')}>/U<${u.toString('hex')}>/P -4>>endobj\n`);
  const start = Buffer.concat(parts.map((x) => Buffer.from(x, 'latin1'))).length;
  parts.push(`xref\n0 5\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 5/Root 1 0 R/Encrypt 4 0 R/ID[<${id.toString('hex')}><${id.toString('hex')}>]>>\nstartxref\n${start}\n%%EOF`);
  return Buffer.from(parts.join(''), 'latin1');
}
const long = Array.from({ length: 300 }, (_, i) => `<h2 style="break-before:page">Clause ${i + 1}</h2><p>Tenant no. ${i + 1} pays ${100 + i * 7} euros on day ${(i % 28) + 1}.</p>`).join('');
const has = (...all) => (r) => !r.error && all.every((x) => (x instanceof RegExp ? x.test(r.text) : r.text.includes(x)));
const fails = (x) => (r) => Boolean(r.error) && x.test(r.error);
const cases = [
  ['300 pages.pdf', await pdf(long), (r) => has('Clause 1', 'Tenant no. 300 pays 2193 euros')(r) && r.ms < 15000],
  ['two columns.pdf', await pdf('<div style="columns:2;font-size:30px">' + 'The left column speaks of tides and moons. '.repeat(20) + ' LEFTEND ' + 'The right column speaks of ropes. '.repeat(24) + ' RIGHTEND</div>'), (r) => has('LEFTEND', 'RIGHTEND')(r) && r.text.indexOf('LEFTEND') < r.text.indexOf('RIGHTEND')],
  ['many scripts.pdf', await pdf('<p>Žluťoučký kůň</p><p>Ελληνικά κείμενο</p><p>Договор аренды</p><p>契約書 二〇二六年</p><p>ﬁnal oﬃce — “quoted” €1 234,50</p>'), has('Žluťoučký kůň', 'Ελληνικά', 'Договор', /契約書/, /1\s?234,50/)],
  ['invoice table.pdf', await pdf('<table border=1><tr><th>Pos<th>Item<th>Net<tr><td>1<td>Bilge pump<td>89.90<tr><td>2<td>Hose 3 m<td>12.40<tr><td><td>Total<td>102.30</table>'), has('Bilge pump', '89.90', '102.30')],
  ['turned.pdf', await pdf('<p style="writing-mode:vertical-rl">Sideways warning</p><p style="transform:rotate(180deg)">Upside down note</p>'), has('Sideways warning', 'Upside down note')],
  ['locked.pdf', locked(), fails(/password/i)],
  ['cut in half.pdf', (await pdf('<p>Half</p>')).subarray(0, 4000), (r) => Boolean(r.error)],
  ['a web page.pdf', Buffer.from('<!doctype html><p>404 not found'), (r) => Boolean(r.error)],
  ['picture.txt', Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'), fails(/could not be read/)],
  ['Kontoauszug März “final” (2) 🙂.csv', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Datum;Betrag\r\n03.03.2026;-1.234,56 €\r\n', 'utf16le')]), has('03.03.2026;-1.234,56 €')],
  ['old till.csv', Buffer.from([0x50, 0x72, 0x65, 0x69, 0x73, 0x3b, 0x31, 0x32, 0x80, 0x20, 0x96, 0x20, 0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]), has('Preis;12€ – Müller')],
  ['one line.json', Buffer.from(JSON.stringify({ rows: Array.from({ length: 60000 }, (_, i) => ({ i, v: i * 3 })) })), (r) => has('"i":59999')(r) && r.ms < 3000],
  ['windows log.log', Buffer.from(Array.from({ length: 50000 }, (_, i) => `2026-12-30 10:${i % 60} \u001b[31mERROR\u001b[0m pump ${i}`).join('\r\n')), (r) => has('pump 49999')(r) && !r.text.includes('[31m') && !r.text.includes('\r')],
  ['5 MB and more.txt', Buffer.alloc(5_000_001, 65), fails(/larger than 5 MB/)],
  ['only marks.md', Buffer.from('\ufeff \r\n\t\u0000'.replace('\u0000', '')), fails(/empty/)],
  ['letters after the end.txt', Buffer.concat([Buffer.alloc(9000, 65), Buffer.from([0]), Buffer.alloc(10, 66)]), has('AAAB')],
  ['contract.docx', word(w(`${p('Rent is ')}<w:p><w:ins><w:r><w:t>900</w:t></w:r></w:ins><w:del><w:r><w:delText>750</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> euros</w:t></w:r></w:p><w:tbl><w:tr><w:tc>${p('A1')}<w:tbl><w:tr><w:tc>${p('inner')}</w:tc></w:tr></w:tbl></w:tc><w:tc>${p('B1')}</w:tc></w:tr></w:tbl><w:p><w:hyperlink><w:r><w:t>linked words</w:t></w:r></w:hyperlink></w:p><w:p><w:r><mc:AlternateContent><mc:Choice><w:t>box once</w:t></mc:Choice><mc:Fallback><w:t>box twice</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p><w:sdt><w:sdtContent>${p('form field')}</w:sdtContent></w:sdt>`)), (r) => has('900 euros', 'inner', 'B1', 'linked words', 'box once', 'form field')(r) && !/750|box twice/.test(r.text)],
  ['bomb.docx', word(`<?xml version="1.0"?><!DOCTYPE a [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;"><!ENTITY h "&g;&g;&g;&g;&g;&g;&g;&g;&g;&g;">]>${w(p('&h;')).replace(/<\?xml[^>]*\?>/, '')}`), (r) => (Boolean(r.error) || r.text.length < 5e6) && r.ms < 5000],
  ['locked.docx', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]), fails(/password/)],
  ['sheet.docx', Buffer.from(writeZip([{ path: 'xl/workbook.xml', data: enc('<x/>') }])), fails(/could not be read/)],
  ['script.docx', word(w(p('&lt;script&gt;window.HACKED=1&lt;/script&gt; plain'))), has('plain')],
  ['no ending', Buffer.from('x'), fails(/not a kind of file/)], ['macro.xlsm', Buffer.from('PK'), fails(/not a kind of file/)], ['notes.txt.exe', Buffer.from('MZ'), fails(/not a kind of file/)],
];
let bad = 0;
for (const [name, data, good] of cases) {
  const r = await page.evaluate(async ([n, base]) => {
    const { readText } = await import('/src/lib/reading.ts'); const began = performance.now(); const raw = Uint8Array.from(atob(base), (c) => c.charCodeAt(0));
    try { const got = await readText(new File([raw], n)); return { text: got.text, tokens: got.tokens, ms: Math.round(performance.now() - began) }; } catch (e) { return { error: e.message, ms: Math.round(performance.now() - began) }; }
  }, [name, Buffer.from(data).toString('base64')]);
  const ok = good(r); if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'BAD ', name, `${r.ms} ms`, r.error ? `refused: ${r.error}` : `${r.tokens} tokens`, ok ? '' : JSON.stringify((r.text ?? '').slice(0, 300)));
}
if (await page.evaluate(() => window.HACKED)) { bad++; console.log('BAD  a script in a file ran'); }
if (errors.length) { bad++; console.log('BAD ', errors.slice(0, 3)); }
await browser.close(); console.log(bad ? `${bad} wrong` : 'all good');
