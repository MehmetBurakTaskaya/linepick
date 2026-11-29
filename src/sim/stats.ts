import type { Simulation } from './simulation';

export interface WaitSummary {
  /** Shoppers who have reached a till. */
  count: number;
  mean: number;
  median: number;
  p95: number;
  longest: number;
  /** Standard deviation of the waits. */
  spread: number;
  /** Shoppers who saw at least one later arrival served first. */
  overtaken: number;
  /** Share who walked straight up to a free till. */
  noWait: number;
}

/** Value below which a share `q` of the sorted list lies, interpolating between neighbours. */
export function quantile(sorted: ArrayLike<number>, q: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * Math.min(1, Math.max(0, q));
  const low = Math.floor(at);
  const high = Math.min(sorted.length - 1, low + 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

/** Waits of everyone who has reached a till so far, in the order they got there. */
export function waitsOf(sim: Simulation): number[] {
  const { arrival } = sim.customers;
  return sim.startOrder.map((u) => sim.start[u] - arrival[u]);
}

export function summarise(sim: Simulation): WaitSummary {
  const waits = waitsOf(sim).sort((a, b) => a - b);
  const count = waits.length;
  let sum = 0;
  let squares = 0;
  let noWait = 0;
  for (const wait of waits) {
    sum += wait;
    squares += wait * wait;
    if (wait < 1e-9) noWait++;
  }
  const mean = count ? sum / count : 0;
  let overtaken = 0;
  for (const u of sim.startOrder) if (sim.overtaken[u] > 0) overtaken++;
  return {
    count,
    mean,
    median: quantile(waits, 0.5),
    p95: quantile(waits, 0.95),
    longest: count ? waits[count - 1] : 0,
    spread: count ? Math.sqrt(Math.max(0, squares / count - mean * mean)) : 0,
    overtaken,
    noWait: count ? noWait / count : 0,
  };
}
