import { createRng, deriveSeed, exponential, logNormal } from './rng';
import type { Customers, StoreConfig } from './types';

/** Mean length of a hold-up, seconds. Exponentially distributed: most are short, a few are epic. */
export const SLOW_MEAN = 120;
/** Spread of the time people take to pay (sd / mean). */
export const PAY_CV = 0.3;
/** Spread inside each of the two groups of the "two kinds of trip" basket shape. */
export const TRIP_CV = 0.35;
/** Share of quick trips in that shape. */
export const QUICK_SHARE = 0.65;

export const DEFAULT_CONFIG: StoreConfig = {
  tills: 5,
  load: 0.85,
  basketMean: 20,
  basketSpread: 0.8,
  basketShape: 'longtail',
  scanTime: 3,
  payTime: 40,
  slowShare: 0.04,
  cashierSpread: 0.1,
  choice: 'people',
  switching: false,
  expressLimit: 10,
  duration: 3600,
};

/** Mean basket of the quick and the big trips, as multiples of the overall mean. */
export function tripMeans(spread: number): [number, number] {
  const gap = Math.min(0.85, 0.75 * spread);
  return [1 - gap, 1 + (gap * QUICK_SHARE) / (1 - QUICK_SHARE)];
}

export interface Moments {
  mean: number;
  /** E[S²]. */
  second: number;
}

/**
 * First two moments of one shopper's time at a till whose cashier works at `speed` times the
 * average pace and scans `scanFactor` times slower than a cashier would (self-checkout).
 */
export function serviceMoments(config: StoreConfig, speed = 1, scanFactor = 1): Moments {
  const slowMean = config.slowShare * SLOW_MEAN;
  const slowVar = config.slowShare * 2 * SLOW_MEAN ** 2 - slowMean ** 2;
  const scale = scanFactor / speed;

  if (config.basketShape === 'memoryless') {
    // One exponential lump of work, all of it done at the cashier's pace.
    const mean = (config.basketMean * config.scanTime + config.payTime + slowMean) * scale;
    return { mean, second: 2 * mean * mean };
  }

  const m = config.basketMean;
  let itemsSecond: number;
  if (config.basketShape === 'twokinds') {
    const [quick, big] = tripMeans(config.basketSpread);
    itemsSecond =
      (QUICK_SHARE * quick * quick + (1 - QUICK_SHARE) * big * big) * m * m * (1 + TRIP_CV ** 2);
  } else {
    itemsSecond = m * m * (1 + config.basketSpread ** 2);
  }
  const scanMean = m * config.scanTime * scale;
  const scanVar = (itemsSecond - m * m) * (config.scanTime * scale) ** 2;
  const payVar = (config.payTime * PAY_CV) ** 2;

  const mean = scanMean + config.payTime + slowMean;
  return { mean, second: scanVar + payVar + slowVar + mean * mean };
}

/** Shoppers per second that put the configured load on the staffed tills. */
export function arrivalRate(config: StoreConfig): number {
  return (config.load * config.tills) / serviceMoments(config).mean;
}

/**
 * Speed of each cashier relative to the average, rescaled so the factors average exactly 1.
 * The spread then changes who is quick and who is slow, never how much the row can handle.
 */
export function cashierSpeeds(config: StoreConfig, seed: number): number[] {
  const rng = createRng(deriveSeed(seed, 5));
  const raw = Array.from({ length: config.tills }, () => logNormal(rng, 1, config.cashierSpread));
  const mean = raw.reduce((sum, value) => sum + value, 0) / raw.length;
  return raw.map((value) => value / mean);
}

/**
 * Draws the shoppers. With `count` it makes exactly that many; without, as many as arrive
 * while the doors are open.
 */
export function generateCustomers(config: StoreConfig, seed: number, count?: number): Customers {
  const rate = arrivalRate(config);
  const arrivals = createRng(deriveSeed(seed, 0));
  const baskets = createRng(deriveSeed(seed, 1));
  const payments = createRng(deriveSeed(seed, 2));
  const holdups = createRng(deriveSeed(seed, 3));
  const picks = createRng(deriveSeed(seed, 4));

  const capacity = count ?? Math.ceil(rate * config.duration * 1.5 + 60);
  const all: Customers = {
    count: 0,
    arrival: new Float64Array(capacity),
    items: new Uint16Array(capacity),
    scanWork: new Float64Array(capacity),
    fixedWork: new Float64Array(capacity),
    slow: new Uint8Array(capacity),
    pick: new Float64Array(capacity),
  };

  const [quick, big] = tripMeans(config.basketSpread);
  const lumpMean =
    config.basketMean * config.scanTime + config.payTime + config.slowShare * SLOW_MEAN;

  let clock = 0;
  for (let i = 0; i < capacity; i++) {
    clock += exponential(arrivals) / rate;
    if (count === undefined && clock > config.duration) break;

    // Every stream is advanced the same number of times per shopper whatever the settings,
    // so one slider never reshuffles what another stream hands out.
    const kind = baskets();
    const size =
      config.basketShape === 'twokinds'
        ? logNormal(baskets, config.basketMean * (kind < QUICK_SHARE ? quick : big), TRIP_CV)
        : logNormal(baskets, config.basketMean, config.basketSpread);
    const pay = logNormal(payments, config.payTime, PAY_CV);
    const held = holdups() < config.slowShare;
    const holdup = exponential(holdups) * SLOW_MEAN;

    all.arrival[i] = clock;
    all.pick[i] = picks();
    if (config.basketShape === 'memoryless') {
      const work = -Math.log(1 - kind) * lumpMean;
      all.scanWork[i] = work;
      all.fixedWork[i] = 0;
      // Only for drawing and the express limit: the basket that would take this long on average.
      all.items[i] = Math.max(
        1,
        Math.min(65535, Math.round((work / lumpMean) * config.basketMean)),
      );
    } else {
      all.scanWork[i] = size * config.scanTime;
      all.fixedWork[i] = pay + (held ? holdup : 0);
      all.slow[i] = held ? 1 : 0;
      all.items[i] = Math.max(1, Math.min(65535, Math.round(size)));
    }
    all.count = i + 1;
  }
  return all;
}
