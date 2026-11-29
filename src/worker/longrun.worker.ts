import { runLongRun, type LayoutId, type LongRunResult, type StoreConfig } from '../sim';

export interface LongRunRequest {
  config: StoreConfig;
  layout: LayoutId;
  seed: number;
  customers: number;
  warmup: number;
  /** Shoppers between two progress messages. */
  every: number;
}

self.onmessage = (event: MessageEvent<LongRunRequest>) => {
  const { config, layout, seed, customers, warmup, every } = event.data;
  runLongRun(config, layout, seed, {
    customers,
    warmup,
    every,
    onProgress: (result: LongRunResult) => self.postMessage(result),
  });
};
