// Core domain types. Logic is implemented from Dec 1.

export type Asset = "SOL" | "ETH" | "BTC";
export type Side = "long" | "short";

export interface Position {
  asset: Asset;
  side: Side;
  entryPrice: number;
  leverage: number;
  collateralUsd: number;
}

export interface CoverMarket {
  marketId: string;
  asset: Asset;
  /** Price level that triggers YES. */
  barrier: number;
  /** "down" pays if price falls to the barrier (long cover); "up" for short cover. */
  direction: "down" | "up";
  openTs: number;
  endTs: number;
  referencePrice: number;
}

export interface CoverQuote {
  market: CoverMarket;
  yesPrice: number;
  fairPrice: number;
  sharesNeeded: number;
  premiumUsd: number;
  outcomeIfTouched: number;
  outcomeIfNotTouched: number;
}

export type Resolution =
  | { status: "YES"; touchPrice: number; touchTs: number }
  | { status: "NO"; windowMin: number }
  | { status: "HELD"; reason: string };
