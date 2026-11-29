import type { Simulation, WaitSummary } from '../sim';
import { tickLabel, tickStep } from './format';
import { fitCanvas, type Palette } from './theme';

/** Bars in the strip of waits under each floor. */
export const WAIT_BINS = 60;

const PAD = 10;
const ROW = 24;
const GAP = 14;
const TILL_W = 30;
const TILL_H = 12;
const KIOSK = 9;
const KIOSK_STEP = 15;
const BARS_H = 44;
const STRIP_H = BARS_H + 48;
/** How quickly a dot closes the distance to its place, per real second. */
const EASE = 12;
const EXIT_SPEED = 420;

export interface WaitBins {
  /** Shoppers per bin, leaving out those who did not wait. */
  total: number[];
  /** Of those, the ones who were overtaken. */
  passed: number[];
  peak: number;
}

export function binWaits(sim: Simulation, axisMax: number): WaitBins {
  const total = new Array<number>(WAIT_BINS).fill(0);
  const passed = new Array<number>(WAIT_BINS).fill(0);
  const { arrival } = sim.customers;
  let peak = 0;
  for (const u of sim.startOrder) {
    const wait = sim.start[u] - arrival[u];
    if (wait < 1e-9) continue;
    const bin = Math.min(WAIT_BINS - 1, Math.floor((wait / axisMax) * WAIT_BINS));
    if (++total[bin] > peak) peak = total[bin];
    if (sim.overtaken[u] > 0) passed[bin]++;
  }
  return { total, passed, peak };
}

export interface LaneFrame {
  sim: Simulation;
  palette: Palette;
  bins: WaitBins;
  summary: WaitSummary;
  /** Right end of the wait axis, seconds, shared by the three lanes. */
  axisMax: number;
  /** Tallest bar in any lane, so bar heights compare across lanes. */
  peak: number;
  /** Shopper to highlight, or -1. */
  follow: number;
  /** Real seconds since the last frame. */
  dt: number;
  /** Put every dot straight on its place: reduced motion, skips, restarts. */
  snap: boolean;
}

interface Dot {
  x: number;
  y: number;
  leaving: boolean;
}

interface Point {
  x: number;
  y: number;
}

interface Geometry {
  floorH: number;
  tillX: number;
  rowY: (row: number) => number;
  serverRow: (server: number) => number;
  serverSpot: (server: number) => Point;
  kioskX: (server: number) => number;
  slot: (line: number, place: number) => Point;
  capacity: (line: number) => number;
  perColumn: number;
  headX: number;
}

/** Radius of a shopper's dot: bigger baskets, bigger dots, within reason. */
export function dotRadius(items: number): number {
  return Math.min(6.5, Math.max(3, 2.2 + 0.6 * Math.sqrt(items)));
}

function geometry(width: number, sim: Simulation): Geometry {
  const { plan } = sim;
  const shared = plan.layout === 'shared';
  const rows = shared ? plan.servers.length : plan.lines.length;
  const floorH = rows * ROW + 2 * PAD;
  const tillX = width - 44;
  const rowY = (row: number) => PAD + (row + 0.5) * ROW;
  const serverRow = (s: number) => (shared ? s : plan.servers[s].line);
  const kioskX = (s: number) =>
    tillX + 16 - plan.lines[plan.servers[s].line].servers.indexOf(s) * KIOSK_STEP;

  // The shared line snakes up and down in columns left of the tills, front at the top right.
  const perColumn = Math.max(2, Math.floor((floorH - 2 * PAD) / GAP));
  const headX = tillX - 10 - 3 * GAP;
  const columnTop = floorH / 2 - ((perColumn - 1) * GAP) / 2;

  const lineStart = (line: number) => {
    const first = plan.lines[line].servers[0];
    if (plan.servers[first].kind !== 'kiosk') return tillX - 10;
    return kioskX(plan.lines[line].servers[plan.lines[line].servers.length - 1]) - 4;
  };

  const capacity = (line: number) =>
    shared
      ? Math.max(1, Math.floor((headX - 12) / GAP)) * perColumn
      : Math.max(1, Math.floor((lineStart(line) - 14) / GAP));

  return {
    floorH,
    tillX,
    rowY,
    serverRow,
    kioskX,
    perColumn,
    headX,
    capacity,
    serverSpot(s) {
      const y = rowY(serverRow(s));
      return plan.servers[s].kind === 'kiosk'
        ? { x: kioskX(s) + KIOSK / 2, y: y + 5 }
        : { x: tillX - 10, y };
    },
    slot(line, place) {
      // Past the last visible place everyone bunches up; the overflow is written out instead.
      const k = Math.min(place, capacity(line) - 1);
      if (!shared) return { x: lineStart(line) - (k + 1) * GAP, y: rowY(line) };
      const column = Math.floor(k / perColumn);
      const step = k % perColumn;
      return {
        x: headX - column * GAP,
        y: columnTop + (column % 2 === 0 ? step : perColumn - 1 - step) * GAP,
      };
    },
  };
}

/** On a wide canvas the floor is drawn larger, so the dots do not get lost in it. */
function floorScale(width: number): number {
  return Math.min(1.6, Math.max(1, width / 560));
}

export class LaneView {
  readonly canvas: HTMLCanvasElement;
  private dots = new Map<number, Dot>();
  private width = 0;
  private scale = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  /** Forgets where the dots were, so a new run does not slide in from the old one. */
  reset(): void {
    this.dots.clear();
  }

  /** The shopper drawn nearest to a point, or -1 if none is close. */
  customerAt(x: number, y: number): number {
    let best = -1;
    let bestDistance = 12 * 12;
    for (const [id, dot] of this.dots) {
      const distance = (dot.x - x / this.scale) ** 2 + (dot.y - y / this.scale) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = id;
      }
    }
    return best;
  }

  /** Draws one frame. Returns true while dots are still on their way somewhere. */
  draw(frame: LaneFrame): boolean {
    const { sim } = frame;
    const width = this.canvas.clientWidth;
    if (width === 0) return false;
    if (width !== this.width) {
      // After a resize every place has moved; gliding there would only be confusing.
      this.width = width;
      this.dots.clear();
    }
    const k = floorScale(width);
    this.scale = k;
    const g = geometry(width / k, sim);
    const floorH = Math.round(g.floorH * k);
    const ctx = fitCanvas(this.canvas, width, floorH + STRIP_H);
    ctx.clearRect(0, 0, width, floorH + STRIP_H);

    ctx.save();
    ctx.scale(k, k);
    this.drawFloor(ctx, frame, g, width / k);
    const moving = this.drawShoppers(ctx, frame, g, width / k);
    ctx.restore();
    this.drawStrip(ctx, frame, width, floorH);
    return moving;
  }

  private drawFloor(
    ctx: CanvasRenderingContext2D,
    { sim, palette }: LaneFrame,
    g: Geometry,
    width: number,
  ): void {
    const { plan } = sim;
    ctx.fillStyle = palette.surface;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, g.floorH, 6);
    ctx.fill();

    ctx.strokeStyle = palette.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (plan.layout === 'shared') {
      // Barriers between the columns of the winding line, open at alternating ends.
      const longest = sim.lines[0].waiting.length;
      const columns = Math.max(5, Math.ceil(longest / g.perColumn) + 1);
      const top = PAD;
      const bottom = g.floorH - PAD;
      for (let c = 0; c < columns; c++) {
        const x = Math.round(g.headX - c * GAP - GAP / 2) + 0.5;
        if (x < 6) break;
        const openTop = c % 2 === 1;
        ctx.moveTo(x, openTop ? top + GAP : top);
        ctx.lineTo(x, openTop ? bottom : bottom - GAP);
      }
    } else {
      for (let row = 1; row < plan.lines.length; row++) {
        const y = Math.round(PAD + row * ROW) + 0.5;
        ctx.moveTo(12, y);
        ctx.lineTo(g.tillX + TILL_W, y);
      }
    }
    ctx.stroke();

    ctx.font = `600 9px ${palette.fontSans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    sim.servers.forEach((server, s) => {
      const y = g.rowY(g.serverRow(s));
      const busy = server.customer >= 0;
      const progress = busy
        ? Math.min(1, (sim.time - server.startedAt) / (server.busyUntil - server.startedAt))
        : 0;

      if (server.kind === 'kiosk') {
        const x = g.kioskX(s);
        ctx.fillStyle = palette.paper;
        ctx.fillRect(x, y - 10, KIOSK, KIOSK);
        if (busy) {
          ctx.globalAlpha = 0.3;
          ctx.fillStyle = palette.ink;
          ctx.fillRect(x, y - 10 + KIOSK * (1 - progress), KIOSK, KIOSK * progress);
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = palette.ink;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x + 0.5, y - 9.5, KIOSK - 1, KIOSK - 1);
        return;
      }

      // The belt fills up as the basket is worked through.
      ctx.fillStyle = palette.paper;
      ctx.beginPath();
      ctx.roundRect(g.tillX, y - TILL_H / 2, TILL_W, TILL_H, 3);
      ctx.fill();
      if (busy) {
        ctx.save();
        ctx.clip();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = palette.ink;
        ctx.fillRect(g.tillX, y - TILL_H / 2, TILL_W * progress, TILL_H);
        ctx.restore();
      }
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.roundRect(g.tillX + 0.5, y - TILL_H / 2 + 0.5, TILL_W - 1, TILL_H - 1, 3);
      ctx.stroke();

      if (server.kind === 'express') {
        ctx.fillStyle = palette.ink;
        ctx.fillText(`≤${sim.lines[server.line].maxItems}`, g.tillX + TILL_W / 2, y + 0.5);
      }
      // The cashier, behind the till.
      ctx.fillStyle = palette.muted;
      ctx.beginPath();
      ctx.arc(g.tillX + TILL_W + 8, y, 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  private drawShoppers(
    ctx: CanvasRenderingContext2D,
    { sim, palette, follow, dt, snap }: LaneFrame,
    g: Geometry,
    width: number,
  ): boolean {
    const { items } = sim.customers;
    const targets = new Map<number, Point & { served: boolean }>();
    const overflow: Array<Point & { extra: number }> = [];

    sim.lines.forEach((line, index) => {
      const room = g.capacity(index);
      line.waiting.forEach((u, place) =>
        targets.set(u, { ...g.slot(index, place), served: false }),
      );
      if (line.waiting.length > room) {
        overflow.push({ ...g.slot(index, room - 1), extra: line.waiting.length - room });
      }
    });
    sim.servers.forEach((server, s) => {
      if (server.customer >= 0) targets.set(server.customer, { ...g.serverSpot(s), served: true });
    });

    const pull = snap ? 1 : 1 - Math.exp(-EASE * dt);
    let moving = false;

    for (const [id, target] of targets) {
      let dot = this.dots.get(id);
      if (!dot) {
        // Newcomers walk in from the left edge, level with the place they are heading for.
        dot = { x: snap ? target.x : -8, y: target.y, leaving: false };
        this.dots.set(id, dot);
      }
      dot.leaving = false;
      dot.x += (target.x - dot.x) * pull;
      dot.y += (target.y - dot.y) * pull;
      if (Math.abs(target.x - dot.x) + Math.abs(target.y - dot.y) > 0.3) moving = true;
    }
    for (const [id, dot] of this.dots) {
      if (targets.has(id)) continue;
      // Paid and done: off to the right, past the tills.
      dot.leaving = true;
      dot.x += EXIT_SPEED * dt;
      if (snap || dot.x > width + 10) this.dots.delete(id);
      else moving = true;
    }

    for (const [id, dot] of this.dots) {
      const target = targets.get(id);
      const radius = dotRadius(items[id]);
      const colour = sim.overtaken[id] > 0 ? palette.accent : palette.ink;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
      if (target && !target.served) {
        ctx.fillStyle = colour;
        ctx.fill();
      } else {
        // At a till, or leaving: an outline, so the eye can tell waiting from being served.
        ctx.globalAlpha = dot.leaving ? 0.45 : 1;
        ctx.fillStyle = palette.surface;
        ctx.fill();
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.arc(dot.x, dot.y, radius - 0.9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }

    ctx.font = `600 10.5px ${palette.fontSans}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.muted;
    for (const pile of overflow) {
      ctx.fillText(`+${pile.extra}`, Math.max(30, pile.x - 9), pile.y);
    }

    const followed = this.dots.get(follow);
    if (followed) {
      const radius = dotRadius(items[follow]) + 3.5;
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(followed.x, followed.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      // A small flag above, so the shopper can be found again in a crowd.
      const tipY = followed.y - radius - 2;
      ctx.fillStyle = palette.ink;
      ctx.beginPath();
      ctx.moveTo(followed.x, tipY);
      ctx.lineTo(followed.x - 4, tipY - 6);
      ctx.lineTo(followed.x + 4, tipY - 6);
      ctx.closePath();
      ctx.fill();
    }
    return moving;
  }

  private drawStrip(
    ctx: CanvasRenderingContext2D,
    { sim, palette, bins, summary, axisMax, peak, follow }: LaneFrame,
    width: number,
    top: number,
  ): void {
    const left = 12;
    const right = width - 12;
    const span = right - left;
    const base = top + 8 + BARS_H;
    const x = (seconds: number) => left + (Math.min(seconds, axisMax) / axisMax) * span;

    const bar = span / WAIT_BINS;
    const unit = peak > 0 ? Math.min(6, (BARS_H - 2) / peak) : 0;
    for (let i = 0; i < WAIT_BINS; i++) {
      if (bins.total[i] === 0) continue;
      const h = bins.total[i] * unit;
      const hp = bins.passed[i] * unit;
      const bx = left + i * bar + 0.5;
      const bw = Math.max(1, bar - 1);
      ctx.fillStyle = palette.ink;
      ctx.fillRect(bx, base - h, bw, h - hp);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(bx, base - hp, bw, hp);
    }

    ctx.strokeStyle = palette.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, base + 0.5);
    ctx.lineTo(right, base + 0.5);
    const step = tickStep(axisMax, width < 480 ? 4 : 7);
    for (let t = 0; t <= axisMax + 1e-9; t += step) {
      const tx = Math.round(x(t)) + 0.5;
      ctx.moveTo(tx, base);
      ctx.lineTo(tx, base + 3);
    }
    ctx.stroke();

    ctx.font = `500 10.5px ${palette.fontSans}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = palette.muted;
    for (let t = 0; t <= axisMax + 1e-9; t += step) {
      ctx.textAlign = t === 0 ? 'left' : t + step > axisMax + 1e-9 ? 'right' : 'center';
      ctx.fillText(tickLabel(t, step), x(t), base + 36);
    }

    if (summary.count === 0) return;

    // Median, the wait one in twenty exceeds, and the longest, named where there is room.
    const marks: Array<{ at: number; label: string; kind: 'median' | 'p95' | 'longest' }> = [
      { at: summary.median, label: 'median', kind: 'median' },
      { at: summary.longest, label: 'longest', kind: 'longest' },
      { at: summary.p95, label: '95%', kind: 'p95' },
    ];
    const taken: Array<[number, number]> = [];
    ctx.textAlign = 'center';
    for (const mark of marks) {
      const mx = x(mark.at);
      ctx.fillStyle = palette.ink;
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      if (mark.kind === 'longest') {
        ctx.moveTo(mx, base + 2);
        ctx.lineTo(mx, base + 9);
        ctx.moveTo(mx - 3, base + 9);
        ctx.lineTo(mx + 3, base + 9);
        ctx.stroke();
      } else {
        ctx.moveTo(mx, base + 2.5);
        ctx.lineTo(mx - 4, base + 9);
        ctx.lineTo(mx + 4, base + 9);
        ctx.closePath();
        if (mark.kind === 'median') ctx.fill();
        else {
          ctx.fillStyle = palette.paper;
          ctx.fill();
          ctx.stroke();
        }
      }
      const half = ctx.measureText(mark.label).width / 2 + 3;
      const cx = Math.min(right - half + 3, Math.max(left + half - 3, mx));
      if (taken.every(([a, b]) => cx + half < a || cx - half > b)) {
        taken.push([cx - half, cx + half]);
        ctx.fillStyle = palette.ink;
        ctx.fillText(mark.label, cx, base + 19.5);
      }
    }

    if (follow >= 0 && follow < sim.customers.count && !Number.isNaN(sim.start[follow])) {
      const fx = x(sim.start[follow] - sim.customers.arrival[follow]);
      ctx.fillStyle = palette.paper;
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(fx, base - 5, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}
