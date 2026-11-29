export type LayoutId = 'separate' | 'shared' | 'express' | 'blind' | 'switching' | 'self';
export type ChoiceRule = 'people' | 'items' | 'random';
export type BasketShape = 'longtail' | 'twokinds' | 'memoryless';

export interface StoreConfig {
  /** Staffed tills. */
  tills: number;
  /** Work arriving per till, as a share of what an average cashier can do. 1 is saturation. */
  load: number;
  /** Mean number of items in a basket. */
  basketMean: number;
  /** Standard deviation of the basket size as a share of its mean. */
  basketSpread: number;
  basketShape: BasketShape;
  /** Seconds to scan one item. */
  scanTime: number;
  /** Mean seconds to pay and pack up. */
  payTime: number;
  /** Share of shoppers who cause a hold-up: a price check, a forgotten item. */
  slowShare: number;
  /** How much cashiers differ in speed (sd / mean). */
  cashierSpread: number;
  /** How a shopper picks among separate lines. */
  choice: ChoiceRule;
  /** Whether the last person in a line moves when another line would get them served sooner. */
  switching: boolean;
  /** Largest basket allowed at the express till and at self-checkout. */
  expressLimit: number;
  /** Seconds during which shoppers keep arriving. After that the tills clear what is left. */
  duration: number;
}

/**
 * The shoppers of one run, as parallel arrays. They are made once per seed and handed to every
 * lane, so the lanes cannot differ in who turns up, when, or with what.
 */
export interface Customers {
  count: number;
  /** Seconds, ascending. */
  arrival: Float64Array;
  /** Whole items, used for drawing and for the express limit. */
  items: Uint16Array;
  /** Seconds of scanning at an average cashier. */
  scanWork: Float64Array;
  /** Seconds that no cashier can speed up: paying, plus any hold-up. */
  fixedWork: Float64Array;
  /** 1 if this shopper causes a hold-up. */
  slow: Uint8Array;
  /** A uniform number per shopper: their random line choice, and the coin for ties. */
  pick: Float64Array;
}
