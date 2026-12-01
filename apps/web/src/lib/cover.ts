// Turn a position into a concrete cover order on a pm-AMM pool.
import type { MarketAccount } from "@pm-amm/sdk";
import { liquidationPrice, type Position } from "@tripwire/core";
import { quoteSwap, type SwapQuote } from "./pm/pm-amm-helpers";
import type { Rung } from "./useTripwire";

const MICRO = 1_000_000;

export interface CoverOrder {
  /** USDC spent, raw 6-dp units, fee included. */
  amountIn: number;
  quote: SwapQuote;
  premium: number;
  shares: number;
  /** Net if the barrier is touched and the position is liquidated. */
  ifTouched: number;
  /** Net if the barrier is never touched (position P&L excluded). */
  ifNotTouched: number;
  /** Average price per YES share, fee included. */
  avgCost: number;
}

/**
 * Smallest buy whose YES output reaches `payout` shares. A buy of N USDC
 * always returns at least 0.98·N shares, so N ≤ payout / 0.98 bounds it.
 */
export function orderForPayout(m: MarketAccount, payout: number, collateral: number): CoverOrder {
  const target = Math.round(payout * MICRO);
  let lo = 0;
  let hi = Math.ceil(target / 0.98) + 1;
  for (let i = 0; i < 48 && hi - lo > 1; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (quoteSwap(m, "usdcToYes", mid).out >= target) hi = mid;
    else lo = mid;
  }
  const quote = quoteSwap(m, "usdcToYes", hi);
  const premium = hi / MICRO;
  const shares = quote.out / MICRO;
  return {
    amountIn: hi,
    quote,
    premium,
    shares,
    ifTouched: -collateral + shares - premium,
    ifNotTouched: -premium,
    avgCost: shares > 0 ? premium / shares : 0,
  };
}

export type Recommendation =
  | { kind: "rung"; rung: Rung; liq: number }
  | { kind: "too-close"; liq: number; nearest: Rung } // liquidation before the first barrier
  | { kind: "none"; liq: number | null; reason: string };

/**
 * For a long: the deepest buyable barrier still at or above the liquidation
 * price, so the barrier is touched no later than liquidation.
 */
export function recommend(p: Position, rungs: Rung[]): Recommendation {
  let liq: number;
  try {
    liq = liquidationPrice(p);
  } catch (e) {
    return { kind: "none", liq: null, reason: e instanceof Error ? e.message : String(e) };
  }
  if (p.side !== "long") return { kind: "none", liq, reason: "Short cover (upside barriers) isn't live yet." };
  const live = rungs.filter((r) => r.buyable && r.row.direction === "down").sort((a, b) => b.row.barrier - a.row.barrier);
  if (!live.length) return { kind: "none", liq, reason: "No open cover markets right now." };
  const atOrAbove = live.filter((r) => r.row.barrier >= liq);
  if (!atOrAbove.length) return { kind: "too-close", liq, nearest: live[0]! };
  const best = atOrAbove[atOrAbove.length - 1]!;
  // If even the deepest rung is far above liq, cover still triggers first, just early.
  return { kind: "rung", rung: best, liq };
}
