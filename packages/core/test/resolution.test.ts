import { describe, expect, it } from "vitest";
import { resolveMarket, type Candle, type PriceSample } from "../src/resolution.js";

const m = { barrier: 135, direction: "down" as const, openTs: 0, endTs: 600 };
const series = (prices: number[], conf = 0.05): PriceSample[] => prices.map((price, i) => ({ ts: i * 60, price, conf }));
const flatCandles = (low: number): Candle[] => Array.from({ length: 11 }, (_, i) => ({ ts: i * 60, low, high: 150 }));

describe("resolveMarket", () => {
  it("YES on the first valid touching sample", () => {
    const r = resolveMarket(m, series([150, 140, 134.9, 150, 150, 150, 150, 150, 150, 150, 150]), []);
    expect(r).toEqual({ status: "YES", touchPrice: 134.9, touchTs: 120 });
  });

  it("NO when nothing touches and the cross-check agrees", () => {
    const r = resolveMarket(m, series([150, 145, 140, 141, 150, 150, 150, 150, 150, 150, 150]), flatCandles(139));
    expect(r).toEqual({ status: "NO", windowMin: 140 });
  });

  it("ignores a bad print with a wide confidence interval", () => {
    const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
    s[3] = { ts: 180, price: 120, conf: 5 };
    expect(resolveMarket(m, s, flatCandles(149)).status).toBe("NO");
  });

  it("HELD when a candle touched between samples", () => {
    const r = resolveMarket(m, series([150, 140, 140, 140, 140, 140, 140, 140, 140, 140, 140]), [{ ts: 240, low: 134.8, high: 141 }]);
    expect(r.status).toBe("HELD");
  });

  it("HELD on a data gap", () => {
    const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]).filter((x) => x.ts < 120 || x.ts > 480);
    expect(resolveMarket(m, s, []).status).toBe("HELD");
  });

  it("HELD on missing tail coverage", () => {
    const s = series([150, 150, 150]);
    expect(resolveMarket(m, s, []).status).toBe("HELD");
  });

  it("up barrier for short cover", () => {
    const up = { ...m, barrier: 165, direction: "up" as const };
    expect(resolveMarket(up, series([150, 160, 165.2, 150, 150, 150, 150, 150, 150, 150, 150]), []).status).toBe("YES");
  });
});
