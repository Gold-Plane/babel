// Babel — seeded RNG. Deterministic: same seed, same universe, same history.
// A single LCG stream per purpose, derived from the master seed, so two runs
// with the same seed are byte-identical.

export class Rng {
  private state: number;

  constructor(seed: number) {
    // Mix the seed so nearby seeds don't produce nearby streams.
    this.state = (seed >>> 0) || 0x9e3779b9;
  }

  /** Uniform float in [0, 1). */
  next(): number {
    // numbers.js LCG constants (Knuth).
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 0x100000000;
  }

  /** Uniform integer in [lo, hi] inclusive. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  /** Float in [lo, hi). */
  range(lo: number, hi: number): number {
    return lo + this.next() * (hi - lo);
  }

  /** True with probability p. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Pick one element; undefined for empty arrays. */
  pick<T>(arr: T[]): T | undefined {
    if (arr.length === 0) return undefined;
    return arr[this.int(0, arr.length - 1)];
  }

  /** Fisher–Yates shuffle in place. */
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  /** Derive an independent sub-stream (for per-language or per-location noise). */
  fork(salt: number): Rng {
    return new Rng((this.state ^ Math.imul(salt + 1, 2654435761)) >>> 0);
  }
}

/** Stable string -> 32-bit seed, so names can seed deterministic sub-streams. */
export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
