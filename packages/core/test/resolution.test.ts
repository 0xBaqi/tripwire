import { describe, expect, it } from "vitest";
import { resolveMarket, type Candle, type PriceSample } from "../src/resolution";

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

  describe("window boundaries", () => {
    const calm = () => series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);

    it("a candle that opens before the market can't hold it", () => {
      // Covers [-60, 0): entirely before open.
      expect(resolveMarket(m, calm(), [{ ts: -60, low: 120, high: 150 }]).status).toBe("NO");
    });

    it("a candle that straddles the open can't hold it", () => {
      const late = { ...m, openTs: 30 };
      const s = calm().map((x) => (x.ts === 0 ? { ...x, ts: 30 } : x));
      expect(resolveMarket(late, s, [{ ts: 0, low: 120, high: 150 }]).status).toBe("NO");
    });

    it("a candle that opens at expiry can't hold it", () => {
      expect(resolveMarket(m, calm(), [{ ts: 600, low: 120, high: 150 }]).status).toBe("NO");
    });

    it("the last full candle before expiry still holds it", () => {
      expect(resolveMarket(m, calm(), [{ ts: 540, low: 134.9, high: 150 }]).status).toBe("HELD");
    });

    it("a touch exactly at expiry counts", () => {
      const s = calm();
      s[10] = { ts: 600, price: 134.5, conf: 0.05 };
      expect(resolveMarket(m, s, [])).toEqual({ status: "YES", touchPrice: 134.5, touchTs: 600 });
    });

    it("a touch after expiry doesn't", () => {
      const s = [...calm(), { ts: 601, price: 120, conf: 0.05 }];
      expect(resolveMarket(m, s, []).status).toBe("NO");
    });

    it("a touch before open doesn't", () => {
      const s = [{ ts: -1, price: 120, conf: 0.05 }, ...calm()];
      expect(resolveMarket(m, s, []).status).toBe("NO");
    });

    it("a barrier exactly equal to the price is a touch", () => {
      const s = calm();
      s[4] = { ts: 240, price: 135, conf: 0.05 };
      expect(resolveMarket(m, s, []).status).toBe("YES");
    });
  });

  describe("messy data", () => {
    it("confidence exactly at the limit is still valid", () => {
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
      s[5] = { ts: 300, price: 134, conf: 134 * 0.005 };
      expect(resolveMarket(m, s, []).status).toBe("YES");
    });

    it("confidence just over the limit is ignored", () => {
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
      s[5] = { ts: 300, price: 134, conf: 134 * 0.00501 };
      expect(resolveMarket(m, s, []).status).toBe("NO");
    });

    it("out-of-order samples give the earliest touch", () => {
      const s = series([150, 150, 134, 150, 133, 150, 150, 150, 150, 150, 150]).reverse();
      expect(resolveMarket(m, s, [])).toEqual({ status: "YES", touchPrice: 134, touchTs: 120 });
    });

    it("duplicate samples don't change the outcome", () => {
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
      expect(resolveMarket(m, [...s, ...s], [])).toEqual(resolveMarket(m, s, []));
    });

    it("a missing first sample holds the market", () => {
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]).filter((x) => x.ts >= 360);
      expect(resolveMarket(m, s, []).status).toBe("HELD");
    });

    it("zero and negative prices are ignored, not treated as touches", () => {
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
      s[3] = { ts: 180, price: 0, conf: 0 };
      expect(resolveMarket(m, s, []).status).toBe("NO");
    });

    it("an up barrier ignores candles whose high is outside the window", () => {
      const up = { ...m, barrier: 165, direction: "up" as const };
      const s = series([150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150]);
      expect(resolveMarket(up, s, [{ ts: -60, low: 140, high: 170 }, { ts: 600, low: 140, high: 170 }]).status).toBe("NO");
      expect(resolveMarket(up, s, [{ ts: 300, low: 140, high: 166 }]).status).toBe("HELD");
    });
  });
});
