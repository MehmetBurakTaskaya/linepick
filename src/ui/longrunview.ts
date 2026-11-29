import { REPORT_BIN, type LongRunResult } from '../sim';
import { tickLabel, tickStep } from './format';
import { fitCanvas, type Palette } from './theme';

const BARS_H = 104;
const HEIGHT = BARS_H + 46;

export interface Density {
  /** Share of all shoppers per second of wait, one value per bar. */
  values: number[];
  /** Seconds covered by one bar. */
  binSeconds: number;
  peak: number;
}

/** Regroups the five-second bins of a result into bars for an axis that ends at `axisMax`. */
export function density(result: LongRunResult, axisMax: number, maxBars: number): Density {
  const binSeconds = Math.max(REPORT_BIN, Math.ceil(axisMax / maxBars / REPORT_BIN) * REPORT_BIN);
  const bars = Math.ceil(axisMax / binSeconds);
  const values = new Array<number>(bars).fill(0);
  const per = binSeconds / REPORT_BIN;
  for (let i = 0; i < bars * per && i < result.histogram.length; i++) {
    values[Math.floor(i / per)] += result.histogram[i];
  }
  let peak = 0;
  for (let i = 0; i < bars; i++) {
    values[i] = result.count ? values[i] / result.count / binSeconds : 0;
    if (values[i] > peak) peak = values[i];
  }
  return { values, binSeconds, peak };
}

export interface RunFrame {
  result: LongRunResult | null;
  density: Density | null;
  axisMax: number;
  /** Tallest bar of the three layouts. */
  peak: number;
  /** Mean wait according to queueing theory, when there is a formula for this layout. */
  theory: number | null;
  palette: Palette;
}

export function drawRun(canvas: HTMLCanvasElement, frame: RunFrame): void {
  const width = canvas.clientWidth;
  if (width === 0) return;
  const { result, palette, axisMax } = frame;
  const ctx = fitCanvas(canvas, width, HEIGHT);
  ctx.clearRect(0, 0, width, HEIGHT);

  const left = 2;
  const right = width - 2;
  const span = right - left;
  const base = 12 + BARS_H;
  const x = (seconds: number) => left + (Math.min(seconds, axisMax) / axisMax) * span;

  if (frame.density && frame.peak > 0) {
    const { values, binSeconds } = frame.density;
    const bar = (binSeconds / axisMax) * span;
    ctx.fillStyle = palette.ink;
    for (let i = 0; i < values.length; i++) {
      const h = (values[i] / frame.peak) * BARS_H;
      if (h > 0) ctx.fillRect(left + i * bar, base - h, Math.max(1, bar - 1), h);
    }
  }

  ctx.strokeStyle = palette.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, base + 0.5);
  ctx.lineTo(right, base + 0.5);
  const step = tickStep(axisMax, width < 480 ? 4 : 8);
  for (let t = 0; t <= axisMax + 1e-9; t += step) {
    const tx = Math.min(right - 0.5, Math.round(x(t)) + 0.5);
    ctx.moveTo(tx, base);
    ctx.lineTo(tx, base + 3);
  }
  ctx.stroke();

  ctx.font = `500 10.5px ${palette.fontSans}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = palette.muted;
  for (let t = 0; t <= axisMax + 1e-9; t += step) {
    ctx.textAlign = t === 0 ? 'left' : t + step > axisMax + 1e-9 ? 'right' : 'center';
    ctx.fillText(tickLabel(t, step), x(t), base + 31);
  }
  if (!result || result.count === 0) return;

  if (frame.theory !== null && Number.isFinite(frame.theory)) {
    // What the formula predicts for the average, as a line the simulated average should sit on.
    const tx = Math.round(x(frame.theory)) + 0.5;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(tx, 2);
    ctx.lineTo(tx, base);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const marks: Array<{ at: number; label: string; kind: 'mean' | 'median' | 'p95' | 'p99' }> = [
    { at: result.mean, label: 'average', kind: 'mean' },
    { at: result.p99, label: '99%', kind: 'p99' },
    { at: result.p95, label: '95%', kind: 'p95' },
    { at: result.median, label: 'median', kind: 'median' },
  ];
  const taken: Array<[number, number]> = [];
  ctx.textAlign = 'center';
  for (const mark of marks) {
    const mx = x(mark.at);
    ctx.fillStyle = palette.ink;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (mark.kind === 'mean') {
      ctx.arc(mx, base + 6, 3.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (mark.kind === 'p99') {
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
}
