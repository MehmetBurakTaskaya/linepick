import { cashierSpeeds, generateCustomers } from './customers';
import { createSimulation } from './simulation';
import type { LayoutId, StoreConfig } from './types';

/** Width of a bin of the fine histogram the quantiles are read from, seconds. */
const BIN = 1;
/** Waits beyond three hours land in the last bin. */
const BINS = 3 * 3600;
/** The histogram that is reported: five-second bins up to an hour, the last one open-ended. */
export const REPORT_BIN = 5;
export const REPORT_BINS = 720;

export interface LongRunResult {
  /** Shoppers counted so far, after the warm-up. */
  count: number;
  /** Shoppers the finished run will count. */
  total: number;
  mean: number;
  /** Standard error of the mean, from batch means. NaN until the run is complete. */
  error: number;
  median: number;
  p95: number;
  p99: number;
  longest: number;
  /** Share who did not wait at all. */
  noWait: number;
  /** Share who saw at least one later arrival served first. */
  overtaken: number;
  /** Later arrivals served first, per shopper. */
  passes: number;
  /** Shoppers per REPORT_BIN seconds of wait. Those who did not wait at all are left out. */
  histogram: number[];
  done: boolean;
}

export interface LongRunOptions {
  customers: number;
  warmup: number;
  /** Progress callback, called every `every` counted shoppers and once at the end. */
  every?: number;
  onProgress?: (result: LongRunResult) => void;
}

const BATCHES = 20;

/**
 * One very long day: thousands of shoppers through one layout, the first `warmup` of them
 * ignored so the empty shop at opening time does not flatter the result.
 */
export function runLongRun(
  config: StoreConfig,
  layout: LayoutId,
  seed: number,
  options: LongRunOptions,
): LongRunResult {
  const { customers: wanted, warmup } = options;
  const total = wanted + warmup;
  const shoppers = generateCustomers(config, seed, total);
  const fine = new Uint32Array(BINS);
  const batchSize = Math.floor(wanted / BATCHES);
  const batchSums = new Float64Array(BATCHES);

  let count = 0;
  let sum = 0;
  let longest = 0;
  let noWait = 0;
  let overtaken = 0;
  let passes = 0;

  const snapshot = (done: boolean): LongRunResult => {
    const at = (q: number) => {
      const target = q * count - noWait;
      if (target <= 0) return 0;
      let seen = 0;
      for (let i = 0; i < BINS; i++) {
        seen += fine[i];
        if (seen >= target) return (i + 0.5) * BIN;
      }
      return BINS * BIN;
    };
    const histogram = new Array<number>(REPORT_BINS).fill(0);
    for (let i = 0; i < BINS; i++) {
      if (fine[i] === 0) continue;
      histogram[Math.min(REPORT_BINS - 1, Math.floor((i * BIN) / REPORT_BIN))] += fine[i];
    }

    // Batch means: neighbouring shoppers share a queue, so their waits are far from independent.
    // Averages over long stretches nearly are, and their scatter gives an honest error bar.
    let error = NaN;
    const full = BATCHES;
    if (done && batchSize > 0) {
      let m = 0;
      for (let b = 0; b < full; b++) m += batchSums[b] / batchSize;
      m /= full;
      let v = 0;
      for (let b = 0; b < full; b++) v += (batchSums[b] / batchSize - m) ** 2;
      error = Math.sqrt(v / (full - 1) / full);
    }

    return {
      count,
      total: wanted,
      mean: count ? sum / count : 0,
      error,
      median: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      longest,
      noWait: count ? noWait / count : 0,
      overtaken: count ? overtaken / count : 0,
      passes: count ? passes / count : 0,
      histogram,
      done,
    };
  };

  const every = options.every ?? Infinity;
  const sim = createSimulation(config, layout, shoppers, cashierSpeeds(config, seed), {
    onStart(u, wait, passedBy) {
      if (u < warmup) return;
      // Batches follow arrival order, so each one covers a stretch of the day.
      const batch = Math.floor((u - warmup) / batchSize);
      if (batch < BATCHES) batchSums[batch] += wait;
      count++;
      sum += wait;
      if (wait > longest) longest = wait;
      if (passedBy > 0) overtaken++;
      passes += passedBy;
      // Walking straight up to a free till is its own outcome, not a very short wait.
      if (wait < 1e-9) noWait++;
      else fine[Math.min(BINS - 1, Math.floor(wait / BIN))]++;
      if (count % every === 0 && count < wanted) options.onProgress?.(snapshot(false));
    },
  });
  sim.runToEnd();

  const result = snapshot(true);
  options.onProgress?.(result);
  return result;
}
