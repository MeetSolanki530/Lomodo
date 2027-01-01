const functions: Record<string, (...n: number[]) => number> = { sqrt: Math.sqrt, abs: Math.abs, round: (n, digits = 0) => { const exact = Number(`${Math.round(Number(`${n}e${digits}`))}e-${digits}`); return Number.isNaN(exact) ? Math.round(n * 10 ** digits) / 10 ** digits : exact; }, floor: Math.floor, ceil: Math.ceil, min: Math.min, max: Math.max, ln: Math.log, log: Math.log10, sin: Math.sin, cos: Math.cos, tan: Math.tan };
const names: Record<string, number> = { pi: Math.PI, e: Math.E };

/** The result as a text. A division also says what is left over, as people count things. */
export function worked(text: string): string {
  // "2027-01-01 - 2025-08-12" would be a sum of six numbers, and its result looks like an answer.
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(text)) throw new Error('There is a date in this sum, and only numbers can be worked out. To count days, use current_time and give it the other date.');
  const exact = whole(text);
  if (exact !== null) return exact;
  const result = calculate(text);
  const [, above, below] = /^(.+)\/\s*(\d+)\s*$/s.exec(text.trim()) ?? [];
  let rest = '';
  if (above && !Number.isInteger(result)) {
    // Only when the last division counts for everything before it.
    try { const whole = calculate(`(${above})`); if (Number.isInteger(whole) && Math.abs(whole / Number(below) - result) < 1e-9 * Math.abs(result) && result > 0) rest = ` (${Math.floor(result)} whole, and ${whole % Number(below)} left over)`; } catch { /* It stays without. */ }
  }
  return `${result}${rest}`;
}

/** Whole numbers stay exact, also when they are longer than the 15 digits that a computer usually keeps. Null for any other sum. */
function whole(text: string): string | null {
  const plain = text.replaceAll('×', '*').replaceAll('−', '-').replaceAll('**', '^').replace(/\s+/g, ' ').trim();
  if (!/^[\d ()+\-*^]+$/.test(plain) || /\d \d/.test(plain)) return null;
  const parts = plain.match(/\d+|[()+\-*^]/g) ?? [];
  let at = 0;
  const take = (what: string) => (parts[at] === what ? (at++, true) : false);
  const no = (): never => { throw new Error('not whole'); };
  const add = (): bigint => { let n = times(); for (;;) { if (take('+')) n += times(); else if (take('-')) n -= times(); else return n; } };
  const times = (): bigint => { let n = sign(); while (take('*')) n *= sign(); return n; };
  const sign = (): bigint => (take('-') ? -sign() : take('+') ? sign() : power());
  const power = (): bigint => { const n = one(); if (!take('^')) return n; const by = sign(); return by >= 0n && by <= 2000n && (by < 2n || String(n).length * Number(by) < 3000) ? n ** by : no(); };
  const one = (): bigint => { const part = parts[at++] ?? no(); if (/^\d/.test(part)) return BigInt(part); if (part !== '(') return no(); const n = add(); return take(')') ? n : no(); };
  // A wrong sum is told by the other way, in words.
  try { const n = add(); return at === parts.length ? String(n) : null; } catch { return null; }
}

/** Works out a sum such as (3 + 4) * 2^3 or 15% of 240. Only numbers, never code. */
export function calculate(text: string): number {
  const parts = text.toLowerCase().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').replaceAll('**', '^').replace(/%\s*of\b/g, '/100*').match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|[a-z]+|[-+*/^%(),]|\S/g) ?? [];
  let at = 0;
  const fail = (): never => { throw new Error(`'${text}' is no sum. Use numbers, + - * / ^ % and brackets, or ${Object.keys(functions).join(', ')}.`); };
  const take = (what: string) => (parts[at] === what ? (at++, true) : false);
  const add = (): number => { let n = times(); for (;;) { if (take('+')) n += times(); else if (take('-')) n -= times(); else return n; } };
  const times = (): number => { let n = sign(); for (;;) { if (take('*')) n *= sign(); else if (take('/')) n /= sign(); else return n; } };
  const sign = (): number => (take('-') ? -sign() : take('+') ? sign() : power());
  const power = (): number => { let n = one(); while (take('%')) n /= 100; return take('^') ? n ** sign() : n; };
  const one = (): number => {
    const part = parts[at++] ?? fail();
    if (/^[\d.]/.test(part)) return Number(part);
    if (part === '(') { const n = add(); return take(')') ? n : fail(); }
    if (Object.hasOwn(names, part)) return names[part]!;
    if (!Object.hasOwn(functions, part) || !take('(')) return fail();
    const given = [add()];
    while (take(',')) given.push(add());
    return take(')') ? functions[part]!(...given) : fail();
  };
  const result = add();
  if (at < parts.length) fail();
  if (!Number.isFinite(result)) throw new Error(`'${text}' has no result.`);
  return Number(result.toPrecision(15));
}
