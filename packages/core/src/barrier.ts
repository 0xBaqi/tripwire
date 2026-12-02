// Barrier-touch probability ("fair price" of a cover market's YES share).
//
// Model: log price follows Brownian motion with zero risk-neutral rate,
// X_t = ln(S_t/S_0) = -σ²t/2 + σW_t. The probability that the running
// minimum (or maximum) reaches the barrier before T has a closed form from
// the reflection principle. Settlement samples once per minute, so we apply
// the Broadie–Glasserman continuity correction, which moves the barrier
// away from spot by exp(β σ √Δt), β ≈ 0.5826.

const BG_BETA = 0.5826;
export const SECONDS_PER_YEAR = 365 * 24 * 3600;

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf, |err| < 1.5e-7). */
export function normCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export interface TouchInput {
  spot: number;
  barrier: number;
  /** Annualised volatility, e.g. 0.6 for 60%. */
  sigma: number;
  /** Time remaining, seconds. */
  remainingSecs: number;
  /** Sampling interval of the settlement feed, seconds. 0 = continuous. */
  sampleSecs?: number;
}

/**
 * Probability that price touches `barrier` before expiry.
 * Direction is inferred: barrier below spot = down-touch, above = up-touch.
 */
export function touchProbability({ spot, barrier, sigma, remainingSecs, sampleSecs = 60 }: TouchInput): number {
  if (!(spot > 0 && barrier > 0 && sigma >= 0)) throw new Error("invalid touch input");
  const down = barrier < spot;
  if (barrier === spot) return 1;
  if (remainingSecs <= 0 || sigma === 0) return 0;

  const T = remainingSecs / SECONDS_PER_YEAR;
  const shift = Math.exp(BG_BETA * sigma * Math.sqrt(sampleSecs / SECONDS_PER_YEAR));
  const B = down ? barrier / shift : barrier * shift;

  const sT = sigma * Math.sqrt(T);
  const half = (sigma * sigma * T) / 2;
  const b = Math.log(B / spot);
  const ratio = spot / B; // = exp(2νb/σ²) with ν = -σ²/2

  const p = down
    ? normCdf((b + half) / sT) + ratio * normCdf((b - half) / sT)
    : normCdf((-b - half) / sT) + ratio * normCdf((-b + half) / sT);
  return Math.min(1, Math.max(0, p));
}

/** Annualised realised volatility from a price series sampled every `stepSecs`. */
export function realizedVol(prices: number[], stepSecs: number): number {
  if (prices.length < 3) throw new Error("need at least 3 prices");
  const r: number[] = [];
  for (let i = 1; i < prices.length; i++) r.push(Math.log(prices[i]! / prices[i - 1]!));
  const mean = r.reduce((a, x) => a + x, 0) / r.length;
  const v = r.reduce((a, x) => a + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * (SECONDS_PER_YEAR / stepSecs));
}

export type PriceVerdict = "cheap" | "fair" | "expensive";

/**
 * Compare the pool's YES price to the model price. A pool is only cheap or
 * expensive when it differs by more than `band` relative AND by more than
 * `minGap` in absolute price: near zero, a ratio alone calls 1¢ against a
 * 0.01% model "100x overpriced" when the dollar difference is noise.
 */
export function priceVerdict(poolPrice: number, fairPrice: number, band = 0.15, minGap = 0.03): PriceVerdict {
  const gap = poolPrice - fairPrice;
  if (Math.abs(gap) <= minGap) return "fair";
  if (fairPrice <= 0) return "expensive";
  const rel = poolPrice / fairPrice - 1;
  if (rel > band) return "expensive";
  if (rel < -band) return "cheap";
  return "fair";
}
