import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CONFIG,
  LAYOUT_IDS,
  arrivalRate,
  buildPlan,
  cashierSpeeds,
  createSimulation,
  generateCustomers,
  runLongRun,
  serviceMoments,
  summarise,
  waitsOf,
  type Customers,
  type LayoutId,
  type StoreConfig,
} from '../src/sim';

function run(config: StoreConfig, layout: LayoutId, seed: number, shoppers?: Customers) {
  const customers = shoppers ?? generateCustomers(config, seed);
  const sim = createSimulation(config, layout, customers, cashierSpeeds(config, seed));
  sim.runToEnd();
  return sim;
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;

describe('shoppers', () => {
  it('are the same for the same seed and differ between seeds', () => {
    const a = generateCustomers(DEFAULT_CONFIG, 7);
    const b = generateCustomers(DEFAULT_CONFIG, 7);
    const c = generateCustomers(DEFAULT_CONFIG, 8);
    expect(a.count).toBeGreaterThan(50);
    expect(Array.from(a.arrival)).toEqual(Array.from(b.arrival));
    expect(Array.from(a.scanWork)).toEqual(Array.from(b.scanWork));
    expect(Array.from(a.arrival.subarray(0, 20))).not.toEqual(
      Array.from(c.arrival.subarray(0, 20)),
    );
  });

  it('arrive in order and only while the doors are open', () => {
    const shoppers = generateCustomers(DEFAULT_CONFIG, 3);
    for (let i = 1; i < shoppers.count; i++) {
      expect(shoppers.arrival[i]).toBeGreaterThan(shoppers.arrival[i - 1]);
    }
    expect(shoppers.arrival[shoppers.count - 1]).toBeLessThanOrEqual(DEFAULT_CONFIG.duration);
  });

  it('keep their arrival pattern when only the baskets change', () => {
    const a = generateCustomers(DEFAULT_CONFIG, 11, 200);
    const b = generateCustomers({ ...DEFAULT_CONFIG, basketSpread: 0.2 }, 11, 200);
    const scale = a.arrival[199] / b.arrival[199];
    // Same mean basket, so the same arrival rate and the very same instants.
    expect(scale).toBeCloseTo(1, 12);
    expect(Array.from(a.pick)).toEqual(Array.from(b.pick));
    expect(Array.from(a.items)).not.toEqual(Array.from(b.items));
  });

  it.each(['longtail', 'twokinds', 'memoryless'] as const)(
    'match the stated service moments (%s)',
    (basketShape) => {
      const config: StoreConfig = { ...DEFAULT_CONFIG, basketShape, slowShare: 0.1 };
      const shoppers = generateCustomers(config, 5, 400_000);
      let sum = 0;
      let squares = 0;
      for (let i = 0; i < shoppers.count; i++) {
        const s = shoppers.scanWork[i] + shoppers.fixedWork[i];
        sum += s;
        squares += s * s;
      }
      const { mean: m, second } = serviceMoments(config);
      expect(sum / shoppers.count / m).toBeCloseTo(1, 1);
      expect(Math.abs(squares / shoppers.count / second - 1)).toBeLessThan(0.06);
      const span = shoppers.arrival[shoppers.count - 1];
      expect(shoppers.count / span / arrivalRate(config)).toBeCloseTo(1, 2);
    },
  );

  it('have cashiers whose speeds average exactly one', () => {
    const speeds = cashierSpeeds({ ...DEFAULT_CONFIG, cashierSpread: 0.3, tills: 6 }, 9);
    expect(speeds).toHaveLength(6);
    expect(mean(speeds)).toBeCloseTo(1, 12);
    expect(new Set(speeds).size).toBe(6);
  });
});

describe('a run', () => {
  it('is deterministic for a seed', () => {
    for (const layout of LAYOUT_IDS) {
      const a = run(DEFAULT_CONFIG, layout, 42);
      const b = run(DEFAULT_CONFIG, layout, 42);
      expect(Array.from(a.start)).toEqual(Array.from(b.start));
      expect(Array.from(a.serverOf)).toEqual(Array.from(b.serverOf));
      expect(a.moves).toBe(b.moves);
    }
  });

  it('gives the same result whether stepped in slices or run in one go', () => {
    const shoppers = generateCustomers(DEFAULT_CONFIG, 13);
    const whole = run(DEFAULT_CONFIG, 'switching', 13, shoppers);
    const sliced = createSimulation(
      DEFAULT_CONFIG,
      'switching',
      shoppers,
      cashierSpeeds(DEFAULT_CONFIG, 13),
    );
    for (let t = 0; !sliced.done; t += 0.37) sliced.advanceTo(t);
    expect(Array.from(sliced.start)).toEqual(Array.from(whole.start));
    expect(Array.from(sliced.end)).toEqual(Array.from(whole.end));
  });

  it.each(LAYOUT_IDS)('serves every shopper exactly once (%s)', (layout) => {
    for (const choice of ['people', 'items', 'random'] as const) {
      for (const switching of [false, true]) {
        const config: StoreConfig = { ...DEFAULT_CONFIG, choice, switching, load: 0.92 };
        const sim = run(config, layout, 21);
        const { count, arrival, scanWork, fixedWork, items } = sim.customers;
        expect(sim.finished).toBe(count);
        expect(sim.startOrder).toHaveLength(count);
        expect(new Set(sim.startOrder).size).toBe(count);

        const busy: Array<Array<[number, number]>> = sim.servers.map(() => []);
        for (let u = 0; u < count; u++) {
          const server = sim.servers[sim.serverOf[u]];
          expect(sim.start[u]).toBeGreaterThanOrEqual(arrival[u]);
          // The time at the till is exactly the work the shopper brought, at that till's pace.
          expect(sim.end[u] - sim.start[u]).toBeCloseTo(
            scanWork[u] * server.scanScale + fixedWork[u],
            6,
          );
          expect(items[u]).toBeLessThanOrEqual(sim.lines[server.line].maxItems);
          busy[sim.serverOf[u]].push([sim.start[u], sim.end[u]]);
        }
        // No till serves two people at once.
        for (const spans of busy) {
          spans.sort((a, b) => a[0] - b[0]);
          for (let i = 1; i < spans.length; i++) {
            expect(spans[i][0]).toBeGreaterThanOrEqual(spans[i - 1][1] - 1e-9);
          }
        }
        for (const line of sim.lines) expect(line.waiting).toHaveLength(0);
      }
    }
  });

  it('never leaves a till idle while the shared line has someone in it', () => {
    const config: StoreConfig = { ...DEFAULT_CONFIG, load: 0.95, cashierSpread: 0.25 };
    const shoppers = generateCustomers(config, 4);
    const sim = createSimulation(config, 'shared', shoppers, cashierSpeeds(config, 4));
    let events = 0;
    while (sim.step()) {
      events++;
      const idle = sim.servers.some((server) => server.customer < 0);
      if (sim.lines[0].waiting.length > 0) expect(idle).toBe(false);
    }
    expect(events).toBe(2 * shoppers.count);
  });

  it('serves the shared line strictly in order of arrival', () => {
    const sim = run({ ...DEFAULT_CONFIG, load: 0.95 }, 'shared', 6);
    for (let i = 1; i < sim.startOrder.length; i++) {
      expect(sim.startOrder[i]).toBeGreaterThan(sim.startOrder[i - 1]);
    }
    expect(sim.overtakenCustomers).toBe(0);
  });

  it('never leaves a till idle next to a waiting shopper when everyone switches', () => {
    const config: StoreConfig = { ...DEFAULT_CONFIG, load: 0.95 };
    const sim = createSimulation(
      config,
      'switching',
      generateCustomers(config, 8),
      cashierSpeeds(config, 8),
    );
    while (sim.step()) {
      const waiting = sim.lines.some((line) => line.waiting.length > 0);
      const idle = sim.servers.some((server) => server.customer < 0);
      expect(waiting && idle).toBe(false);
      const lengths = sim.lines.map((_, i) => sim.lineLength(i));
      expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThanOrEqual(1);
    }
    expect(sim.moves).toBeGreaterThan(0);
  });

  it('counts overtaking the slow way too', () => {
    const sim = run({ ...DEFAULT_CONFIG, load: 0.9 }, 'express', 17);
    const { count } = sim.customers;
    let customers = 0;
    for (let u = 0; u < count; u++) {
      let passes = 0;
      for (let v = u + 1; v < count; v++) if (sim.start[v] < sim.start[u]) passes++;
      // Two shoppers who reach tills at the same instant are ordered by the event loop.
      expect(Math.abs(passes - sim.overtaken[u])).toBeLessThanOrEqual(1);
      if (sim.overtaken[u] > 0) customers++;
    }
    expect(sim.overtakenCustomers).toBe(customers);
    expect(summarise(sim).overtaken).toBe(customers);
  });

  it('makes every layout the same when there is one till', () => {
    for (const config of [
      { ...DEFAULT_CONFIG, tills: 1 },
      { ...DEFAULT_CONFIG, tills: 1, choice: 'random' as const, switching: true, load: 0.9 },
    ]) {
      const shoppers = generateCustomers(config, 31);
      const reference = run(config, 'shared', 31, shoppers);
      for (const layout of LAYOUT_IDS) {
        const sim = run(config, layout, 31, shoppers);
        expect(buildPlan(layout, config).servers).toHaveLength(1);
        expect(Array.from(sim.start)).toEqual(Array.from(reference.start));
        expect(Array.from(sim.end)).toEqual(Array.from(reference.end));
      }
    }
  });

  it('keeps big baskets out of the express till and off the kiosks', () => {
    const express = run(DEFAULT_CONFIG, 'express', 2);
    const self = run(DEFAULT_CONFIG, 'self', 2);
    let small = 0;
    for (let u = 0; u < express.customers.count; u++) {
      const items = express.customers.items[u];
      if (express.servers[express.serverOf[u]].kind === 'express') {
        expect(items).toBeLessThanOrEqual(DEFAULT_CONFIG.expressLimit);
        small++;
      }
      if (self.servers[self.serverOf[u]].kind === 'kiosk') {
        expect(items).toBeLessThanOrEqual(DEFAULT_CONFIG.expressLimit);
      }
    }
    expect(small).toBeGreaterThan(0);
    expect(self.servers.filter((server) => server.kind === 'kiosk')).toHaveLength(4);
    expect(self.servers.filter((server) => server.kind === 'till')).toHaveLength(4);
  });
});

describe('fairness', () => {
  it('a shared line spreads waits no wider than fixed separate lines, on average', () => {
    const spread = { shared: [] as number[], separate: [] as number[], blind: [] as number[] };
    const longest = { shared: [] as number[], separate: [] as number[], blind: [] as number[] };
    const range = { shared: [] as number[], separate: [] as number[], blind: [] as number[] };
    for (let seed = 1; seed <= 60; seed++) {
      const config: StoreConfig = { ...DEFAULT_CONFIG, switching: false };
      const shoppers = generateCustomers(config, seed);
      for (const layout of ['shared', 'separate', 'blind'] as const) {
        const sim = run(config, layout, seed, shoppers);
        const summary = summarise(sim);
        const waits = waitsOf(sim);
        spread[layout].push(summary.spread);
        longest[layout].push(summary.longest);
        range[layout].push(Math.max(...waits) - Math.min(...waits));
      }
    }
    for (const other of ['separate', 'blind'] as const) {
      expect(mean(spread.shared)).toBeLessThanOrEqual(mean(spread[other]));
      expect(mean(longest.shared)).toBeLessThanOrEqual(mean(longest[other]));
      expect(mean(range.shared)).toBeLessThanOrEqual(mean(range[other]));
    }
  });
});

describe('the long run', () => {
  it('reports the same figures as a plain run over the same shoppers', () => {
    const config: StoreConfig = { ...DEFAULT_CONFIG };
    const result = runLongRun(config, 'separate', 3, { customers: 4000, warmup: 500 });
    const sim = run(config, 'separate', 3, generateCustomers(config, 3, 4500));
    const waits: number[] = [];
    let overtaken = 0;
    for (let u = 500; u < 4500; u++) {
      waits.push(sim.start[u] - sim.customers.arrival[u]);
      if (sim.overtaken[u] > 0) overtaken++;
    }
    expect(result.done).toBe(true);
    expect(result.count).toBe(4000);
    expect(result.mean).toBeCloseTo(mean(waits), 8);
    expect(result.longest).toBeCloseTo(Math.max(...waits), 8);
    expect(result.overtaken).toBeCloseTo(overtaken / 4000, 12);
    const waited = waits.filter((wait) => wait > 0).length;
    expect(result.histogram.reduce((sum, n) => sum + n, 0)).toBe(waited);
    expect(result.noWait).toBeCloseTo(1 - waited / 4000, 12);
    waits.sort((a, b) => a - b);
    expect(Math.abs(result.median - waits[2000])).toBeLessThanOrEqual(1);
    expect(Math.abs(result.p95 - waits[3800])).toBeLessThanOrEqual(1);
  });

  it('reports progress along the way', () => {
    const seen: number[] = [];
    runLongRun(DEFAULT_CONFIG, 'shared', 1, {
      customers: 3000,
      warmup: 100,
      every: 1000,
      onProgress: (result) => seen.push(result.count),
    });
    expect(seen).toEqual([1000, 2000, 3000]);
  });
});
