/** How fast an answer is spoken. 1 is as the voice made it. */
export const paces = [0.75, 0.9, 1, 1.15, 1.3, 1.5];

/**
 * Speaks faster or slower without a higher or deeper voice. Short pieces are laid over each other,
 * each at the place near the wanted one where the waves fit best (WSOLA). Takes the sound piece by piece.
 */
export class Pace {
  speed = 1;
  #kept: Float32Array = new Float32Array(0);
  #rate = 0;
  /** Where the sound goes on that was given out last. Null before the first piece. */
  #next: number | null = null;
  /** Where the next piece should come from. */
  #wanted = 0;

  /** 'last' gives out everything that still waits. */
  push(samples: Float32Array, rate: number, last = false): Float32Array {
    const out: Float32Array[] = [];
    if (rate !== this.#rate) { out.push(this.#rest()); this.#rate = rate; }
    if (this.speed === 1) { out.push(this.#rest(), samples); return joined(out); }
    this.#kept = joined([this.#kept, samples]);
    const step = Math.round(rate * 0.015);
    const reach = Math.round(rate * 0.008);
    if (this.#next === null && this.#kept.length >= step) {
      out.push(this.#kept.slice(0, step));
      this.#next = step;
      this.#wanted = step * this.speed;
    }
    while (this.#next !== null && Math.max(this.#next, this.#wanted + reach) + step <= this.#kept.length) {
      const from = this.#next;
      const best = this.#fitting(from, Math.round(this.#wanted), step, reach);
      const piece = new Float32Array(step);
      for (let i = 0; i < step; i++) {
        const part = 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / step);
        piece[i] = this.#kept[from + i]! * (1 - part) + this.#kept[best + i]! * part;
      }
      out.push(piece);
      this.#next = best + step;
      this.#wanted += step * this.speed;
      // What is behind both places is never needed again.
      const done = Math.max(0, Math.min(this.#next, Math.floor(this.#wanted) - reach));
      if (done > rate) { this.#kept = this.#kept.slice(done); this.#next -= done; this.#wanted -= done; }
    }
    if (last) out.push(this.#rest());
    return joined(out);
  }

  /** Forgets what waits, for an answer that was interrupted. */
  clear() { this.#kept = new Float32Array(0); this.#next = null; }

  #rest() { const rest = this.#kept.slice(this.#next ?? 0); this.clear(); return rest; }

  /** The place near 'wanted' that looks most like the sound that would have followed. */
  #fitting(from: number, wanted: number, step: number, reach: number) {
    let best = Math.max(0, wanted);
    let most = -Infinity;
    for (let place = Math.max(0, wanted - reach); place <= wanted + reach; place += 2) {
      let same = 0;
      let power = 1e-9;
      for (let i = 0; i < step; i += 2) { const b = this.#kept[place + i]!; same += this.#kept[from + i]! * b; power += b * b; }
      const fit = same / Math.sqrt(power);
      if (fit > most) { most = fit; best = place; }
    }
    return best;
  }
}

function joined(parts: Float32Array[]): Float32Array {
  const full = parts.filter((p) => p.length);
  if (full.length === 1) return full[0]!;
  const all = new Float32Array(full.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of full) { all.set(part, at); at += part.length; }
  return all;
}
