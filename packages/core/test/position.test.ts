import { describe, expect, it } from "vitest";
import { distancePct, liquidationPrice, liquidationWithExtraMargin, planCover } from "../src/position";
import type { Position } from "../src/types";

const long: Position = { asset: "SOL", side: "long", entryPrice: 200, leverage: 5, collateralUsd: 1000 };

describe("liquidationPrice", () => {
  it("long 5x at 200 with 1% MM liquidates at 162", () => {
    expect(liquidationPrice(long)).toBeCloseTo(162, 6);
  });
  it("short is symmetric", () => {
    expect(liquidationPrice({ ...long, side: "short" })).toBeCloseTo(238, 6);
  });
  it("rejects leverage that can't be liquidated or is too high", () => {
    expect(() => liquidationPrice({ ...long, leverage: 1 })).toThrow();
    expect(() => liquidationPrice({ ...long, leverage: 200 })).toThrow();
  });
  it("distancePct", () => {
    expect(distancePct(200, 162)).toBeCloseTo(-19, 6);
  });
});

describe("planCover", () => {
  it("budget sizing applies the 2% fee", () => {
    const plan = planCover(long, 0.1, { budgetUsd: 100 });
    expect(plan.shares).toBeCloseTo(980, 6);
    expect(plan.ifNotTouched).toBe(-100);
    expect(plan.ifTouched).toBeCloseTo(-1000 + 980 - 100, 6);
  });
  it("payout sizing inverts budget sizing", () => {
    const a = planCover(long, 0.1, { targetPayoutUsd: 1000 });
    const b = planCover(long, 0.1, { budgetUsd: a.premiumUsd });
    expect(b.shares).toBeCloseTo(1000, 6);
    expect(a.coverRatio).toBeCloseTo(1, 6);
  });
  it("rejects impossible prices", () => {
    expect(() => planCover(long, 0, { budgetUsd: 10 })).toThrow();
    expect(() => planCover(long, 1, { budgetUsd: 10 })).toThrow();
  });
});

describe("liquidationWithExtraMargin", () => {
  it("matches recomputing liquidation with the larger collateral", () => {
    // 5x long, $1,000 collateral, $5,000 notional. Adding $250 margin is the same as 4x on $1,250.
    const after = liquidationWithExtraMargin(162, 200, 5000, "long", 250);
    expect(after).toBeCloseTo(liquidationPrice({ ...long, leverage: 5000 / 1250 }), 6);
  });
  it("moves a short's liquidation up", () => {
    expect(liquidationWithExtraMargin(238, 200, 5000, "short", 250)).toBeCloseTo(248, 6);
  });
  it("never goes below zero", () => {
    expect(liquidationWithExtraMargin(10, 200, 5000, "long", 1e6)).toBe(0);
  });
});
