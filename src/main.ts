import './styles.css';
import {
  KIOSKS,
  KIOSK_SCAN_FACTOR,
  LAYOUTS,
  LAYOUT_IDS,
  PAY_CV,
  SLOW_MEAN,
  cashierSpeeds,
  createSimulation,
  generateCustomers,
  summarise,
  theoryFor,
  type Customers,
  type LayoutId,
  type LongRunResult,
  type Simulation,
  type Theory,
  type WaitSummary,
} from './sim';
import { buildSettings } from './ui/controls';
import {
  clock,
  decimal,
  duration,
  niceCeil,
  ordinal,
  percent,
  plural,
  thousands,
} from './ui/format';
import { LaneView, binWaits, type WaitBins } from './ui/laneview';
import { density, drawRun, type Density } from './ui/longrunview';
import {
  DEFAULT_STATE,
  SPEEDS,
  cloneState,
  decodeState,
  encodeState,
  type AppState,
} from './ui/state';
import { initTheme, readPalette, type Palette } from './ui/theme';
import type { LongRunRequest } from './worker/longrun.worker';

/** Shoppers per layout in the long run, and how many of the first are left out. */
const LONG_CUSTOMERS = 500_000;
const LONG_WARMUP = 5_000;
const POSITIONS = ['top', 'middle', 'bottom'];

interface Lane {
  select: HTMLSelectElement;
  blurb: HTMLElement;
  average: HTMLElement;
  rank: HTMLElement;
  now: HTMLElement;
  median: HTMLElement;
  p95: HTMLElement;
  longest: HTMLElement;
  passed: HTMLElement;
  fate: HTMLElement;
  fateText: HTMLElement;
  fateWait: HTMLElement;
  fateTill: HTMLElement;
  view: LaneView;
  sim: Simulation;
  summary: WaitSummary;
  bins: WaitBins;
  /** What the cached summary and bins were computed from. */
  stamp: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let state: AppState = decodeState(window.location.search);
let palette: Palette = readPalette();
let shoppers: Customers = generateCustomers(state.config, state.seed);
let playing = !reducedMotion.matches;
let simTime = 0;
let lastFrame = 0;
let needsDraw = true;
let snapNext = true;
let verdictShown = false;
let frames = 0;
let axisMax = 120;

// ---------------------------------------------------------------------------------------
// Lanes

const lanesRoot = $('lanes');

function build(index: number): Simulation {
  return createSimulation(
    state.config,
    state.lanes[index],
    shoppers,
    cashierSpeeds(state.config, state.seed),
  );
}

const lanes: Lane[] = state.lanes.map((layout, index) => {
  const article = document.createElement('article');
  article.className = 'lane';
  article.innerHTML = `
    <header class="lane-head">
      <label class="lane-pick">
        <span class="visually-hidden">Queue layout for the ${POSITIONS[index]} shop</span>
        <select></select>
      </label>
      <p class="lane-blurb"></p>
      <div class="lane-read">
        <div class="lane-time">
          <span class="lane-rank"></span><output></output><span class="lane-unit">average wait</span>
        </div>
        <span class="lane-now"></span>
      </div>
    </header>
    <dl class="lane-stats">
      <div><dt>Half waited under</dt><dd data-stat="median"></dd></div>
      <div><dt>1 in 20 waited over</dt><dd data-stat="p95"></dd></div>
      <div><dt>Longest wait</dt><dd data-stat="longest"></dd></div>
      <div><dt>Got overtaken</dt><dd data-stat="passed"></dd></div>
    </dl>
    <canvas class="lane-view" role="img"></canvas>
    <div class="lane-fate" hidden>
      <p class="fate-text"></p>
      <div class="fate-bar" aria-hidden="true"><span class="fate-wait"></span><span class="fate-till"></span></div>
    </div>`;
  lanesRoot.append(article);

  const select = article.querySelector('select')!;
  for (const id of LAYOUT_IDS) select.add(new Option(LAYOUTS[id].name, id, false, id === layout));
  select.addEventListener('change', () => {
    state.lanes[index] = select.value as LayoutId;
    restartAndPlay();
  });

  const canvas = article.querySelector<HTMLCanvasElement>('.lane-view')!;
  const part = <T extends HTMLElement = HTMLElement>(selector: string) =>
    article.querySelector<T>(selector)!;
  const sim = build(index);
  const lane: Lane = {
    select,
    blurb: part('.lane-blurb'),
    average: part('.lane-time output'),
    rank: part('.lane-rank'),
    now: part('.lane-now'),
    median: part('[data-stat="median"]'),
    p95: part('[data-stat="p95"]'),
    longest: part('[data-stat="longest"]'),
    passed: part('[data-stat="passed"]'),
    fate: part('.lane-fate'),
    fateText: part('.fate-text'),
    fateWait: part('.fate-wait'),
    fateTill: part('.fate-till'),
    view: new LaneView(canvas),
    sim,
    summary: summarise(sim),
    bins: binWaits(sim, axisMax),
    stamp: '',
  };

  const under = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    return lane.view.customerAt(event.clientX - box.left, event.clientY - box.top);
  };
  canvas.addEventListener('pointermove', (event) => {
    canvas.style.cursor = under(event) >= 0 ? 'pointer' : '';
  });
  canvas.addEventListener('pointerdown', (event) => {
    const shopper = under(event);
    if (shopper >= 0) follow(shopper);
  });
  return lane;
});

/** A layout's name inside a sentence, told apart by position when two lanes share one. */
function lanePhrase(index: number): string {
  const layout = state.lanes[index];
  const twins = state.lanes.filter((other) => other === layout).length > 1;
  return LAYOUTS[layout].phrase + (twins ? ` (${POSITIONS[index]})` : '');
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function allDone(): boolean {
  return lanes.every((lane) => lane.sim.done);
}

function restart(): void {
  shoppers = generateCustomers(state.config, state.seed);
  if (state.follow >= shoppers.count) state.follow = -1;
  lanes.forEach((lane, index) => {
    lane.sim = build(index);
    lane.stamp = '';
    lane.view.reset();
    lane.select.value = state.lanes[index];
    lane.blurb.textContent = LAYOUTS[state.lanes[index]].blurb;
    lane.rank.textContent = '';
    delete lane.rank.dataset.rank;
    lane.view.canvas.setAttribute(
      'aria-label',
      `Checkout floor seen from above with ${lanePhrase(index)}, and the waits so far`,
    );
  });
  simTime = 0;
  verdictShown = false;
  needsDraw = true;
  snapNext = true;
  refreshStats();
  renderVerdict();
  updateReadouts();
  syncTransport();
  syncUrl();
  refreshLongRun();
}

function skipToEnd(): void {
  for (const lane of lanes) lane.sim.runToEnd();
  simTime = Math.max(...lanes.map((lane) => lane.sim.time));
  playing = false;
  needsDraw = true;
  snapNext = true;
  syncTransport();
}

/** Recomputes summaries and bars for lanes where someone new has reached a till. */
function refreshStats(): void {
  let longest = 0;
  for (const lane of lanes) {
    const stamp = `${lane.sim.started}/${lane.sim.overtakenCustomers}`;
    if (stamp !== lane.stamp) lane.summary = summarise(lane.sim);
    longest = Math.max(longest, lane.summary.longest);
  }
  const nextMax = niceCeil(Math.max(120, longest));
  for (const lane of lanes) {
    const stamp = `${lane.sim.started}/${lane.sim.overtakenCustomers}`;
    if (stamp !== lane.stamp || nextMax !== axisMax) lane.bins = binWaits(lane.sim, nextMax);
    lane.stamp = stamp;
  }
  axisMax = nextMax;
}

function updateReadouts(): void {
  const done = allDone();
  const ranked = lanes.map((lane) => lane.summary.mean).sort((a, b) => a - b);

  for (const lane of lanes) {
    const { sim, summary } = lane;
    const total = sim.customers.count;
    lane.average.textContent = clock(summary.mean);
    const waiting = sim.arrived - sim.started;
    lane.now.textContent = done
      ? `${thousands(total)} served, ${thousands(Math.round(summary.noWait * summary.count))} without waiting`
      : `${thousands(sim.started)} of ${thousands(total)} served, ${thousands(waiting)} in line`;
    const none = summary.count === 0;
    lane.median.textContent = none ? '—' : duration(summary.median);
    lane.p95.textContent = none ? '—' : duration(summary.p95);
    lane.longest.textContent = none ? '—' : duration(summary.longest);
    lane.passed.textContent = none
      ? '—'
      : summary.overtaken === 0
        ? 'nobody'
        : `${thousands(summary.overtaken)} of ${thousands(summary.count)}`;
    if (done) {
      const rank = ranked.findIndex((mean) => Math.abs(mean - summary.mean) < 1e-9);
      lane.rank.textContent = ordinal(rank);
      lane.rank.dataset.rank = String(rank);
    }
  }
  $('clock').textContent = clock(Math.min(simTime, Math.max(...lanes.map((l) => l.sim.time))));
  updateFates();
}

function renderVerdict(): void {
  const line = $('verdict-line');
  const detail = $('verdict-detail');

  if (!allDone()) {
    line.dataset.pending = '';
    line.textContent = `The verdict lands when the last of the ${thousands(shoppers.count)} shoppers has paid.`;
    detail.textContent = '';
    return;
  }
  delete line.dataset.pending;

  const order = lanes.map((_, index) => index);
  order.sort((p, q) => lanes[p].summary.mean - lanes[q].summary.mean);
  const [first, second, last] = order.map((index) => lanes[index].summary);

  if (last.mean - first.mean < 0.5) {
    line.textContent = `A dead heat: ${duration(first.mean)} of waiting on average, whatever the layout.`;
    detail.textContent =
      state.config.tills === 1
        ? 'With one till there is only one way to queue.'
        : 'Every lane sent every shopper to the same till at the same moment.';
    return;
  }

  // Two averages a few seconds apart are the same average, as far as one hour can tell.
  const tied = second.mean - first.mean < Math.max(2, 0.05 * first.mean);
  line.textContent = tied
    ? `${capital(lanePhrase(order[0]))} and ${lanePhrase(order[1])} tied on average wait: about ${duration(first.mean)}.`
    : `${capital(lanePhrase(order[0]))} had the shortest average wait: ${duration(first.mean)}.`;

  const list = (parts: string[]) =>
    parts.length < 2
      ? parts.join('')
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const sentences = [
    `The unluckiest shopper waited ${list(
      order.map((index) => `${duration(lanes[index].summary.longest)} with ${lanePhrase(index)}`),
    )}.`,
  ];
  const fairness = order.map((index) => {
    const n = lanes[index].summary.overtaken;
    return `${n === 0 ? 'nobody' : thousands(n)} with ${lanePhrase(index)}`;
  });
  sentences.push(
    `Of ${thousands(shoppers.count)} shoppers, those who watched a later arrival go first: ${list(fairness)}.`,
  );
  sentences.push(
    'This is one hour of luck; the panel below runs the same comparison for much longer.',
  );
  detail.textContent = sentences.join(' ');
}

// ---------------------------------------------------------------------------------------
// Following one shopper

const followButton = $<HTMLButtonElement>('follow');

function tillName(sim: Simulation, server: number): string {
  const { kind } = sim.servers[server];
  if (kind === 'kiosk') return 'a self-checkout kiosk';
  if (kind === 'express') return 'the express till';
  return `till ${sim.plan.servers[server].cashier + 1}`;
}

function follow(shopper: number): void {
  state.follow = shopper;
  needsDraw = true;
  updateFates();
  syncTransport();
  syncUrl();
}

/** Picks someone worth watching: the next to arrive, or afterwards the one whose three fates differ most. */
function toggleFollow(): void {
  if (state.follow >= 0) return follow(-1);
  const arrived = lanes[0].sim.arrived;
  if (arrived < shoppers.count) return follow(arrived);
  let best = 0;
  let widest = -1;
  for (let u = 0; u < shoppers.count; u++) {
    const waits = lanes.map((lane) => lane.sim.start[u] - shoppers.arrival[u]);
    const gap = Math.max(...waits) - Math.min(...waits);
    if (gap > widest) {
      widest = gap;
      best = u;
    }
  }
  follow(best);
}

function updateFates(): void {
  const u = state.follow;
  const on = u >= 0 && u < shoppers.count;
  // One scale for the three bars: the longest any version of this shopper spends in the shop.
  let scale = 1;
  if (on) {
    for (const { sim } of lanes) {
      const until = Number.isNaN(sim.end[u]) ? sim.time : sim.end[u];
      scale = Math.max(scale, until - shoppers.arrival[u]);
    }
  }

  for (const lane of lanes) {
    lane.fate.hidden = !on;
    if (!on) continue;
    const { sim } = lane;
    const arrival = shoppers.arrival[u];
    const who = `Shopper ${u + 1}, ${plural(shoppers.items[u], 'item')}`;
    const passes = sim.overtaken[u];
    const passed = passes === 0 ? '' : ` ${plural(passes, 'later arrival')} went first.`;
    let text: string;
    let wait = 0;
    let till = 0;

    if (sim.time < arrival) {
      text = `${who}: arrives in ${duration(arrival - sim.time)}.`;
    } else if (Number.isNaN(sim.start[u])) {
      wait = sim.time - arrival;
      const line = sim.lines[sim.lineOf[u]];
      const ahead = line.waiting.indexOf(u);
      text =
        `${who}: in line for ${duration(wait)}, ` +
        (ahead === 0 ? 'next to go.' : `${plural(ahead, 'person', 'people')} ahead.`) +
        passed;
    } else {
      wait = sim.start[u] - arrival;
      const waited = wait < 1e-9 ? 'walked straight up to' : `waited ${duration(wait)} for`;
      if (Number.isNaN(sim.end[u])) {
        till = sim.time - sim.start[u];
        text = `${who}: ${waited} ${tillName(sim, sim.serverOf[u])}, being served.${passed}`;
      } else {
        till = sim.end[u] - sim.start[u];
        text = `${who}: ${waited} ${tillName(sim, sim.serverOf[u])}, then ${duration(till)} there.${passed}`;
      }
    }
    lane.fateText.textContent = text;
    lane.fateWait.style.width = `${(wait / scale) * 100}%`;
    lane.fateTill.style.width = `${(till / scale) * 100}%`;
  }
}

// ---------------------------------------------------------------------------------------
// Drawing

function draw(dt: number): boolean {
  refreshStats();
  const peak = Math.max(...lanes.map((lane) => lane.bins.peak));
  const snap = snapNext || reducedMotion.matches;
  snapNext = false;
  let moving = false;
  for (const lane of lanes) {
    const still = lane.view.draw({
      sim: lane.sim,
      palette,
      bins: lane.bins,
      summary: lane.summary,
      axisMax,
      peak,
      follow: state.follow,
      dt,
      snap,
    });
    moving = still || moving;
  }
  return moving;
}

function frame(now: number): void {
  const elapsed = Math.min(100, now - lastFrame);
  lastFrame = now;

  if (playing) {
    simTime += (elapsed / 1000) * state.speed;
    for (const lane of lanes) lane.sim.advanceTo(simTime);
    needsDraw = true;
  }

  if (needsDraw) {
    // Dots keep gliding to their places for a moment after the simulation has paused.
    needsDraw = draw(elapsed / 1000);
    const done = allDone();
    // Ten updates a second is as fast as the figures can be read.
    if (done || !playing || frames++ % 6 === 0) updateReadouts();
    if (done && !verdictShown) {
      verdictShown = true;
      playing = false;
      renderVerdict();
      syncTransport();
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------------------
// Transport

const playButton = $<HTMLButtonElement>('play');
const seedInput = $<HTMLInputElement>('seed');
const speedOutput = $('speed');

function syncTransport(): void {
  const done = allDone();
  playButton.textContent = playing ? 'Pause' : done ? 'Replay' : 'Play';
  speedOutput.textContent = `${state.speed}×`;
  seedInput.value = String(state.seed);
  $<HTMLButtonElement>('slower').disabled = state.speed === SPEEDS[0];
  $<HTMLButtonElement>('faster').disabled = state.speed === SPEEDS[SPEEDS.length - 1];
  $<HTMLButtonElement>('skip').disabled = done;
  followButton.textContent = state.follow >= 0 ? 'Stop following' : 'Follow a shopper';
}

function togglePlay(): void {
  if (allDone()) {
    restart();
    playing = true;
  } else {
    playing = !playing;
  }
  needsDraw = true;
  syncTransport();
}

function restartAndPlay(): void {
  restart();
  playing = !reducedMotion.matches;
  syncTransport();
}

function changeSpeed(direction: 1 | -1): void {
  const index = SPEEDS.indexOf(state.speed as (typeof SPEEDS)[number]);
  state.speed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, index + direction))];
  syncTransport();
  syncUrl();
}

function newSeed(): void {
  state.seed = Math.floor(Math.random() * 1_000_000);
  state.follow = -1;
  restartAndPlay();
}

playButton.addEventListener('click', togglePlay);
$('restart').addEventListener('click', restartAndPlay);
followButton.addEventListener('click', toggleFollow);
$('skip').addEventListener('click', skipToEnd);
$('slower').addEventListener('click', () => changeSpeed(-1));
$('faster').addEventListener('click', () => changeSpeed(1));
$('reseed').addEventListener('click', newSeed);
seedInput.addEventListener('change', () => {
  const value = Math.round(Number(seedInput.value));
  state.seed = Number.isFinite(value) ? Math.min(999999, Math.max(0, value)) : state.seed;
  state.follow = -1;
  restartAndPlay();
});

// ---------------------------------------------------------------------------------------
// Settings and presets

const settings = buildSettings(
  $('settings'),
  () => state,
  () => {
    // Hints quote figures that depend on other fields (shoppers a minute, time per shopper).
    settings.sync(state);
    // Dragging a slider on a finished run should show the new run, not a frozen last frame.
    restartAndPlay();
  },
);

function applyState(next: AppState): void {
  state = next;
  settings.sync(state);
  restartAndPlay();
}

$('reset').addEventListener('click', () => {
  const next = cloneState(DEFAULT_STATE);
  next.lanes = [...state.lanes];
  next.seed = state.seed;
  next.speed = state.speed;
  applyState(next);
});

const PRESETS: Record<string, (next: AppState) => void> = {
  default: () => {},
  eyes: (next) => {
    next.lanes = ['blind', 'separate', 'switching'];
  },
  textbook: (next) => {
    // Exponential service and identical cashiers: the one setting where the formulas are exact.
    next.lanes = ['blind', 'separate', 'shared'];
    next.config.basketShape = 'memoryless';
    next.config.cashierSpread = 0;
    next.config.slowShare = 0;
  },
  items: (next) => {
    next.config.choice = 'items';
  },
  kiosks: (next) => {
    next.lanes = ['separate', 'shared', 'self'];
  },
  saturday: (next) => {
    next.config.load = 0.95;
  },
  one: (next) => {
    next.config.tills = 1;
    next.config.load = 0.8;
  },
};

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
  button.addEventListener('click', () => {
    const next = cloneState(DEFAULT_STATE);
    next.speed = state.speed;
    PRESETS[button.dataset.preset!](next);
    applyState(next);
    $('stage').scrollIntoView({ block: 'start', behavior: 'auto' });
  });
}

$('copy-link').addEventListener('click', async () => {
  const button = $('copy-link');
  const original = 'Copy link to this setup';
  window.history.replaceState(null, '', `?${encodeState(state)}`);
  try {
    await navigator.clipboard.writeText(window.location.href);
    button.textContent = 'Link copied';
  } catch {
    button.textContent = 'Copy it from the address bar';
  }
  window.setTimeout(() => (button.textContent = original), 2000);
});

const settingsDetails = $<HTMLDetailsElement>('settings-details');
const wide = window.matchMedia('(min-width: 62rem)');
settingsDetails.open = wide.matches;
wide.addEventListener('change', () => {
  if (wide.matches) settingsDetails.open = true;
});

let urlTimer = 0;
function syncUrl(): void {
  window.clearTimeout(urlTimer);
  // Debounced, or dragging a slider runs into the browser's limit on history updates.
  urlTimer = window.setTimeout(() => {
    window.history.replaceState(null, '', `?${encodeState(state)}`);
  }, 200);
}

// ---------------------------------------------------------------------------------------
// The long run

const runsRoot = $('runs');
const longStatus = $('long-status');
const longSummary = $('long-summary');
$('long-count').textContent = thousands(LONG_CUSTOMERS);
$('long-warmup').textContent = thousands(LONG_WARMUP);

const NUMBERS: Array<[key: string, label: string]> = [
  ['mean', 'Average wait'],
  ['median', 'Median'],
  ['p95', '19 in 20 under'],
  ['p99', '99 in 100 under'],
  ['longest', 'Longest'],
  ['nowait', 'No wait at all'],
  ['overtaken', 'Got overtaken'],
  ['theory', 'Formula'],
];

const runs = lanes.map(() => {
  const figure = document.createElement('figure');
  figure.className = 'run';
  figure.innerHTML = `
    <figcaption>
      <span class="run-name"></span>
      <dl class="run-numbers">
        ${NUMBERS.map(([key, label]) => `<div><dt>${label}</dt><dd data-number="${key}">—</dd></div>`).join('')}
      </dl>
    </figcaption>
    <canvas role="img"></canvas>`;
  runsRoot.append(figure);
  const numbers = Object.fromEntries(
    NUMBERS.map(([key]) => [key, figure.querySelector<HTMLElement>(`[data-number="${key}"]`)!]),
  );
  return {
    name: figure.querySelector<HTMLElement>('.run-name')!,
    canvas: figure.querySelector<HTMLCanvasElement>('canvas')!,
    numbers,
    result: null as LongRunResult | null,
    density: null as Density | null,
    theory: null as Theory | null,
    layout: 'shared' as LayoutId,
    worker: null as Worker | null,
  };
});

let longKey = '';
let longRunning = false;

/** Everything the long run depends on. The length of the opening hours is not part of it. */
function longKeyNow(): string {
  return JSON.stringify([state.lanes, { ...state.config, duration: 0 }, state.seed]);
}

function theoryText(theory: Theory | null): string {
  if (!theory) return 'none for this layout';
  if (!Number.isFinite(theory.wait)) return 'no steady state';
  if (theory.kind === 'erlang') return `${duration(theory.wait)} (Erlang C, exact)`;
  if (theory.kind === 'pk') return `${duration(theory.wait)} (Pollaczek–Khinchine, exact)`;
  return `about ${duration(theory.wait)} (Erlang C gives ${duration(theory.erlang!)}, scaled for these baskets)`;
}

function drawRuns(): void {
  const finished = runs.filter((run) => run.result && run.result.count > 0);
  // The axis ends where all but one in a hundred have been served, in the slowest layout.
  const reach = Math.max(60, ...finished.map((run) => run.result!.p99));
  const longAxis = Math.min(3600, niceCeil(reach * 1.05));
  const maxBars = Math.max(30, Math.min(140, Math.floor(runs[0].canvas.clientWidth / 6)));
  for (const run of runs) run.density = run.result ? density(run.result, longAxis, maxBars) : null;
  const peak = Math.max(0, ...runs.map((run) => run.density?.peak ?? 0));
  for (const run of runs) {
    drawRun(run.canvas, {
      result: run.result,
      density: run.density,
      axisMax: longAxis,
      peak,
      theory: run.theory?.wait ?? null,
      palette,
    });
  }
}

function describeRuns(): void {
  runs.forEach((run, index) => {
    const twins = runs.filter((other) => other.layout === run.layout).length > 1;
    run.name.textContent = LAYOUTS[run.layout].name + (twins ? ` (${POSITIONS[index]})` : '');
    const r = run.result;
    const n = run.numbers;
    n.theory.textContent = theoryText(run.theory);
    if (!r || r.count === 0) {
      for (const [key] of NUMBERS) if (key !== 'theory') n[key].textContent = '—';
      return;
    }
    n.mean.textContent =
      duration(r.mean) + (Number.isNaN(r.error) ? '' : ` ± ${duration(Math.max(1, r.error))}`);
    n.median.textContent = duration(r.median);
    n.p95.textContent = duration(r.p95);
    n.p99.textContent = duration(r.p99);
    n.longest.textContent = duration(r.longest);
    n.nowait.textContent = percent(r.noWait);
    n.overtaken.textContent = r.overtaken === 0 ? 'nobody' : percent(r.overtaken);
    run.canvas.setAttribute(
      'aria-label',
      `Distribution of waits with ${LAYOUTS[run.layout].phrase}: average ${duration(r.mean)}, median ${duration(r.median)}, 99 in 100 under ${duration(r.p99)}.`,
    );
  });
}

/** Says in words what the three long runs show, and how far the differences can be trusted. */
function summariseRuns(): string {
  const done = runs.every((run) => run.result?.done);
  if (!done) return '';
  const order = runs.map((_, index) => index);
  order.sort((p, q) => runs[p].result!.mean - runs[q].result!.mean);
  const label = (index: number) => runs[index].name.textContent!.toLowerCase();
  const res = (index: number) => runs[index].result!;
  const parts: string[] = [];

  const [a, b, c] = order;
  // Two means are told apart only if they differ by more than their combined error bars.
  const apart = (p: number, q: number) =>
    Math.abs(res(p).mean - res(q).mean) > 2 * Math.hypot(res(p).error, res(q).error);
  if (!apart(a, c)) {
    parts.push(
      `On average the three cannot be told apart: ${order.map((i) => duration(res(i).mean)).join(', ')}, each give or take a few seconds.`,
    );
  } else if (!apart(a, b)) {
    parts.push(
      `On average wait, ${label(a)} (${duration(res(a).mean)}) and ${label(b)} (${duration(res(b).mean)}) are too close to call; ${label(c)} is behind at ${duration(res(c).mean)}.`,
    );
  } else {
    parts.push(
      `${capital(label(a))} has the shortest average wait at ${duration(res(a).mean)}, ` +
        `then ${label(b)} at ${duration(res(b).mean)}` +
        (apart(b, c)
          ? ` and ${label(c)} at ${duration(res(c).mean)}.`
          : `, with ${label(c)} level at ${duration(res(c).mean)}.`),
    );
  }

  const tail = [...order].sort((p, q) => res(p).p99 - res(q).p99);
  parts.push(
    `The bad days differ more: one shopper in a hundred waits longer than ${tail
      .map((i) => `${duration(res(i).p99)} with ${label(i)}`)
      .join(', ')}.`,
  );

  const fair = [...order].sort((p, q) => res(p).overtaken - res(q).overtaken);
  parts.push(
    `Overtaken by someone who came later: ${fair
      .map(
        (i) => `${res(i).overtaken === 0 ? 'nobody' : percent(res(i).overtaken)} with ${label(i)}`,
      )
      .join(', ')}.`,
  );

  for (const index of order) {
    const { theory } = runs[index];
    if (!theory) continue;
    if (!Number.isFinite(theory.wait)) {
      parts.push(
        `For ${label(index)} the formula has no answer: at least one line gets more work than its cashier can do, so the wait grows for as long as the doors stay open.`,
      );
      continue;
    }
    parts.push(
      `The formula for ${label(index)} says ${theory.exact ? '' : 'about '}${duration(theory.wait)}; the simulation gives ${duration(res(index).mean)}.`,
    );
  }
  return parts.join(' ');
}

/** Called whenever the setup changes: a finished long run for other settings is dimmed. */
function refreshLongRun(): void {
  const stale = longKey !== '' && longKey !== longKeyNow();
  runsRoot.toggleAttribute('data-stale', stale);
  if (stale && !longRunning) {
    longStatus.textContent = 'Settings changed since this run. Run it again to update.';
    longSummary.textContent = '';
  }
}

function runLong(): void {
  longKey = longKeyNow();
  longRunning = true;
  runsRoot.removeAttribute('data-stale');
  longSummary.textContent = '';

  const report = () => {
    const served = runs.reduce((sum, run) => sum + (run.result?.count ?? 0), 0);
    describeRuns();
    drawRuns();
    if (runs.some((run) => !run.result?.done)) {
      longStatus.textContent = `${thousands(served)} of ${thousands(3 * LONG_CUSTOMERS)} shoppers served`;
      return;
    }
    longRunning = false;
    longStatus.textContent = `${thousands(LONG_CUSTOMERS)} shoppers per layout, seed ${state.seed}.`;
    longSummary.textContent = summariseRuns();
    refreshLongRun();
  };

  runs.forEach((run, index) => {
    run.worker?.terminate();
    run.result = null;
    run.layout = state.lanes[index];
    run.theory = theoryFor(run.layout, state.config, cashierSpeeds(state.config, state.seed));
    // One worker per layout, so the three distributions grow side by side.
    const worker = new Worker(new URL('./worker/longrun.worker.ts', import.meta.url), {
      type: 'module',
    });
    run.worker = worker;
    worker.onmessage = (event: MessageEvent<LongRunResult>) => {
      run.result = event.data;
      if (event.data.done) {
        worker.terminate();
        run.worker = null;
      }
      report();
    };
    worker.onerror = () => {
      longRunning = false;
      longStatus.textContent =
        'The long run stopped with an error. Reload the page and run it again.';
    };
    const request: LongRunRequest = {
      config: { ...state.config },
      layout: run.layout,
      seed: state.seed,
      customers: LONG_CUSTOMERS,
      warmup: LONG_WARMUP,
      every: 10_000,
    };
    worker.postMessage(request);
  });
  report();
}

$('long-run').addEventListener('click', runLong);

// The first long run starts by itself, but only once the panel is about to be seen.
const firstLook = new IntersectionObserver(
  (entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      firstLook.disconnect();
      if (longKey === '') runLong();
    }
  },
  { rootMargin: '200px' },
);
firstLook.observe(runsRoot);

runs.forEach((run, index) => {
  run.layout = state.lanes[index];
});
describeRuns();

// ---------------------------------------------------------------------------------------
// The parts of "How it works" that would otherwise drift away from the code

$('layout-table').querySelector('tbody')!.innerHTML = LAYOUT_IDS.map(
  (id) => `<tr><th scope="row">${LAYOUTS[id].name}</th><td>${LAYOUTS[id].blurb}</td></tr>`,
).join('');

$('cost-note').textContent =
  `Scanning goes at the pace of whoever sits at the till. Paying does not: it takes the time set in the panel, ` +
  `give or take ${Math.round(PAY_CV * 100)}% from one shopper to the next. A hold-up, for the few who cause one, ` +
  `lasts ${decimal(SLOW_MEAN / 60)} minutes on average and now and then far longer.`;

$('kiosk-note').textContent =
  `Self-checkout replaces the last staffed till with ${KIOSKS} kiosks fed by a line of their own. Shoppers scan ` +
  `${decimal(KIOSK_SCAN_FACTOR)} times slower than a cashier would, and only baskets within the express limit may use them.`;

// ---------------------------------------------------------------------------------------
// Theme, resize, keyboard

const toggleTheme = initTheme(() => {
  palette = readPalette();
  needsDraw = true;
  $('theme-label').textContent =
    document.documentElement.dataset.theme === 'dark' ? 'Light' : 'Dark';
  drawRuns();
});
$('theme-toggle').addEventListener('click', toggleTheme);

new ResizeObserver(() => {
  needsDraw = true;
  snapNext = true;
  drawRuns();
}).observe(lanesRoot);

const shortcuts = $<HTMLDialogElement>('shortcuts');
$('shortcuts-open').addEventListener('click', () => shortcuts.showModal());

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey || shortcuts.open) return;
  const target = event.target as HTMLElement;
  const typing =
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox');
  if (typing) return;
  // Space on a focused button or checkbox should press it, not toggle playback as well.
  const pressable =
    target instanceof HTMLButtonElement ||
    (target instanceof HTMLInputElement && target.type === 'checkbox');
  if (event.key === ' ' && pressable) return;

  switch (event.key.toLowerCase()) {
    case ' ':
      event.preventDefault();
      togglePlay();
      break;
    case 'f':
      toggleFollow();
      break;
    case 'r':
      restartAndPlay();
      break;
    case 'n':
      newSeed();
      break;
    case 's':
      skipToEnd();
      break;
    case '[':
      changeSpeed(-1);
      break;
    case ']':
      changeSpeed(1);
      break;
    case 'l':
      runLong();
      break;
    case 't':
      toggleTheme();
      break;
    case '?':
      shortcuts.showModal();
      break;
  }
});

// ---------------------------------------------------------------------------------------

restart();
syncTransport();
// The URL only gains a query string once the visitor changes something.
window.clearTimeout(urlTimer);
document.fonts.ready.then(() => {
  palette = readPalette();
  needsDraw = true;
  drawRuns();
});
requestAnimationFrame((now) => {
  lastFrame = now;
  requestAnimationFrame(frame);
});
