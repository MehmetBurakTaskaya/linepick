/**
 * Prints the figures quoted in the README.
 * Usage: npm run measure -- [seeds for the long runs] [seeds for the one-hour runs]
 */
import {
  DEFAULT_CONFIG,
  LAYOUTS,
  LAYOUT_IDS,
  cashierSpeeds,
  createSimulation,
  erlangC,
  generateCustomers,
  runLongRun,
  serviceMoments,
  summarise,
  theoryFor,
  type LayoutId,
  type LongRunResult,
  type StoreConfig,
} from '../src/sim';

const longSeeds = Number(process.argv[2] ?? 20);
const hourSeeds = Number(process.argv[3] ?? 1000);
const CUSTOMERS = 200_000;
const WARMUP = 5_000;

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
const sd = (values: number[]) => {
  const m = mean(values);
  return Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1));
};
const secs = (value: number, width = 7) => value.toFixed(1).padStart(width);
const pct = (value: number) => `${(value * 100).toFixed(1)}%`.padStart(7);

interface Averages {
  mean: number;
  /** Standard error of the mean across seeds. */
  error: number;
  median: number;
  p95: number;
  p99: number;
  longest: number;
  noWait: number;
  overtaken: number;
}

function longRuns(config: StoreConfig, layout: LayoutId): Averages {
  const runs: LongRunResult[] = [];
  for (let seed = 1; seed <= longSeeds; seed++) {
    runs.push(runLongRun(config, layout, seed, { customers: CUSTOMERS, warmup: WARMUP }));
  }
  const pick = (key: keyof LongRunResult) => mean(runs.map((run) => run[key] as number));
  return {
    mean: pick('mean'),
    error: sd(runs.map((run) => run.mean)) / Math.sqrt(runs.length),
    median: pick('median'),
    p95: pick('p95'),
    p99: pick('p99'),
    longest: Math.max(...runs.map((run) => run.longest)),
    noWait: pick('noWait'),
    overtaken: pick('overtaken'),
  };
}

function table(title: string, config: StoreConfig, layouts: LayoutId[] = LAYOUT_IDS): void {
  console.log(`\n${title}`);
  console.log(
    `${'layout'.padEnd(34)}   mean  ± s.e.  median     p95     p99  longest  no wait  overtaken  formula`,
  );
  for (const layout of layouts) {
    const a = longRuns(config, layout);
    // The cashiers differ from seed to seed, and with them what the formula predicts.
    const theories = Array.from({ length: longSeeds }, (_, i) =>
      theoryFor(layout, config, cashierSpeeds(config, i + 1)),
    );
    const kind = theories[0]?.kind;
    const predicted = mean(theories.map((theory) => theory?.wait ?? NaN));
    console.log(
      `${LAYOUTS[layout].name.padEnd(34)}${secs(a.mean)}${secs(a.error)}${secs(a.median, 8)}${secs(a.p95, 8)}${secs(a.p99, 8)}${secs(a.longest, 9)}${pct(a.noWait).padStart(9)}${pct(a.overtaken).padStart(11)}` +
        (kind ? `  ${predicted.toFixed(1)} (${kind})` : ''),
    );
  }
}

const moments = serviceMoments(DEFAULT_CONFIG);
console.log(
  `Long runs: ${longSeeds} seeds x ${CUSTOMERS} shoppers after ${WARMUP} warm-up. One-hour runs: ${hourSeeds} seeds. Times in seconds.`,
);
console.log(
  `Default service time: mean ${moments.mean.toFixed(1)} s, CV ${Math.sqrt(moments.second / moments.mean ** 2 - 1).toFixed(2)}.`,
);

table('1. Default settings, long run', DEFAULT_CONFIG);

// The one-hour runs the page shows: how often does each layout come out ahead?
{
  const trio: LayoutId[] = ['separate', 'shared', 'express'];
  const means: number[][] = trio.map(() => []);
  const longest: number[][] = trio.map(() => []);
  const overtaken: number[][] = trio.map(() => []);
  let sharedBeatsSeparate = 0;
  let sharedLongestShorter = 0;
  let expressWorst = 0;
  for (let seed = 1; seed <= hourSeeds; seed++) {
    const shoppers = generateCustomers(DEFAULT_CONFIG, seed);
    const speeds = cashierSpeeds(DEFAULT_CONFIG, seed);
    const results = trio.map((layout) => {
      const sim = createSimulation(DEFAULT_CONFIG, layout, shoppers, speeds);
      sim.runToEnd();
      return summarise(sim);
    });
    results.forEach((summary, i) => {
      means[i].push(summary.mean);
      longest[i].push(summary.longest);
      overtaken[i].push(summary.overtaken / summary.count);
    });
    if (results[1].mean < results[0].mean) sharedBeatsSeparate++;
    if (results[1].longest < results[0].longest) sharedLongestShorter++;
    if (results[2].mean > Math.max(results[0].mean, results[1].mean)) expressWorst++;
  }
  console.log('\n2. Default settings, one hour of arrivals');
  trio.forEach((layout, i) => {
    console.log(
      `${LAYOUTS[layout].name.padEnd(34)} mean ${secs(mean(means[i]))}  longest ${secs(mean(longest[i]))}  overtaken ${pct(mean(overtaken[i]))}`,
    );
  });
  console.log(
    `shared beats separate on mean in ${sharedBeatsSeparate} of ${hourSeeds} hours, on longest wait in ${sharedLongestShorter}; express is the slowest of the three in ${expressWorst}`,
  );
}

// Who gains from an express till? Waits split by basket size, in each layout.
{
  console.log('\n3. Express till: waits by basket size (long run, seeds pooled)');
  const split = (config: StoreConfig, layout: LayoutId) => {
    const sums = [0, 0];
    const counts = [0, 0];
    for (let seed = 1; seed <= longSeeds; seed++) {
      const shoppers = generateCustomers(config, seed, CUSTOMERS + WARMUP);
      const sim = createSimulation(config, layout, shoppers, cashierSpeeds(config, seed));
      sim.runToEnd();
      for (let u = WARMUP; u < shoppers.count; u++) {
        const group = shoppers.items[u] <= config.expressLimit ? 0 : 1;
        sums[group] += sim.start[u] - shoppers.arrival[u];
        counts[group]++;
      }
    }
    return {
      small: sums[0] / counts[0],
      big: sums[1] / counts[1],
      share: counts[0] / (counts[0] + counts[1]),
      all: (sums[0] + sums[1]) / (counts[0] + counts[1]),
    };
  };
  for (const layout of ['separate', 'shared', 'express'] as const) {
    const r = split(DEFAULT_CONFIG, layout);
    console.log(
      `${LAYOUTS[layout].name.padEnd(34)} small baskets (${pct(r.share).trim()}) ${secs(r.small)}  bigger ${secs(r.big)}  all ${secs(r.all)}`,
    );
  }
  for (const expressLimit of [5, 10, 15, 20, 25]) {
    const config = { ...DEFAULT_CONFIG, expressLimit };
    const r = split(config, 'express');
    console.log(
      `limit ${String(expressLimit).padStart(2)}: eligible ${pct(r.share)}  small ${secs(r.small)}  bigger ${secs(r.big)}  all ${secs(r.all)}`,
    );
  }
  for (const choice of ['items'] as const) {
    const r = split({ ...DEFAULT_CONFIG, choice }, 'express');
    console.log(
      `limit 10, joining by items: small ${secs(r.small)}  bigger ${secs(r.big)}  all ${secs(r.all)}`,
    );
  }
}

table('4. Shoppers count items instead of people', { ...DEFAULT_CONFIG, choice: 'items' }, [
  'separate',
  'shared',
  'express',
  'self',
]);

// The formulas, where they apply.
{
  const textbook: StoreConfig = {
    ...DEFAULT_CONFIG,
    basketShape: 'memoryless',
    cashierSpread: 0,
    slowShare: 0,
  };
  table('5. Textbook case: exponential service, identical cashiers', textbook, [
    'blind',
    'separate',
    'switching',
    'shared',
  ]);
  console.log(
    `Erlang C chance of waiting: ${pct(erlangC(textbook.tills, textbook.load * textbook.tills))}`,
  );

  console.log('\n6. Shared line: scaled Erlang C against the simulation, identical cashiers');
  for (const basketSpread of [0, 0.4, 0.8, 1.2]) {
    const config: StoreConfig = { ...DEFAULT_CONFIG, cashierSpread: 0, basketSpread };
    const theory = theoryFor('shared', config, cashierSpeeds(config, 1))!;
    const a = longRuns(config, 'shared');
    console.log(
      `basket spread ${basketSpread.toFixed(1)}: service CV ${Math.sqrt(theory.scv!).toFixed(2)}  Erlang C ${secs(theory.erlang!)}  scaled ${secs(theory.wait)}  simulated ${secs(a.mean)} ± ${a.error.toFixed(1)}`,
    );
  }
}

console.log('\n7. Load sweep, long run: mean wait and 99th percentile');
for (const load of [0.6, 0.7, 0.8, 0.85, 0.9, 0.95]) {
  const config = { ...DEFAULT_CONFIG, load };
  const cells = (['separate', 'shared', 'switching'] as const).map((layout) => {
    const a = longRuns(config, layout);
    return `${layout} ${secs(a.mean)} /${secs(a.p99)} (${pct(a.overtaken).trim()})`;
  });
  console.log(`load ${load.toFixed(2)}: ${cells.join('   ')}`);
}
