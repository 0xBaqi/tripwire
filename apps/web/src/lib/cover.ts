// Turn a position into a concrete cover order on a pm-AMM pool.
import type { MarketAccount } from "@pm-amm/sdk";
import { liquidationPrice, priceVerdict, type Position } from "@tripwire/core";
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
  | { kind: "rung"; rung: Rung; liq: number; /** A closer barrier was skipped because its pool trades well above the model. */ skipped?: Rung }
  | { kind: "too-close"; liq: number; nearest: Rung } // liquidation before the first barrier
  | { kind: "overpriced"; liq: number; nearest: Rung } // every usable barrier trades far above the model
  | { kind: "none"; liq: number | null; reason: string };

/**
 * Pick the barrier that is touched no later than liquidation and as close to
 * it as possible. Longs use downside barriers at or above the liquidation
 * price; shorts use upside barriers at or below it.
 *
 * Pool prices only move when someone trades, while the model's odds decay
 * toward zero as expiry nears, so a pool can drift far above fair value. The
 * default skips such a pool for the next barrier that still prices near the
 * model. If every candidate is overpriced there is no default: the ticket
 * explains why, and the user can still pick a barrier by hand.
 */
export function recommend(p: Position, rungs: Rung[], liqOverride?: number | null): Recommendation {
  let liq: number;
  try {
    // An imported position carries its venue's own liquidation price.
    liq = liqOverride && liqOverride > 0 ? liqOverride : liquidationPrice(p);
  } catch (e) {
    return { kind: "none", liq: null, reason: e instanceof Error ? e.message : String(e) };
  }
  const dir = p.side === "long" ? "down" : "up";
  const live = rungs.filter((r) => r.buyable && r.row.listed !== false && r.row.direction === dir);
  if (!live.length) return { kind: "none", liq, reason: `No open ${p.side === "long" ? "downside" : "upside"} cover markets right now.` };
  const beforeLiq = live.filter((r) => (dir === "down" ? r.row.barrier >= liq : r.row.barrier <= liq));
  // Nearest to spot first, so the last one is the closest to liquidation.
  const bySpot = (a: Rung, b: Rung) => (dir === "down" ? b.row.barrier - a.row.barrier : a.row.barrier - b.row.barrier);
  if (!beforeLiq.length) return { kind: "too-close", liq, nearest: [...live].sort(bySpot)[0]! };
  const sorted = beforeLiq.sort(bySpot);
  const closest = sorted[sorted.length - 1]!;
  if (!overpriced(closest)) return { kind: "rung", rung: closest, liq };
  const fair = [...sorted].reverse().find((r) => !overpriced(r));
  return fair ? { kind: "rung", rung: fair, liq, skipped: closest } : { kind: "overpriced", liq, nearest: closest };
}

export function overpriced(r: Rung): boolean {
  return r.poolPrice != null && r.fairPrice != null && priceVerdict(r.poolPrice, r.fairPrice) === "expensive";
}

/**
 * Most expensive average price we let a cover order reach: twice the pool
 * price (at least +10 points), never above 95¢ per $1 of payout. Past that,
 * the order mostly pays for slippage on a thin pool.
 */
export function costCap(poolPrice: number): number {
  return Math.min(0.95, Math.max(poolPrice * 2, poolPrice + 0.1));
}

/** Largest payout whose average cost stays under the cap (0 if none). */
export function maxPayout(m: MarketAccount, poolPrice: number, collateral: number): number {
  const cap = costCap(poolPrice);
  const ok = (payout: number) => {
    try {
      return orderForPayout(m, payout, collateral).avgCost <= cap;
    } catch {
      return false;
    }
  };
  if (!ok(1)) return 0;
  let lo = 1;
  let hi = 1;
  while (hi < 1e7 && ok(hi * 2)) hi *= 2;
  hi *= 2;
  for (let i = 0; i < 40 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo);
}
