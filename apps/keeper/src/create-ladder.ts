// Create today's cover ladder for each asset. Idempotent: skips rungs that
// already exist for the same asset, barrier and expiry.
//
//   ASSETS=SOL RUNGS=-5,-10,-15 DEPOSIT_USDC=200 pnpm create-ladder
import { buildLadder, encodeMarketName, realizedVol, touchProbability, type Asset } from "@tripwire/core";
import { devnetClient, need } from "./env";
import { insertMarket, latestSample, marketsWhere, samplesBetween } from "./db";

const FALLBACK_SIGMA: Record<Asset, number> = { SOL: 0.7, ETH: 0.6, BTC: 0.45 };
const MIN_HOURS_TO_EXPIRY = 6;
const EXPIRY_HOUR_UTC = 16;

/** Next 16:00 UTC at least MIN_HOURS_TO_EXPIRY away. */
export function nextExpiry(nowSec: number): number {
  const d = new Date(nowSec * 1000);
  d.setUTCHours(EXPIRY_HOUR_UTC, 0, 0, 0);
  let end = d.getTime() / 1000;
  while (end - nowSec < MIN_HOURS_TO_EXPIRY * 3600) end += 86_400;
  return end;
}

async function sigmaFor(asset: Asset, now: number): Promise<{ sigma: number; source: string }> {
  const s = await samplesBetween(asset, now - 86_400, now);
  if (s.length < 120) return { sigma: FALLBACK_SIGMA[asset], source: `fallback (${s.length} samples)` };
  const step = (s[s.length - 1]!.ts - s[0]!.ts) / (s.length - 1);
  return { sigma: realizedVol(s.map((x) => x.price), step), source: `realized 24h (${s.length} samples)` };
}

async function main() {
  const assets = (process.env.ASSETS ?? "SOL").split(",") as Asset[];
  const rungs = (process.env.RUNGS ?? "-5,-10,-15").split(",").map(Number);
  const deposit = Number(process.env.DEPOSIT_USDC ?? "200");
  const { client } = await devnetClient();
  const now = Math.floor(Date.now() / 1000);
  const endTs = nextExpiry(now);

  for (const asset of assets) {
    const ref = await latestSample(asset);
    if (!ref || now - ref.ts > 300) throw new Error(`${asset}: no fresh Pyth sample (sampler down?)`);
    const { sigma, source } = await sigmaFor(asset, now);
    const existing = await marketsWhere(`asset=eq.${asset}&end_ts=eq.${endTs}`);

    for (const rung of buildLadder(asset, ref.price, now, endTs, rungs)) {
      const name = encodeMarketName(rung);
      if (existing.some((m) => m.name === name)) { console.log(`skip ${name} (exists)`); continue; }

      // Open the pool at the model's fair price instead of 50%.
      const fair = touchProbability({ spot: ref.price, barrier: rung.barrier, sigma, remainingSecs: endTs - now });
      const initialPriceBps = Math.min(9900, Math.max(100, Math.round(fair * 10_000)));
      const { marketPda, signature } = await client.send.createMarket({ name, durationSecs: endTs - now, initialPriceBps, depositUsdc: deposit });

      await insertMarket({
        market_pda: marketPda, name, asset, barrier: rung.barrier, direction: rung.direction,
        open_ts: now, end_ts: endTs, reference_price: ref.price, sigma, initial_price_bps: initialPriceBps,
        create_sig: signature, status: "open",
      });
      console.log(`created ${name} at ${(initialPriceBps / 100).toFixed(1)}% (σ ${sigma.toFixed(2)}, ${source}) ${marketPda}`);
    }
  }
}

if (require.main === module) {
  need("SUPABASE_URL");
  main().catch((e) => { console.error(e); process.exit(1); });
}
