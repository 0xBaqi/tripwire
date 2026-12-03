import { priceVerdict } from "./barrier";

/**
 * pm-AMM pools only move when someone trades, and nobody arbitrages devnet
 * pools. A single buy can leave a rung priced at 31% against a 0% model, and
 * a fall in SOL can leave one at 1% against an 11% model. The keeper acts as
 * the market maker: when a pool leaves the band the app already calls "fair",
 * it trades the pool back toward the model.
 */
export interface RebalanceOptions {
  /** Same thresholds the app uses to call a price cheap or expensive. */
  band: number;
  minGap: number;
  /** Pools never get pushed past these (the ladder seeds at a 1% floor). */
  floor: number;
  ceiling: number;
}

export const REBALANCE_DEFAULTS: RebalanceOptions = { band: 0.15, minGap: 0.03, floor: 0.01, ceiling: 0.99 };

export interface RebalancePlan {
  /** Side the keeper buys: NO pushes the YES price down, YES pushes it up. */
  buy: "yes" | "no";
  /** YES price to move the pool to. */
  target: number;
}

export function planRebalance(poolPrice: number, fairPrice: number, o: RebalanceOptions = REBALANCE_DEFAULTS): RebalancePlan | null {
  if (!(poolPrice >= 0 && poolPrice <= 1) || !(fairPrice >= 0 && fairPrice <= 1)) return null;
  const verdict = priceVerdict(poolPrice, fairPrice, o.band, o.minGap);
  const target = Math.min(o.ceiling, Math.max(o.floor, fairPrice));
  if (verdict === "expensive" && poolPrice > target) return { buy: "no", target };
  if (verdict === "cheap" && poolPrice < target) return { buy: "yes", target };
  return null;
}
