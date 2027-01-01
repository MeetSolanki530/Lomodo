import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, type LookupFunction, isIP } from 'node:net';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import type { HttpTool, ToolResult } from '../../src/lib/backend/agents.ts';
import { tokensIn } from '../../src/lib/format.ts';
import { passagesOf } from '../../src/lib/tools.ts';

const LARGEST = 4 * 1024 * 1024;
const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) closed.addSubnet(net, bits);
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) closed.addSubnet(net, bits, 'ipv6');

/** This PC and the home network are not the web. */
export function isPrivate(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  return closed.check(mapped ?? address, isIP(mapped ?? address) === 6 ? 'ipv6' : 'ipv4') || /^::ffff:/i.test(address) && !mapped;
}
/** Checks the address that is really used, so a name cannot point somewhere else a moment later. */
const onlyPublic: LookupFunction = (host, options, done) => lookup(host, { ...options, all: true }, (error, found) => {
  if (error) return done(error, '', 4);
  const bad = found.find((f) => isPrivate(f.address));
  if (bad || !found.length) return done(new Error(`${host} is on this PC or in your own network, which this tool may not open.`), '', 4);
  if (options.all) return (done as unknown as (e: null, all: typeof found) => void)(null, found);
  done(null, found[0]!.address, found[0]!.family);
});

interface Got { status: number; type: string; body: Buffer; to?: string }
function get(url: URL, signal: AbortSignal): Promise<Got> {
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only addresses with http:// or https:// can be opened.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivate(host)) throw new Error(`${host} is on this PC or in your own network, which this tool may not open.`);
  return new Promise((resolve, reject) => {
    const ask = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      signal, lookup: onlyPublic, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; local-reader)', Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5', 'Accept-Encoding': 'gzip, deflate, br' },
    }, (answer) => {
      const status = answer.statusCode ?? 0;
      const { location } = answer.headers;
      if (status >= 300 && status < 400 && location) {
        answer.resume();
        // Nobody catches an error in here, and it would end the whole service.
        try { return resolve({ status, type: '', body: Buffer.alloc(0), to: new URL(location, url).href }); } catch { return reject(new Error('it leads to an address that isn’t one.')); }
      }
      const chunks: Buffer[] = [];
      let size = 0;
      answer.on('data', (chunk: Buffer) => { size += chunk.length; if (size > LARGEST) { answer.destroy(); reject(new Error('The page is too large.')); } else chunks.push(chunk); });
      answer.on('error', reject);
      answer.on('end', () => {
        try {
          const raw = Buffer.concat(chunks);
          const how = answer.headers['content-encoding'];
          const most = { maxOutputLength: LARGEST * 4 };
          resolve({ status, type: String(answer.headers['content-type'] ?? ''), body: how === 'gzip' ? gunzipSync(raw, most) : how === 'br' ? brotliDecompressSync(raw, most) : how === 'deflate' ? inflateSync(raw, most) : raw });
        } catch (error) { reject(error); }
      });
    });
    ask.once('error', reject);
    ask.end();
  });
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', euro: '€', pound: '£', deg: '°' };
const plainText = (value: string) => value.replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
  if (name[0] !== '#') return entities[name.toLowerCase()] ?? all;
  const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
/** A short piece of a page as one line of text. */
export const plain = (html: string) => plainText(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
/** The words of a page, with its title and headings, and links as [text](address). */
export function readable(given: string, base: string): string {
  // Data in the marks themselves can hold a >, which would end them too early, and marks of sources only disturb.
  const html = given.replace(/<([a-z][\w-]*)((?:\s+[\w:@.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*\/?>/gi, (tag, _, inner: string) => (/=\s*(?:"[^"]*>|'[^']*>)/.test(inner) ? tag.slice(0, -1).replaceAll('>', '') + '>' : tag))
    .replace(/<sup\b[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, '').replace(/<span class="mw-editsection">[\s\S]*?<\/span>\s*<\/span>/gi, '');
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  // Pages that a program draws, such as those of videos, say what they are about only here.
  const about = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag).filter((tag) => /(name|property)\s*=\s*["'](og:)?description["']/i.test(tag)).map((tag) => /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)).map((m) => m?.[1] ?? m?.[2] ?? '').sort((a, b) => b.length - a.length)[0] ?? '';
  const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1>/i.exec(html)?.[2] ?? html;
  const text = main
    .replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template|nav|footer|head|iframe|form)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi, (_, to: string, words: string) => {
      const plain = words.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      try { const url = new URL(to, base); return plain && /^https?:$/.test(url.protocol) ? ` [${plain}](${url.href}) ` : ` ${plain} `; } catch { return ` ${plain} `; }
    })
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n: string) => `\n\n${'#'.repeat(Number(n))} `).replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<(br|hr)\b[^>]*>|<\/?(p|div|tr|table|ul|ol|section|h[1-6]|blockquote|pre)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, '');
  const line = (value: string) => plainText(value).replace(/\s+/g, ' ').trim();
  return `${line(title)}\n\n${about ? `${line(about)}\n\n` : ''}${plainText(text).replace(/[ \t\r\f]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()}`.trim();
}

/** A page of YouTube is drawn by a program, so its words are only menus. What the video is stands in the data beside it. Null for any other page. */
export function videoOn(html: string, address: string): string | null {
  const { hostname, pathname } = new URL(address);
  if (!/(^|\.)(youtube\.com|youtu\.be)$/.test(hostname) || !(hostname.endsWith('youtu.be') || /^\/(watch|shorts|live)\b/.test(pathname))) return null;
  const find = (name: string) => { const found = new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`).exec(html)?.[1]; try { return found === undefined ? '' : String(JSON.parse(`"${found}"`)).trim(); } catch { return ''; } };
  const title = readable(html, address).split('\n')[0]!.replace(/ - YouTube$/, '');
  if (!title || title === 'YouTube') return null;
  const seconds = Number(find('lengthSeconds'));
  const day = find('publishDate').slice(0, 10);
  return [`Video on YouTube: ${title}`, `Channel: ${find('ownerChannelName') || 'not named'}`, seconds ? `Length: ${Math.floor(seconds / 60)} min ${seconds % 60} s` : '', day ? `Published: ${day}` : '', `Description by its maker: ${find('shortDescription') || 'none, so only the title tells what it is about'}`].filter(Boolean).join('\n');
}

/** What stands at an address, as it is sent, and where it was found in the end. */
export async function fetchText(address: string, signal: AbortSignal): Promise<{ text: string; type: string; url: URL }> {
  let url: URL;
  try { url = new URL(/^\w+:\/\//.test(address) ? address : `https://${address}`); } catch { throw new Error(`'${address}' isn’t an address.`); }
  const limit = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  for (let hops = 0; hops < 6; hops++) {
    const got = await get(url, limit).catch((error: Error) => { throw signal.aborted ? error : new Error(limit.aborted ? `${url.host} didn’t answer within 20 seconds.` : `${url.host} couldn’t be opened: ${error.message}`); });
    if (got.to) { url = new URL(got.to); continue; }
    if (got.status >= 400) throw new Error(`${url.host} answered with status ${got.status}.`);
    if (!/text|json|xml|^$/.test(got.type)) throw new Error(`This is no page to read (${got.type.split(';')[0]}).`);
    const charset = /charset=["']?([\w-]+)/i.exec(got.type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(got.body.toString('latin1', 0, 2048))?.[1] ?? 'utf-8';
    let text: string;
    try { text = new TextDecoder(charset).decode(got.body); } catch { text = got.body.toString('utf8'); }
    return { text, type: got.type, url };
  }
  throw new Error(`${url.host} sends the reader in circles.`);
}
/** What a model wants of a page: only entries of the last so many hours, and only what is about some words. */
export interface Wanted { hours?: number; about?: string }
const HOUR = 3_600_000;
/** Words that say what somebody looks for, without endings. */
const stems = (about = '') => (about.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => w.length > 2 || /^(ai|ki|ia|ml|eu|uk|us)$/.test(w)).map((w) => (w.length > 4 ? w.replace(/e?s$/, '') : w).slice(0, 6));
const fits = (text: string, words: string[]) => { const low = text.toLowerCase(); return words.some((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w}`, 'u').test(low)); };
/**
 * Any XML as lines of 'name: text', because its marks would take most of the room. Texts with HTML in them lose their marks too.
 * Lists with dates, such as RSS, Atom and maps of sites, come entry by entry, and can be narrowed down before the model reads them.
 */
/** The entries of a feed or a list of pages. Each end is looked for once, so that a broken file with thousands of open entries does not take minutes. */
function entriesIn(xml: string): string[] {
  const low = xml.toLowerCase();
  const found: string[] = [];
  const starts = /<(item|entry|url)(?:\s[^>]*)?>/gi;
  for (let m = starts.exec(xml); m; m = starts.exec(xml)) {
    const name = m[1]!.toLowerCase();
    if (name === 'url' && !/^\s*<loc>/i.test(xml.slice(starts.lastIndex, starts.lastIndex + 200))) continue;
    const end = low.indexOf(`</${name}>`, starts.lastIndex);
    if (end < 0) break;
    found.push(xml.slice(m.index, end + name.length + 3));
    starts.lastIndex = end + name.length + 3;
  }
  return found;
}
export function xmlAsText(given: string, { hours, about }: Wanted = {}, now = Date.now()): string {
  const held: string[] = [];
  const xml = given.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/gi, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) => `\u0001${held.push(text) - 1}\u0002`);
  const open = (text: string) => text.replace(/\u0001(\d+)\u0002/g, (_, i: string) => held[Number(i)]!);
  const words = (text: string) => plain(plainText(open(text)).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?(p|br|li|div)\b[^>]*>/gi, ' '));
  const linesOf = (part: string) => {
    const lines: string[] = [];
    let before = '';
    for (const [, name, attributes = '', text = '', end] of part.matchAll(/<(?:([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>([^<]*)|\/([\w:.-]+)>)/g)) {
      // The end of a part that had others in it.
      if (end) { if (end !== before && lines.at(-1)) lines.push(''); before = ''; continue; }
      before = name!;
      const said = words(text) || words(/\b(?:href|url)\s*=\s*"([^"]*)"/.exec(attributes)?.[1] ?? '');
      const line = said ? `${name}: ${said.length > 400 ? `${said.slice(0, 400)}…` : said}` : '';
      if (line && line !== lines.at(-1)) lines.push(line);
    }
    return lines;
  };
  const entries = entriesIn(xml);
  if (!entries.length) return linesOf(xml).join('\n').trim();
  const all = entries.map((entry) => {
    const date = /<(?:pubDate|published|dc:date|lastmod)[^>]*>([^<]*)/i.exec(entry)?.[1] ?? /<updated[^>]*>([^<]*)/i.exec(entry)?.[1] ?? '';
    const lines = linesOf(entry).filter(Boolean);
    // The whole text stands there a second time beside its summary.
    const short = lines.some((l) => /^(description|summary): /.test(l)) ? lines.filter((l) => !/^content(:encoded)?: /.test(l)) : lines;
    return { at: Date.parse(open(date).trim()), text: short.join('\n') };
  });
  const head = linesOf(xml.slice(0, xml.indexOf(entries[0]!))).filter(Boolean).slice(0, 4).join('\n');
  const recent = hours ? all.filter((e) => Number.isNaN(e.at) || e.at >= now - hours * HOUR) : all;
  const wanted = stems(about);
  const found = wanted.length ? recent.filter((e) => fits(e.text, wanted)) : recent;
  const newest = Math.max(...all.map((e) => (Number.isNaN(e.at) ? 0 : e.at)));
  const note = !hours && !wanted.length ? '' : `${found.length} of ${all.length} entries${hours ? ` are of the last ${hours} hours` : ''}${wanted.length ? `${hours ? ' and' : ' are'} about "${about}"` : ''}.${found.length || !newest ? '' : ` The newest of all is of ${new Date(newest).toUTCString()}.`}`;
  return [head, note, ...found.map((e) => e.text)].filter(Boolean).join('\n\n');
}
/** So much of a page is read when only a part of it is wanted. */
const PART = 1500;
export async function readPage(address: string, signal: AbortSignal, wanted: Wanted = {}): Promise<string> {
  const { text, type, url } = await fetchText(address, signal);
  if (!(/html/.test(type) || /^\s*<(!doctype|html)/i.test(text)) && (/xml/.test(type) || /^\s*<\?xml/i.test(text))) return xmlAsText(text, wanted) || text;
  const page = /html/.test(type) || /^\s*<(!doctype|html)/i.test(text) ? videoOn(text, url.href) ?? readable(text, url.href) : text;
  return wanted.about?.trim() && tokensIn(page) > PART ? passagesOf(page, wanted.about, PART) : page;
}

/** A web request that the user described. The user chose its site, so it may also be one at home. */
export async function sendRequest(tool: HttpTool, input: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
  const used = new Set<string>();
  const address = tool.url.replace(/\{(\w+)\}/g, (_, name: string) => { used.add(name); return encodeURIComponent(String(input[name] ?? '')); });
  // Values must not climb out of the path that the user wrote.
  if (/\/(\.|%2e){1,2}([/?#]|$)/i.test(address)) throw new Error('A value changes the address, which isn’t allowed.');
  const url = new URL(address);
  const rest = Object.entries(input).filter(([name, value]) => !used.has(name) && value !== undefined && value !== null && tool.values.some((v) => v.name === name));
  const hasBody = tool.method !== 'GET' && tool.method !== 'DELETE';
  if (!hasBody) for (const [name, value] of rest) url.searchParams.set(name, String(value));
  const limit = AbortSignal.any([signal, AbortSignal.timeout(60_000)]);
  // Following a redirect would send the headers, which may hold a key, to another site.
  const answer = await fetch(url, { method: tool.method, signal: limit, redirect: 'manual', headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...tool.headers }, body: hasBody ? JSON.stringify(Object.fromEntries(rest)) : undefined })
    .catch((error: Error) => { throw signal.aborted ? error : new Error(limit.aborted ? `${url.host} didn’t answer within a minute.` : `${url.host} couldn’t be reached.`); });
  if (answer.status >= 300 && answer.status < 400) throw new Error(`${url.host} sends the request on to ${answer.headers.get('location')}. Use that address in the tool.`);
  const type = answer.headers.get('content-type') ?? '';
  if (answer.ok && /^(image|audio)\//.test(type)) return { text: '', media: [`data:${type.split(';')[0]};base64,${Buffer.from(await answer.arrayBuffer()).toString('base64')}`] };
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${url.host} answered with status ${answer.status}. ${text.slice(0, 500)}`);
  return { text: /html/.test(type) ? readable(text, url.href) : text || `Done, status ${answer.status}.` };
}
