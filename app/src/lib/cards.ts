import type { Character } from './backend/types.ts';

/**
 * Character cards, as other apps save them: JSON, or a PNG picture with that JSON inside (V2 under "chara", V3 under "ccv3").
 * Only texts are taken over. A card is written by somebody else, so it is shown before it is kept.
 */
export type Draft = Pick<Character, 'name' | 'about' | 'who' | 'manner' | 'rules' | 'first' | 'firsts' | 'examples' | 'maker'> & { /** What this app does not know. */ left: { book: number; tags: number }; version: string };
type Item = Record<string, unknown>;
const text = (value: unknown, most = 40_000) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, most) : '');
const SIGN = [137, 80, 78, 71, 13, 10, 26, 10];
export const isPng = (data: Uint8Array) => SIGN.every((byte, i) => data[i] === byte);

/** The texts that stand inside a PNG picture. */
function textsOf(data: Uint8Array): Map<string, string> {
  const found = new Map<string, string>();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let at = 8; at + 12 <= data.length;) {
    const size = view.getUint32(at);
    const kind = String.fromCharCode(...data.subarray(at + 4, at + 8));
    if (at + 12 + size > data.length) break;
    if (kind === 'tEXt' || kind === 'iTXt') {
      const body = data.subarray(at + 8, at + 8 + size);
      const end = body.indexOf(0);
      const name = new TextDecoder('latin1').decode(body.subarray(0, end)).toLowerCase();
      // iTXt has two flags and two more names before its text.
      let from = end + 1;
      if (kind === 'iTXt') { if (body[from]) { at += 12 + size; continue; } from = body.indexOf(0, body.indexOf(0, from + 2) + 1) + 1; }
      if (end > 0) found.set(name, new TextDecoder().decode(body.subarray(from)));
    }
    if (kind === 'IEND') break;
    at += 12 + size;
  }
  return found;
}

/** Examples stand in one text: <START>, then lines that begin with the names. */
export function examplesFrom(source: string, name: string): { you: string; they: string }[] {
  const all: { you: string; they: string }[] = [];
  const names = `\\{\\{user\\}\\}|\\{\\{char\\}\\}|you|user|${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
  for (const part of source.split(/<START>/i)) {
    let you = '';
    for (const [, who, said] of part.matchAll(new RegExp(`^\\s*(${names})\\s*:\\s*([\\s\\S]*?)(?=^\\s*(?:${names})\\s*:|(?![\\s\\S]))`, 'gim'))) {
      const mine = /^(\{\{user\}\}|you|user)$/i.test(who!);
      if (mine) you = said!.trim();
      else if (you && said!.trim()) { all.push({ you, they: said!.trim() }); you = ''; }
    }
  }
  return all.slice(0, 40);
}

/** Reads a card. Throws when there is none in it. */
export function readCard(data: Uint8Array): Draft {
  let source: string;
  if (isPng(data)) {
    const texts = textsOf(data);
    const base = texts.get('ccv3') ?? texts.get('chara');
    if (!base) throw new Error('none');
    source = new TextDecoder().decode(Uint8Array.from(atob(base.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  } else source = new TextDecoder('utf-8', { fatal: true }).decode(data);
  const card = JSON.parse(source.replace(/^\ufeff/, '')) as Item;
  // Version 1 has the fields at the top.
  const inner = (card?.data && typeof card.data === 'object' ? card.data : card) as Item;
  const name = text(inner?.name ?? inner?.char_name, 60);
  const who = [text(inner.description ?? inner.char_persona), inner.scenario ?? inner.world_scenario ? `Scene: ${text(inner.scenario ?? inner.world_scenario)}` : ''].filter(Boolean).join('\n\n');
  if (!name || !(who || text(inner.personality) || text(inner.first_mes))) throw new Error('none');
  const book = (inner.character_book as Item | undefined)?.entries;
  const rules = [text(inner.system_prompt), text(inner.post_history_instructions)].map((t) => t.replace(/\{\{original\}\}/gi, '').trim()).filter(Boolean).join('\n\n');
  return {
    name, who: who || text(inner.personality), manner: who ? text(inner.personality) : '', rules, first: text(inner.first_mes ?? inner.char_greeting),
    firsts: (Array.isArray(inner.alternate_greetings) ? inner.alternate_greetings : []).map((t) => text(t)).filter(Boolean).slice(0, 30), examples: examplesFrom(text(inner.mes_example ?? inner.example_dialogue), name),
    about: text(inner.creator_notes, 400).replace(/<[^>]*>/g, '').split('\n')[0]!.slice(0, 160), maker: text(inner.creator, 80),
    left: { book: Array.isArray(book) ? book.length : 0, tags: Array.isArray(inner.tags) ? inner.tags.length : 0 }, version: card.spec === 'chara_card_v3' ? 'V3' : card.spec === 'chara_card_v2' ? 'V2' : 'V1',
  };
}

/** The same in the form of V2, which every other app reads. */
export function cardOf(c: Character) {
  return {
    spec: 'chara_card_v2', spec_version: '2.0',
    data: {
      name: c.name, description: c.who, personality: c.manner, scenario: '', first_mes: c.first, mes_example: c.examples.map((e) => `<START>\n{{user}}: ${e.you}\n{{char}}: ${e.they}`).join('\n'),
      creator_notes: c.about, system_prompt: c.rules, post_history_instructions: '', alternate_greetings: c.firsts, tags: [], creator: c.maker, character_version: '1', extensions: {},
    },
  };
}

const table = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
/** Puts a card into a PNG picture. An old one in it goes away. */
export function withCard(png: Uint8Array, card: object): Uint8Array<ArrayBuffer> {
  const base = btoa(Array.from(new TextEncoder().encode(JSON.stringify(card)), (b) => String.fromCharCode(b)).join(''));
  const body = new TextEncoder().encode(`tEXtchara\0${base}`);
  const chunk = new Uint8Array(body.length + 8);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, body.length - 4);
  chunk.set(body, 4);
  let sum = 0xffffffff;
  for (const byte of body) sum = table[(sum ^ byte) & 255]! ^ (sum >>> 8);
  view.setUint32(body.length + 4, (sum ^ 0xffffffff) >>> 0);
  const old = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  for (let at = 8; at + 12 <= png.length;) {
    const size = old.getUint32(at) + 12;
    const kind = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (kind === 'IEND') parts.push(chunk);
    if (!['tEXt', 'iTXt', 'zTXt'].includes(kind)) parts.push(png.subarray(at, at + size));
    at += size;
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const part of parts) { all.set(part, to); to += part.length; }
  return all;
}
