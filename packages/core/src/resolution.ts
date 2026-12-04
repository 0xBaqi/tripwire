import type { CoverMarket, Resolution } from "./types";

/** One Pyth on-chain read stored by the sampler. */
export interface PriceSample {
  ts: number; // Pyth publish time, unix seconds
  price: number;
  conf: number;
}

/** One public-exchange 1-minute candle (cross-check only). */
export interface Candle {
  ts: number; // candle open, unix seconds
  low: number;
  high: number;
}

export interface ResolutionConfig {
  /** Ignore samples whose conf/price exceeds this (bad-print guard). */
  maxConfRatio: number;
  /** HOLD if consecutive valid samples are further apart than this. */
  maxGapSecs: number;
  /** Candle counts as touching if within this fraction of the barrier. */
  crossCheckTolerance: number;
}

export const DEFAULT_RESOLUTION_CONFIG: ResolutionConfig = {
  maxConfRatio: 0.005,
  maxGapSecs: 300,
  crossCheckTolerance: 0.001,
};

/** Cross-check candles are one minute long; `Candle.ts` is the candle's open. */
export const CANDLE_SECS = 60;

const touches = (price: number, m: Pick<CoverMarket, "barrier" | "direction">) =>
  m.direction === "down" ? price <= m.barrier : price >= m.barrier;

/**
 * Apply the rule in docs/RESOLUTION.md. Pyth samples settle; candles can only
 * hold. Pure function: the keeper fetches data, this decides.
 */
export function resolveMarket(
  m: Pick<CoverMarket, "barrier" | "direction" | "openTs" | "endTs">,
  samples: PriceSample[],
  candles: Candle[],
  cfg: ResolutionConfig = DEFAULT_RESOLUTION_CONFIG,
): Resolution {
  const inWindow = samples
    .filter((s) => s.ts >= m.openTs && s.ts <= m.endTs)
    .sort((a, b) => a.ts - b.ts);
  const valid = inWindow.filter((s) => s.price > 0 && s.conf / s.price <= cfg.maxConfRatio);

  // A valid touching print settles YES immediately; gaps after it don't matter.
  const hit = valid.find((s) => touches(s.price, m));
  if (hit) return { status: "YES", touchPrice: hit.price, touchTs: hit.ts };

  if (valid.length === 0) return { status: "HELD", reason: "no valid samples in window" };

  // Coverage: window start, between samples, and window end.
  const points = [m.openTs, ...valid.map((s) => s.ts), m.endTs];
  for (let i = 1; i < points.length; i++) {
    const gap = points[i]! - points[i - 1]!;
    if (gap > cfg.maxGapSecs) {
      return { status: "HELD", reason: `data gap of ${gap}s ending ${new Date(points[i]! * 1000).toISOString()}` };
    }
  }

  const tol = m.direction === "down" ? m.barrier * (1 + cfg.crossCheckTolerance) : m.barrier * (1 - cfg.crossCheckTolerance);
  // A candle covers [ts, ts + 60). Only candles wholly inside the window count:
  // one that starts before open or ends after expiry contains prices from
  // outside the contract and must not hold a market. The partial first minute
  // (markets open mid-minute) is left to the Pyth samples.
  const disagree = candles
    .filter((c) => c.ts >= m.openTs && c.ts + CANDLE_SECS <= m.endTs)
    .find((c) => (m.direction === "down" ? c.low <= tol : c.high >= tol));
  if (disagree) {
    const v = m.direction === "down" ? disagree.low : disagree.high;
    return { status: "HELD", reason: `cross-check candle touched (${v}) at ${new Date(disagree.ts * 1000).toISOString()} but no Pyth sample did` };
  }

  const extreme = m.direction === "down" ? Math.min(...valid.map((s) => s.price)) : Math.max(...valid.map((s) => s.price));
  return { status: "NO", windowMin: extreme };
}
