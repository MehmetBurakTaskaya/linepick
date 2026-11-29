import { buildPlan, type Plan, type ServerKind } from './layouts';
import type { Customers, LayoutId, StoreConfig } from './types';

export interface Line {
  servers: number[];
  maxItems: number;
  /** Shopper indices, front first. */
  waiting: number[];
}

export interface Server {
  kind: ServerKind;
  line: number;
  /** Seconds this till needs per second of scanning work. */
  scanScale: number;
  /** Shopper being served, or -1. */
  customer: number;
  startedAt: number;
  busyUntil: number;
  idleSince: number;
}

export interface SimulationOptions {
  /** Called when a shopper reaches a till, with their wait and how often they were passed. */
  onStart?: (customer: number, wait: number, overtaken: number) => void;
}

export interface Simulation {
  readonly plan: Plan;
  readonly customers: Customers;
  readonly lines: Line[];
  readonly servers: Server[];
  /** Per shopper: when service began and ended (NaN until then). */
  readonly start: Float64Array;
  readonly end: Float64Array;
  /** Per shopper: the till that served them, the line they stand in (-1 outside). */
  readonly serverOf: Int16Array;
  readonly lineOf: Int16Array;
  /** Per shopper: how many later arrivals reached a till before them. */
  readonly overtaken: Uint32Array;
  /** Shoppers in the order they reached a till. */
  readonly startOrder: number[];
  readonly time: number;
  readonly arrived: number;
  readonly started: number;
  readonly finished: number;
  /** Shoppers who were passed at least once. */
  readonly overtakenCustomers: number;
  /** Line changes made. */
  readonly moves: number;
  readonly done: boolean;
  /** Time of the next arrival or departure, Infinity when nothing is left. */
  nextEventTime(): number;
  /** Handles the next event. False when there was none. */
  step(): boolean;
  /** Handles every event up to and including `time`. */
  advanceTo(time: number): void;
  runToEnd(): void;
  /** People in a line, counting those at its tills. */
  lineLength(line: number): number;
}

export function createSimulation(
  config: StoreConfig,
  layout: LayoutId,
  customers: Customers,
  cashierSpeeds: number[],
  options: SimulationOptions = {},
): Simulation {
  const plan = buildPlan(layout, config);
  const { arrival, items, scanWork, fixedWork, pick, count } = customers;

  const lines: Line[] = plan.lines.map((line) => ({
    ...line,
    servers: [...line.servers],
    waiting: [],
  }));
  const servers: Server[] = plan.servers.map((server) => ({
    kind: server.kind,
    line: server.line,
    scanScale: server.scanFactor / (server.cashier >= 0 ? cashierSpeeds[server.cashier] : 1),
    customer: -1,
    startedAt: 0,
    busyUntil: Infinity,
    idleSince: 0,
  }));

  const start = new Float64Array(count).fill(NaN);
  const end = new Float64Array(count).fill(NaN);
  const serverOf = new Int16Array(count).fill(-1);
  const lineOf = new Int16Array(count).fill(-1);
  const overtaken = new Uint32Array(count);
  const startOrder: number[] = [];

  let time = 0;
  let arrived = 0;
  let finished = 0;
  let overtakenCustomers = 0;
  let moves = 0;

  const busyCount = (line: Line) => {
    let busy = 0;
    for (const s of line.servers) if (servers[s].customer >= 0) busy++;
    return busy;
  };
  const people = (line: Line) => line.waiting.length + busyCount(line);

  /** Items still ahead in a line, counting what is left on the belt of whoever is being served. */
  const itemsAhead = (line: Line) => {
    let total = 0;
    for (const u of line.waiting) total += items[u];
    for (const s of line.servers) {
      const server = servers[s];
      if (server.customer < 0) continue;
      const span = server.busyUntil - server.startedAt;
      total += items[server.customer] * (span > 0 ? (server.busyUntil - time) / span : 0);
    }
    return total;
  };

  /** The free till of a line that has been idle longest, so no cashier is favoured. */
  const freeServer = (line: Line) => {
    let best = -1;
    for (const s of line.servers) {
      if (servers[s].customer >= 0) continue;
      if (best < 0 || servers[s].idleSince < servers[best].idleSince) best = s;
    }
    return best;
  };

  const begin = (u: number, s: number) => {
    const server = servers[s];
    server.customer = u;
    server.startedAt = time;
    server.busyUntil = time + scanWork[u] * server.scanScale + fixedWork[u];
    start[u] = time;
    serverOf[u] = s;
    startOrder.push(u);

    // Indices are arrival order, so anyone still waiting with a smaller index has just
    // watched a later arrival go first.
    for (const line of lines) {
      for (const w of line.waiting) {
        if (w < u && overtaken[w]++ === 0) overtakenCustomers++;
      }
    }
    options.onStart?.(u, time - arrival[u], overtaken[u]);
  };

  const feed = (line: Line) => {
    while (line.waiting.length > 0) {
      const s = freeServer(line);
      if (s < 0) return;
      begin(line.waiting.shift()!, s);
    }
  };

  const choose = (u: number): number => {
    const eligible: number[] = [];
    for (let i = 0; i < lines.length; i++) if (items[u] <= lines[i].maxItems) eligible.push(i);
    if (eligible.length === 1) return eligible[0];
    if (plan.choice === 'random') return eligible[Math.floor(pick[u] * eligible.length)];

    // A bank of kiosks moves several times faster than one till with a line of the same length.
    let best = Infinity;
    let ties: number[] = [];
    for (const i of eligible) {
      const line = lines[i];
      const load =
        (plan.choice === 'items' ? itemsAhead(line) : people(line)) / line.servers.length;
      if (load < best - 1e-9) {
        best = load;
        ties = [i];
      } else if (load <= best + 1e-9) {
        ties.push(i);
      }
    }
    return ties[Math.floor(pick[u] * ties.length)];
  };

  /**
   * Line switching. Only the last person in a line can gain by moving, and they move when their
   * place in the other line would be strictly better than the one they hold. The biggest gain
   * goes first; each move shortens the longer line, so this always comes to rest.
   */
  const rebalance = () => {
    for (;;) {
      let gain = 1e-9;
      let from = -1;
      let to = -1;
      for (let i = 0; i < lines.length; i++) {
        const source = lines[i];
        if (source.waiting.length === 0) continue;
        const tail = source.waiting[source.waiting.length - 1];
        const here = people(source) / source.servers.length;
        for (let j = 0; j < lines.length; j++) {
          if (j === i || items[tail] > lines[j].maxItems) continue;
          const there = (people(lines[j]) + 1) / lines[j].servers.length;
          if (here - there > gain) {
            gain = here - there;
            from = i;
            to = j;
          }
        }
      }
      if (from < 0) return;
      const mover = lines[from].waiting.pop()!;
      lines[to].waiting.push(mover);
      lineOf[mover] = to;
      moves++;
      feed(lines[to]);
    }
  };

  const nextDeparture = () => {
    let best = -1;
    for (let s = 0; s < servers.length; s++) {
      if (servers[s].customer < 0) continue;
      if (best < 0 || servers[s].busyUntil < servers[best].busyUntil) best = s;
    }
    return best;
  };

  const sim: Simulation = {
    plan,
    customers,
    lines,
    servers,
    start,
    end,
    serverOf,
    lineOf,
    overtaken,
    startOrder,
    get time() {
      return time;
    },
    get arrived() {
      return arrived;
    },
    get started() {
      return startOrder.length;
    },
    get finished() {
      return finished;
    },
    get overtakenCustomers() {
      return overtakenCustomers;
    },
    get moves() {
      return moves;
    },
    get done() {
      return finished === count;
    },

    nextEventTime() {
      const s = nextDeparture();
      const leaving = s < 0 ? Infinity : servers[s].busyUntil;
      const arriving = arrived < count ? arrival[arrived] : Infinity;
      return Math.min(leaving, arriving);
    },

    step() {
      const s = nextDeparture();
      const leaving = s < 0 ? Infinity : servers[s].busyUntil;
      const arriving = arrived < count ? arrival[arrived] : Infinity;
      if (leaving === Infinity && arriving === Infinity) return false;

      // A till that frees up at the very moment someone arrives is free for them.
      if (leaving <= arriving) {
        time = leaving;
        const server = servers[s];
        const u = server.customer;
        end[u] = time;
        lineOf[u] = -1;
        server.customer = -1;
        server.busyUntil = Infinity;
        server.idleSince = time;
        finished++;
        feed(lines[server.line]);
      } else {
        time = arriving;
        const u = arrived++;
        const chosen = choose(u);
        lineOf[u] = chosen;
        lines[chosen].waiting.push(u);
        feed(lines[chosen]);
      }
      if (plan.switching) rebalance();
      return true;
    },

    advanceTo(target) {
      while (sim.nextEventTime() <= target) sim.step();
      if (target > time && target < Infinity) time = target;
    },

    runToEnd() {
      while (sim.step());
    },

    lineLength(line) {
      return people(lines[line]);
    },
  };
  return sim;
}
