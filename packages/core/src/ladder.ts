import type { Asset, CoverMarket } from "./types.js";

/** Default ladder: barriers at these % moves from the reference price. */
export const DEFAULT_RUNGS = [-5, -10, -15] as const;

/** Round a barrier to a sensible tick for display and naming. */
export function roundBarrier(price: number): number {
  const tick = price >= 1000 ? 10 : price >= 100 ? 0.5 : 0.01;
  return Math.round(price / tick) * tick;
}

export function buildLadder(
  asset: Asset,
  referencePrice: number,
  openTs: number,
  endTs: number,
  rungsPct: readonly number[] = DEFAULT_RUNGS,
): Omit<CoverMarket, "marketId">[] {
  return rungsPct.map((pct) => {
    const barrier = roundBarrier(referencePrice * (1 + pct / 100));
    return { asset, barrier, direction: pct < 0 ? "down" : "up", openTs, endTs, referencePrice };
  });
}

// Market name: "TW:SOL<=142.5:2026-12-05T16:00Z" (must be 1–64 bytes for pm-AMM).
const NAME_RE = /^TW:(SOL|ETH|BTC)(<=|>=)(\d+(?:\.\d+)?):(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})Z$/;

export function encodeMarketName(m: Pick<CoverMarket, "asset" | "barrier" | "direction" | "endTs">): string {
  const iso = new Date(m.endTs * 1000).toISOString().slice(0, 16);
  const name = `TW:${m.asset}${m.direction === "down" ? "<=" : ">="}${+m.barrier.toFixed(2)}:${iso}Z`;
  if (new TextEncoder().encode(name).length > 64) throw new Error("market name exceeds 64 bytes");
  return name;
}

export function decodeMarketName(
  name: string,
): Pick<CoverMarket, "asset" | "barrier" | "direction" | "endTs"> | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  return {
    asset: m[1] as Asset,
    direction: m[2] === "<=" ? "down" : "up",
    barrier: Number(m[3]),
    endTs: Date.parse(`${m[4]}:00Z`) / 1000,
  };
}
