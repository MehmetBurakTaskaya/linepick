import { arrivalRate, serviceMoments } from './customers';
import type { LayoutId, StoreConfig } from './types';

/**
 * Erlang C: the chance that an arrival has to wait in an M/M/c queue.
 * `offered` is arrival rate times mean service time, in erlangs.
 */
export function erlangC(servers: number, offered: number): number {
  if (offered >= servers) return 1;
  // Built up term by term so nothing overflows with many tills.
  let term = 1;
  let sum = 1;
  for (let k = 1; k < servers; k++) {
    term *= offered / k;
    sum += term;
  }
  const last = ((term * offered) / servers) * (servers / (servers - offered));
  return last / (sum + last);
}

/** Mean wait in the queue of an M/M/c system. Infinity when the tills cannot keep up. */
export function mmcWait(servers: number, rate: number, meanService: number): number {
  const offered = rate * meanService;
  if (offered >= servers) return Infinity;
  return (erlangC(servers, offered) * meanService) / (servers - offered);
}

/** Pollaczek-Khinchine: mean wait in an M/G/1 queue, from the first two moments of service. */
export function mg1Wait(rate: number, mean: number, second: number): number {
  const rho = rate * mean;
  if (rho >= 1) return Infinity;
  return (rate * second) / (2 * (1 - rho));
}

export interface Theory {
  /** Mean wait in seconds; Infinity when the layout cannot keep up. */
  wait: number;
  /** True when the formula is exact for the model, false for an approximation. */
  exact: boolean;
  kind: 'erlang' | 'erlang-scaled' | 'pk';
  /** Erlang C for exponential service with the same mean, when that is the starting point. */
  erlang?: number;
  /** Squared coefficient of variation of the service time. */
  scv?: number;
}

/**
 * What queueing theory says about the long-run mean wait, for the two layouts it covers:
 * a shared line (M/G/c) and lines picked blind (c independent M/G/1 queues).
 */
export function theoryFor(
  layout: LayoutId,
  config: StoreConfig,
  cashierSpeeds: number[],
): Theory | null {
  const rate = arrivalRate(config);
  const tills = Math.max(1, Math.round(config.tills));

  if (layout === 'blind' || (tills === 1 && layout !== 'shared')) {
    // Each line is its own M/G/1 queue with a c-th of the arrivals, which a random split of a
    // Poisson stream keeps Poisson. Exact, cashier by cashier.
    let total = 0;
    for (let i = 0; i < tills; i++) {
      const { mean, second } = serviceMoments(config, cashierSpeeds[i] ?? 1);
      total += mg1Wait(rate / tills, mean, second);
    }
    return { wait: total / tills, exact: true, kind: 'pk' };
  }

  if (layout === 'shared') {
    const { mean, second } = serviceMoments(config);
    const scv = second / (mean * mean) - 1;
    const erlang = mmcWait(tills, rate, mean);
    const identical = cashierSpeeds.every((speed) => Math.abs(speed - 1) < 1e-9);
    if (config.basketShape === 'memoryless' && identical) {
      return { wait: erlang, exact: true, kind: 'erlang', erlang, scv };
    }
    // No closed form exists for M/G/c. The common shortcut scales the M/M/c wait by
    // (1 + CV²) / 2, which is exact for one till and close for several.
    return { wait: (erlang * (1 + scv)) / 2, exact: false, kind: 'erlang-scaled', erlang, scv };
  }
  return null;
}
