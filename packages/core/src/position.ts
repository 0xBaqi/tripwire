import type { Position } from "./types";

/** pm-AMM charges 2% on the USDC leg of a buy. */
export const SWAP_FEE = 0.02;

/**
 * Approximate liquidation price for an isolated-margin perp.
 * Ignores fees and funding; venues differ in the details, so the UI labels
 * this "estimated". `maintenanceMargin` is a fraction of notional.
 */
export function liquidationPrice(p: Position, maintenanceMargin = 0.01): number {
  if (p.leverage <= 1) throw new Error("leverage must be > 1 to have a liquidation price");
  const move = 1 / p.leverage - maintenanceMargin;
  if (move <= 0) throw new Error("leverage too high for maintenance margin");
  return p.side === "long" ? p.entryPrice * (1 - move) : p.entryPrice * (1 + move);
}

/**
 * Where the liquidation price moves if `extraUsd` is added as margin instead
 * of buying cover. A position of `notionalUsd` at `entryPrice` holds
 * notional/entry units, so each extra dollar of margin absorbs 1/units more of
 * an adverse move. Linear, so it holds for isolated and cross margin alike
 * (fees and funding ignored, as above).
 */
export function liquidationWithExtraMargin(liq: number, entryPrice: number, notionalUsd: number, side: Position["side"], extraUsd: number): number {
  if (!(notionalUsd > 0 && entryPrice > 0)) throw new Error("notional and entry must be > 0");
  const shift = (extraUsd * entryPrice) / notionalUsd;
  return side === "long" ? Math.max(0, liq - shift) : liq + shift;
}

/** Percentage distance from spot to a level, signed (negative = below). */
export function distancePct(spot: number, level: number): number {
  return (level / spot - 1) * 100;
}

export interface CoverPlan {
  /** USDC spent including fee. */
  premiumUsd: number;
  /** YES shares received (each pays 1 USDC if touched). */
  shares: number;
  /** Net result if the barrier is touched and the position is liquidated. */
  ifTouched: number;
  /** Net result if never touched (premium lost; position P&L excluded). */
  ifNotTouched: number;
  /** Fraction of the liquidation loss recovered if touched. */
  coverRatio: number;
}

/**
 * Plan cover for a position. `avgYesPrice` is the average execution price per
 * share from a real pool quote (slippage included, fee excluded). Size by
 * either a premium budget or a target payout.
 */
export function planCover(
  p: Position,
  avgYesPrice: number,
  size: { budgetUsd: number } | { targetPayoutUsd: number },
): CoverPlan {
  if (!(avgYesPrice > 0 && avgYesPrice < 1)) throw new Error("avgYesPrice must be in (0,1)");
  let shares: number;
  let premiumUsd: number;
  if ("budgetUsd" in size) {
    premiumUsd = size.budgetUsd;
    shares = (premiumUsd * (1 - SWAP_FEE)) / avgYesPrice;
  } else {
    shares = size.targetPayoutUsd;
    premiumUsd = (shares * avgYesPrice) / (1 - SWAP_FEE);
  }
  const loss = p.collateralUsd;
  return {
    premiumUsd,
    shares,
    ifTouched: -loss + shares - premiumUsd,
    ifNotTouched: -premiumUsd,
    coverRatio: loss > 0 ? shares / loss : 0,
  };
}
