import { memoryGb } from '../../src/lib/format.ts';
import { RESERVE } from '../../src/lib/room.ts';

/**
 * Where a model for images runs, decided before anything starts. The whole model goes on the graphics card when it fits. Otherwise its parts
 * take turns there. When the card cannot do even that, the processor does it. Nothing starts when the PC would get short of memory.
 */
const MB = 1024 ** 2;
export interface Card { /** As the engine calls it: Vulkan0. */ id: string; name: string; /** 'igpu' is built into the processor and uses the RAM. */ kind: 'gpu' | 'igpu'; free: number; total: number }
export interface Need {
  /** Bytes of each file. The engine needs them one after the other, and keeps the others in the RAM. */
  parts: number[];
  /** What it needs to calculate, besides the files. */
  work: number;
}
export interface Pc { cards: Card[]; ram: { free: number; total: number }; /** On the card and in the RAM for the model in use, which can rest meanwhile. */ inUse?: { card: number; ram: number } }
export type Wish = 'auto' | 'gpu' | 'cpu';
export interface Place {
  on: 'gpu' | 'cpu'; card: Card | null;
  /** Limits for the engine, in bytes. */
  most: { card: number; ram: number };
  /** The model in use has to leave the memory first. */
  rests: boolean;
  /** Parts go to and fro between the card and the RAM. */
  moves: boolean;
  /** What it takes of the RAM. While the model stays loaded, this must not be asked for a second time. */
  holds: number;
}
export class NoRoom extends Error {}

/** Stays free on the card, for Windows and the programs that are open. */
const KEEP = 300 * MB;
/** With less than this the engine spends its time with moving parts to and fro. */
const LEAST = 1200 * MB;
/** The program itself, beside the files. */
const PROGRAM = 400 * MB;
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

export function placeFor(need: Need, pc: Pc, wish: Wish = 'auto', name = 'This model'): Place {
  const whole = sum(need.parts);
  const held = pc.inUse ?? { card: 0, ram: 0 };
  const says = (bytes: number) => `${memoryGb(bytes)} GB`;
  /** The RAM for what does not stay on the card. */
  const beside = (room: number) => Math.max(0, whole + need.work - room) + PROGRAM + RESERVE;

  // The largest one first. A card inside the processor has no memory of its own, so it wins nothing here.
  const cards = pc.cards.filter((c) => c.kind === 'gpu').sort((a, b) => b.total - a.total);
  let why = '';
  if (wish !== 'cpu') {
    for (const card of cards) for (const rests of held.card || held.ram ? [false, true] : [false]) {
      const room = Math.min(card.total, card.free + (rests ? held.card : 0)) - KEEP;
      // The largest step must find its place, or at least enough for a good part of it.
      if (room < Math.max(LEAST, Math.min(need.work * 1.25, card.total - KEEP))) { why = `${card.name} has ${says(Math.max(0, room))} free, and ${says(LEAST)} is the least.`; continue; }
      const ram = pc.ram.free + (rests ? held.ram : 0);
      if (ram < beside(room)) { why = `It needs about ${says(beside(room))} of free RAM beside the graphics card, and ${says(ram)} is free.`; continue; }
      const moves = whole + need.work > room;
      // When nothing has to move, both models can stay.
      if (!rests && moves && held.card) { why ||= 'The model in use takes the room on the graphics card.'; continue; }
      return { on: 'gpu', card, most: { card: room, ram: Math.max(0, ram - RESERVE) }, rests, moves, holds: beside(room) - RESERVE };
    }
    why ||= 'There is no graphics card that it can use.';
    if (wish === 'gpu') throw new NoRoom(`${name} can’t run now. ${why} Close other programs, or choose a smaller model or picture.`);
  }
  const card = cards.length && wish !== 'cpu' ? `${why} ` : '';
  for (const rests of held.ram ? [false, true] : [false]) {
    const ram = pc.ram.free + (rests ? held.ram : 0);
    const needed = whole + need.work + PROGRAM + RESERVE;
    if (ram >= needed) return { on: 'cpu', card: null, most: { card: 0, ram: ram - RESERVE }, rests, moves: false, holds: whole };
    why = `On the processor it needs about ${says(needed)} of free RAM, and ${says(ram)} is free.`;
  }
  throw new NoRoom(`${name} can’t run now. ${card}${why} Close other programs, or choose a smaller model or picture.`);
}

/** Reads what the engine tells about the cards of this PC. It is the same for NVIDIA, AMD and Intel. */
export function cardsIn(json: string): Card[] {
  const { devices = [] } = JSON.parse(json) as { devices?: { name?: string; description?: string; type?: string; memory?: { free_bytes?: number; total_bytes?: number } | null }[] };
  return devices.flatMap(({ name, description, type, memory }): Card[] => (name && memory?.total_bytes && (type === 'gpu' || type === 'igpu') ? [{ id: name, name: (description ?? name).trim(), kind: type, free: Math.max(0, memory.free_bytes ?? 0), total: memory.total_bytes }] : []));
}

/**
 * For every program that uses Vulkan. Overlays for games hook into all of them. On the PC of the owner that of NVIDIA kept the engine
 * busy for minutes, before it had even begun (2027-01-01).
 */
export const QUIET_VULKAN = { VK_LOADER_LAYERS_DISABLE: '~implicit~' };
