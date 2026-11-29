import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  arrivalRate,
  cashierSpeeds,
  erlangC,
  mg1Wait,
  mmcWait,
  runLongRun,
  serviceMoments,
  theoryFor,
  type StoreConfig,
} from '../src/sim';

/** The textbook setting: exponential service, identical cashiers. */
const TEXTBOOK: StoreConfig = {
  ...DEFAULT_CONFIG,
  basketShape: 'memoryless',
  cashierSpread: 0,
  slowShare: 0,
};

describe('Erlang C', () => {
  it('reduces to the load for one server', () => {
    expect(erlangC(1, 0.3)).toBeCloseTo(0.3, 12);
    expect(erlangC(1, 0.9)).toBeCloseTo(0.9, 12);
  });

  it('matches hand-worked values', () => {
    // c = 2, a = 1: C = (1/2 · 2) / (1 + 1 + 1) = 1/3.
    expect(erlangC(2, 1)).toBeCloseTo(1 / 3, 12);
    // c = 3, a = 2: last = (8/6) · 3 = 4, sum = 1 + 2 + 2 = 5, C = 4/9.
    expect(erlangC(3, 2)).toBeCloseTo(4 / 9, 12);
  });

  it('is certain to wait at or beyond saturation', () => {
    expect(erlangC(4, 4)).toBe(1);
    expect(mmcWait(4, 1, 5)).toBe(Infinity);
  });

  it('gives the M/M/1 wait for one till', () => {
    // Wq = rho / (mu - lambda) with lambda = 0.8, mu = 1.
    expect(mmcWait(1, 0.8, 1)).toBeCloseTo(4, 12);
    expect(mg1Wait(0.8, 1, 2)).toBeCloseTo(4, 12);
  });
});

describe('simulation against theory', () => {
  it.each([
    [5, 0.85],
    [3, 0.7],
    [8, 0.9],
  ])('shared line, %i tills at %f load, matches Erlang C', (tills, load) => {
    const config: StoreConfig = { ...TEXTBOOK, tills, load };
    const theory = theoryFor('shared', config, cashierSpeeds(config, 1))!;
    expect(theory.exact).toBe(true);
    expect(theory.wait).toBeCloseTo(
      mmcWait(tills, arrivalRate(config), serviceMoments(config).mean),
      12,
    );
    const result = runLongRun(config, 'shared', 12345, { customers: 400_000, warmup: 5000 });
    // Waits in a busy queue are strongly correlated, so even 400 000 shoppers leave a few
    // per cent of noise. The run's own batch-means error bar says how much.
    expect(Math.abs(result.mean - theory.wait)).toBeLessThan(3 * result.error);
    expect(Math.abs(result.mean / theory.wait - 1)).toBeLessThan(0.1);
    // The chance of not waiting at all is 1 - C.
    const c = erlangC(tills, load * tills);
    expect(Math.abs(result.noWait - (1 - c))).toBeLessThan(0.015);
    expect(result.overtaken).toBe(0);
  });

  it('lines picked blind match Pollaczek-Khinchine, uneven cashiers included', () => {
    const config: StoreConfig = { ...DEFAULT_CONFIG, load: 0.75, cashierSpread: 0.15 };
    const theory = theoryFor('blind', config, cashierSpeeds(config, 77))!;
    expect(theory.exact).toBe(true);
    const result = runLongRun(config, 'blind', 77, { customers: 400_000, warmup: 5000 });
    expect(Math.abs(result.mean - theory.wait)).toBeLessThan(3 * result.error);
    expect(Math.abs(result.mean / theory.wait - 1)).toBeLessThan(0.1);
  });

  it('the scaled Erlang C estimate is in the right neighbourhood for real baskets', () => {
    const config: StoreConfig = { ...DEFAULT_CONFIG, cashierSpread: 0 };
    const theory = theoryFor('shared', config, cashierSpeeds(config, 1))!;
    expect(theory.exact).toBe(false);
    const result = runLongRun(config, 'shared', 99, { customers: 400_000, warmup: 5000 });
    expect(Math.abs(result.mean / theory.wait - 1)).toBeLessThan(0.2);
  });

  it('has nothing to say about layouts without a formula', () => {
    expect(theoryFor('separate', DEFAULT_CONFIG, [1, 1, 1, 1, 1])).toBeNull();
    expect(theoryFor('express', DEFAULT_CONFIG, [1, 1, 1, 1, 1])).toBeNull();
  });
});
