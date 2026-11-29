export type Rng = () => number;

/** mulberry32. Small, quick, and the same in every JS engine, so a seed in a link means the same shoppers everywhere. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A separate stream per quantity (arrivals, baskets, payments, ...). Moving the basket slider
 * then changes the baskets and nothing else: the same people still walk up at the same moments.
 */
export function deriveSeed(seed: number, stream: number): number {
  let h = (seed ^ Math.imul(stream + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function standardNormal(rng: Rng): number {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Mean 1. */
export function exponential(rng: Rng): number {
  return -Math.log(1 - rng());
}

/** Log-normal with the given mean and coefficient of variation (sd / mean). */
export function logNormal(rng: Rng, mean: number, cv: number): number {
  const z = standardNormal(rng);
  if (cv <= 0) return mean;
  const sigma2 = Math.log(1 + cv * cv);
  return mean * Math.exp(Math.sqrt(sigma2) * z - sigma2 / 2);
}
