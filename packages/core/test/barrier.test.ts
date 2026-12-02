import { describe, expect, it } from "vitest";
import { normCdf, priceVerdict, realizedVol, SECONDS_PER_YEAR, touchProbability } from "../src/barrier";

// Deterministic RNG + Box–Muller so the Monte Carlo check is reproducible.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 2 ** 32;
}
function gauss(u: () => number) {
  return Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/** Simulate per-minute sampled GBM and count barrier touches. */
function monteCarlo(barrierRatio: number, sigma: number, secs: number, paths: number, seed = 7) {
  const u = rng(seed);
  const steps = Math.round(secs / 60);
  const dt = 60 / SECONDS_PER_YEAR;
  const drift = -0.5 * sigma * sigma * dt;
  const vol = sigma * Math.sqrt(dt);
  const lb = Math.log(barrierRatio);
  const down = barrierRatio < 1;
  let hits = 0;
  for (let p = 0; p < paths; p++) {
    let x = 0;
    for (let i = 0; i < steps; i++) {
      x += drift + vol * gauss(u);
      if (down ? x <= lb : x >= lb) { hits++; break; }
    }
  }
  return hits / paths;
}

describe("normCdf", () => {
  it("matches known values", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normCdf(-1)).toBeCloseTo(0.1587, 4);
  });
});

describe("touchProbability", () => {
  it("is 1 at the barrier and 0 with no time left", () => {
    expect(touchProbability({ spot: 100, barrier: 100, sigma: 0.6, remainingSecs: 3600 })).toBe(1);
    expect(touchProbability({ spot: 100, barrier: 90, sigma: 0.6, remainingSecs: 0 })).toBe(0);
  });

  it("rises with volatility and time, falls with distance", () => {
    const base = { spot: 100, barrier: 90, sigma: 0.6, remainingSecs: 86_400 };
    const p = touchProbability(base);
    expect(touchProbability({ ...base, sigma: 0.9 })).toBeGreaterThan(p);
    expect(touchProbability({ ...base, remainingSecs: 3 * 86_400 })).toBeGreaterThan(p);
    expect(touchProbability({ ...base, barrier: 85 })).toBeLessThan(p);
  });

  it("is about twice the terminal probability (reflection principle)", () => {
    // For small σ²T, P(touch) ≈ 2·P(S_T ≤ B).
    const sigma = 0.6, T = 86_400;
    const p = touchProbability({ spot: 100, barrier: 97, sigma, remainingSecs: T, sampleSecs: 0 });
    const sT = sigma * Math.sqrt(T / SECONDS_PER_YEAR);
    const terminal = normCdf((Math.log(0.97) + (sT * sT) / 2) / sT);
    expect(p / terminal).toBeGreaterThan(1.9);
    expect(p / terminal).toBeLessThan(2.05);
  });

  it.each([
    [0.95, 0.8, 86_400],
    [0.9, 0.8, 3 * 86_400],
    [1.05, 0.6, 86_400],
  ])("matches per-minute Monte Carlo (barrier %s, σ %s, %ss)", (ratio, sigma, secs) => {
    const model = touchProbability({ spot: 1, barrier: ratio, sigma, remainingSecs: secs, sampleSecs: 60 });
    const mc = monteCarlo(ratio, sigma, secs, 8000);
    expect(Math.abs(model - mc)).toBeLessThan(0.02);
  });
});

describe("realizedVol", () => {
  it("recovers the volatility of simulated per-minute prices", () => {
    const u = rng(42);
    const sigma = 0.7, dt = 60 / SECONDS_PER_YEAR;
    const prices = [100];
    for (let i = 0; i < 20_000; i++) prices.push(prices[i]! * Math.exp(sigma * Math.sqrt(dt) * gauss(u)));
    expect(realizedVol(prices, 60)).toBeCloseTo(sigma, 1);
  });
});

describe("priceVerdict", () => {
  it("classifies relative to fair price", () => {
    expect(priceVerdict(0.2, 0.1)).toBe("expensive");
    expect(priceVerdict(0.05, 0.1)).toBe("cheap");
    expect(priceVerdict(0.105, 0.1)).toBe("fair");
    // Near zero, a big ratio with a tiny absolute gap is not overpriced.
    expect(priceVerdict(0.01, 0.0001)).toBe("fair");
    expect(priceVerdict(0.02, 0)).toBe("fair");
    expect(priceVerdict(0.72, 0.005)).toBe("expensive");
    expect(priceVerdict(0.08, 0)).toBe("expensive");
    expect(priceVerdict(0.18, 0.12)).toBe("expensive");
    expect(priceVerdict(0.12, 0.18)).toBe("cheap");
  });
});
