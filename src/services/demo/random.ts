/** Deterministic noise helpers so demo data is stable across refreshes and continues smoothly over time. */

export function hash(seed: number, n: number): number {
  let h = (seed * 374761393 + n * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** 1D value noise in [0, 1). */
export function vnoise(seed: number, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  return hash(seed, i) + (hash(seed, i + 1) - hash(seed, i)) * smooth(f);
}
