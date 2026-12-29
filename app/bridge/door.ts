import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/** Lets only the window of the app and the commands of a terminal in. Browsers and other programs have the API, with its own key. */
export const HEADER = 'x-lomodo-page';
const COOKIE = 'lomodo';

/** A new one for each start, so an old one is worth nothing. */
export const newPageKey = () => process.env.APP_PAGE_KEY ?? randomBytes(32).toString('base64url');

export const NOTICE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Lomodo</title>
<style>:root{color-scheme:light dark;font:16px/1.5 'Segoe UI',sans-serif}body{max-width:460px;margin:18vh auto;padding:0 24px}h1{font-size:20px}</style>
<h1>Lomodo opens in its own window</h1><p>Start it from the Start menu. Other programs use the API, with the key that the app shows on its API page.</p></html>`;

function same(given: string, right: string): boolean {
  const [one, two] = [Buffer.from(given), Buffer.from(right)];
  return one.length === two.length && timingSafeEqual(one, two);
}

/** 'enter' is the first visit of the window, which brings the key in the address and gets it as a cookie. */
export function atDoor(request: Pick<IncomingMessage, 'headers' | 'method' | 'url'>, key: string): 'in' | 'enter' | 'out' {
  if (!key) return 'in';
  const { searchParams } = new URL(request.url ?? '/', 'http://app');
  if (request.method === 'GET' && same(searchParams.get('key') ?? '', key)) return 'enter';
  const cookie = /(?:^|;\s*)lomodo=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
  if (same(cookie, key) || same(String(request.headers[HEADER] ?? ''), key)) return 'in';
  return 'out';
}
/** No script can read it, and no other site can send it. */
export const cookieFor = (key: string) => `${COOKIE}=${key}; Path=/; HttpOnly; SameSite=Strict`;

/** The address that opens the page, for the window and the terminal. */
export const withKey = (address: string, key: string) => `${address}/?key=${key}`;
export function takeKey(address: string): { address: string; key: string } {
  const { origin, searchParams } = new URL(address);
  return { address: origin, key: searchParams.get('key') ?? '' };
}
