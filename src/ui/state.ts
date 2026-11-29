import {
  DEFAULT_CONFIG,
  LAYOUT_IDS,
  type BasketShape,
  type ChoiceRule,
  type LayoutId,
  type StoreConfig,
} from '../sim';

export interface AppState {
  config: StoreConfig;
  lanes: [LayoutId, LayoutId, LayoutId];
  seed: number;
  /** Simulated seconds per real second. */
  speed: number;
  /** Index of the shopper being followed, or -1. */
  follow: number;
}

export const SPEEDS = [1, 5, 15, 30, 60, 120] as const;

/** Slider ranges, shared by the settings panel and the URL parser. */
export const LIMITS = {
  tills: [1, 8],
  load: [0.5, 0.97],
  basketMean: [5, 50],
  basketSpread: [0, 1.5],
  scanTime: [1, 6],
  payTime: [10, 90],
  slowShare: [0, 0.2],
  cashierSpread: [0, 0.4],
  expressLimit: [3, 25],
  duration: [1200, 7200],
} as const;

export const DEFAULT_STATE: AppState = {
  config: DEFAULT_CONFIG,
  lanes: ['separate', 'shared', 'express'],
  // The year Erlang published the waiting formula that the long-run panel is checked against.
  seed: 1917,
  speed: 30,
  follow: -1,
};

export function cloneState(state: AppState): AppState {
  return { ...state, config: { ...state.config }, lanes: [...state.lanes] };
}

const LAYOUT_CODE: Record<LayoutId, string> = {
  separate: 'sep',
  shared: 'one',
  express: 'exp',
  blind: 'bli',
  switching: 'swi',
  self: 'self',
};
const SHAPES: BasketShape[] = ['longtail', 'twokinds', 'memoryless'];
const RULES: ChoiceRule[] = ['people', 'items', 'random'];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function readNumber(
  params: URLSearchParams,
  key: string,
  fallback: number,
  [min, max]: readonly [number, number],
) {
  const raw = params.get(key);
  if (raw === null || raw.trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? clamp(value, min, max) : fallback;
}

export function encodeState(state: AppState): string {
  const c = state.config;
  const params = new URLSearchParams({
    lanes: state.lanes.map((layout) => LAYOUT_CODE[layout]).join('-'),
    tills: String(c.tills),
    load: String(Math.round(c.load * 100)),
    basket: String(c.basketMean),
    spread: String(Math.round(c.basketSpread * 100)),
    shape: c.basketShape,
    scan: String(c.scanTime),
    pay: String(c.payTime),
    slow: String(Math.round(c.slowShare * 100)),
    cashiers: String(Math.round(c.cashierSpread * 100)),
    rule: c.choice,
    switch: c.switching ? '1' : '0',
    limit: String(c.expressLimit),
    open: String(Math.round(c.duration / 60)),
    seed: String(state.seed),
    speed: String(state.speed),
  });
  if (state.follow >= 0) params.set('follow', String(state.follow + 1));
  return params.toString();
}

export function decodeState(query: string): AppState {
  const params = new URLSearchParams(query);
  const d = DEFAULT_STATE;
  const state = cloneState(d);

  (params.get('lanes') ?? '').split('-').forEach((code, i) => {
    const id = LAYOUT_IDS.find((layout) => LAYOUT_CODE[layout] === code);
    if (id && i < 3) state.lanes[i] = id;
  });

  const speed = readNumber(params, 'speed', d.speed, [1, 120]);
  state.speed = SPEEDS.reduce((best, s) =>
    Math.abs(s - speed) < Math.abs(best - speed) ? s : best,
  );
  state.seed = Math.round(readNumber(params, 'seed', d.seed, [0, 999999]));
  state.follow = Math.round(readNumber(params, 'follow', 0, [0, 99999])) - 1;

  const c = d.config;
  const shape = params.get('shape') as BasketShape;
  const rule = params.get('rule') as ChoiceRule;
  const switching = params.get('switch');
  state.config = {
    tills: Math.round(readNumber(params, 'tills', c.tills, LIMITS.tills)),
    load: readNumber(params, 'load', c.load * 100, [50, 97]) / 100,
    basketMean: Math.round(readNumber(params, 'basket', c.basketMean, LIMITS.basketMean)),
    basketSpread: readNumber(params, 'spread', c.basketSpread * 100, [0, 150]) / 100,
    basketShape: SHAPES.includes(shape) ? shape : c.basketShape,
    scanTime: readNumber(params, 'scan', c.scanTime, LIMITS.scanTime),
    payTime: readNumber(params, 'pay', c.payTime, LIMITS.payTime),
    slowShare: readNumber(params, 'slow', c.slowShare * 100, [0, 20]) / 100,
    cashierSpread: readNumber(params, 'cashiers', c.cashierSpread * 100, [0, 40]) / 100,
    choice: RULES.includes(rule) ? rule : c.choice,
    switching: switching === null ? c.switching : switching === '1',
    expressLimit: Math.round(readNumber(params, 'limit', c.expressLimit, LIMITS.expressLimit)),
    duration: Math.round(readNumber(params, 'open', c.duration / 60, [20, 120])) * 60,
  };
  return state;
}
