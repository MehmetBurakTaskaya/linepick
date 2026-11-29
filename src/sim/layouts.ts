import type { ChoiceRule, LayoutId, StoreConfig } from './types';

/** Self-checkout kiosks that take the floor space of one staffed till. */
export const KIOSKS = 4;
/** Shoppers scan this many times slower than a cashier does. */
export const KIOSK_SCAN_FACTOR = 2.2;

export interface LayoutInfo {
  name: string;
  /** Name inside a sentence. */
  phrase: string;
  blurb: string;
}

export const LAYOUT_IDS: LayoutId[] = [
  'separate',
  'shared',
  'express',
  'blind',
  'switching',
  'self',
];

export const LAYOUTS: Record<LayoutId, LayoutInfo> = {
  separate: {
    name: 'Separate lines',
    phrase: 'separate lines',
    blurb: 'A line per till. Each shopper sizes them up, picks one and lives with it.',
  },
  shared: {
    name: 'One shared line',
    phrase: 'one shared line',
    blurb:
      'Everyone joins the same winding line. Whoever is at the front takes the next free till.',
  },
  express: {
    name: 'Separate lines + express till',
    phrase: 'separate lines with an express till',
    blurb: 'As separate lines, but the top till only takes small baskets.',
  },
  blind: {
    name: 'Separate lines, picked blind',
    phrase: 'lines picked blind',
    blurb: 'A line per till, chosen without looking and never left. The worst a shopper can do.',
  },
  switching: {
    name: 'Separate lines, everyone switches',
    phrase: 'lines with switching',
    blurb:
      'Shortest line on arrival, and whoever is last moves the moment another line would be quicker.',
  },
  self: {
    name: 'Separate lines + self-checkout',
    phrase: 'separate lines with self-checkout',
    blurb: 'One till makes way for a bank of kiosks with a line of its own. Small baskets only.',
  },
};

export type ServerKind = 'till' | 'express' | 'kiosk';

export interface ServerPlan {
  kind: ServerKind;
  line: number;
  /** Index into the cashier speeds, or -1 for a kiosk. */
  cashier: number;
  scanFactor: number;
}

export interface LinePlan {
  servers: number[];
  /** Largest basket allowed in this line. */
  maxItems: number;
}

export interface Plan {
  layout: LayoutId;
  lines: LinePlan[];
  servers: ServerPlan[];
  choice: ChoiceRule;
  switching: boolean;
}

/** Turns a layout into lines and the tills each line feeds. */
export function buildPlan(layout: LayoutId, config: StoreConfig): Plan {
  const tills = Math.max(1, Math.round(config.tills));
  const plan: Plan = {
    layout,
    lines: [],
    servers: [],
    choice: layout === 'blind' ? 'random' : layout === 'switching' ? 'people' : config.choice,
    switching: layout === 'blind' ? false : layout === 'switching' ? true : config.switching,
  };

  const addLine = (maxItems = Infinity) => plan.lines.push({ servers: [], maxItems }) - 1;
  const addServer = (line: number, kind: ServerKind, cashier: number, scanFactor = 1) => {
    plan.lines[line].servers.push(plan.servers.push({ kind, line, cashier, scanFactor }) - 1);
  };

  if (layout === 'shared') {
    const line = addLine();
    for (let i = 0; i < tills; i++) addServer(line, 'till', i);
    return plan;
  }

  // With a single till there is nothing to set aside: every layout is one line and one cashier.
  const special = tills >= 2;
  const express = layout === 'express' && special;
  const kiosks = layout === 'self' && special;
  const staffed = kiosks ? tills - 1 : tills;

  for (let i = 0; i < staffed; i++) {
    const isExpress = express && i === 0;
    addServer(
      addLine(isExpress ? config.expressLimit : Infinity),
      isExpress ? 'express' : 'till',
      i,
    );
  }
  if (kiosks) {
    const line = addLine(config.expressLimit);
    for (let i = 0; i < KIOSKS; i++) addServer(line, 'kiosk', -1, KIOSK_SCAN_FACTOR);
  }
  return plan;
}
