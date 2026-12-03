import { describe, expect, it } from "vitest";
import { planRebalance } from "../src/rebalance";

describe("planRebalance", () => {
  it("sells an overpriced pool down to the model, never below the 1% floor", () => {
    expect(planRebalance(0.31, 0.0001)).toEqual({ buy: "no", target: 0.01 });
    expect(planRebalance(0.72, 0.2)).toEqual({ buy: "no", target: 0.2 });
  });
  it("buys an underpriced pool up to the model", () => {
    expect(planRebalance(0.01, 0.11)).toEqual({ buy: "yes", target: 0.11 });
  });
  it("leaves pools inside the fair band alone", () => {
    expect(planRebalance(0.1, 0.11)).toBeNull(); // 1¢ gap
    expect(planRebalance(0.4, 0.45)).toBeNull(); // 5¢ but only 11% relative
  });
  it("does nothing when the pool already sits at the floor", () => {
    expect(planRebalance(0.01, 0)).toBeNull(); // floor: nothing to sell
    expect(planRebalance(0.03, 0)).toBeNull(); // within the 3¢ gap
    expect(planRebalance(0.04, 0)).toEqual({ buy: "no", target: 0.01 });
  });
  it("rejects nonsense inputs", () => {
    expect(planRebalance(NaN, 0.1)).toBeNull();
    expect(planRebalance(0.5, 1.2)).toBeNull();
  });
});
