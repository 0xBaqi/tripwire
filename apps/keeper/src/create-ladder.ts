// Create today's cover ladder for each asset. Idempotent: skips rungs that
// already exist for the same asset, barrier and expiry.
//
//   ASSETS=SOL RUNGS=-5,-10,-15,5,10,15 DEPOSITS=5:1000,10:750,15:400 pnpm create-ladder
//
// Negative rungs cover longs (touch below), positive rungs cover shorts.
// After the standard rungs it lists the most-requested user barriers
// (REQUEST_SLOTS per side, REQUEST_DEPOSIT mUSDC each) and records what it did
// with every pending request.
import { buildLadder, DEFAULT_REQUEST_RULES, encodeMarketName, planRequests, realizedVol, touchProbability, type Asset } from "@tripwire/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { Connection, PublicKey } from "@solana/web3.js";
import { devnetClient, need } from "./env";
import { insertMarket, latestSample, marketsWhere, pendingRequests, samplesBetween, updateRequests } from "./db";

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

const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet"; // 1,000 mUSDC, once per hour

async function usdcBalance(conn: Connection, owner: PublicKey, mint: PublicKey): Promise<number> {
  return conn
    .getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner))
    .then((b) => Number(b.value.uiAmount ?? 0))
    .catch(() => 0);
}

/** Make sure the keeper can seed one more market; claims from the faucet once if not. */
async function ensureSeed(conn: Connection, owner: PublicKey, mint: PublicKey, deposit: number, tried: { faucet: boolean }) {
  if ((await usdcBalance(conn, owner, mint)) >= deposit) return true;
  if (tried.faucet) return false;
  tried.faucet = true;
  const res = await fetch(FAUCET, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58() }) });
  const body = (await res.json()) as { signature?: string; error?: string };
  if (!res.ok || !body.signature) {
    console.error(`faucet refused: ${body.error ?? res.status}`);
    return false;
  }
  await conn.confirmTransaction(body.signature, "confirmed");
  console.log("topped up 1,000 mUSDC from the faucet");
  return (await usdcBalance(conn, owner, mint)) >= deposit;
}

/** "5:500,10:250" -> deposit by |rung %|, falling back to `fallback`. */
function depositSchedule(spec: string, fallback: number) {
  const table = new Map(spec.split(",").map((kv) => kv.split(":").map(Number) as [number, number]));
  return (pct: number) => table.get(Math.abs(pct)) ?? fallback;
}

async function main() {
  const assets = (process.env.ASSETS ?? "SOL").split(",") as Asset[];
  // Nearest barriers first: that's where cover demand is, so they get the
  // deepest pools and are created first if mUSDC runs short.
  const rungs = (process.env.RUNGS ?? "-5,-10,-15,5,10,15").split(",").map(Number).sort((a, b) => Math.abs(a) - Math.abs(b));
  const deposits = depositSchedule(process.env.DEPOSITS ?? "5:1000,10:750,15:400", Number(process.env.DEPOSIT_USDC ?? "150"));
  const { client, conn, keypair } = await devnetClient();
  const mint = client.collateralMint;
  const tried = { faucet: false };
  const now = Math.floor(Date.now() / 1000);
  const endTs = nextExpiry(now);

  for (const asset of assets) {
    const ref = await latestSample(asset);
    if (!ref || now - ref.ts > 300) throw new Error(`${asset}: no fresh Pyth sample (sampler down?)`);
    const { sigma, source } = await sigmaFor(asset, now);
    const existing = await marketsWhere(`asset=eq.${asset}&end_ts=eq.${endTs}`);

    for (const pct of rungs) {
      // Match on the rung's percentage from the price it opened at, not the
      // name: barriers are rounded from the live price, so a rerun after the
      // price moved would otherwise build a duplicate ladder.
      if (existing.some((m) => m.listed !== false && Math.round((m.barrier / m.reference_price - 1) * 100) === pct)) {
        console.log(`skip ${asset} ${pct}% (exists for this expiry)`);
        continue;
      }
      const rung = buildLadder(asset, ref.price, now, endTs, [pct])[0]!;
      const name = encodeMarketName(rung);
      const deposit = deposits(pct);

      if (!(await ensureSeed(conn, keypair.publicKey, mint, deposit, tried))) {
        console.error(`stopping: not enough mUSDC to seed ${name}; the next fill run retries`);
        return;
      }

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

    // User requests. A failure here must not undo or block the standard ladder.
    try {
      const deposit = Number(process.env.REQUEST_DEPOSIT ?? "100");
      const rules = { ...DEFAULT_REQUEST_RULES, slotsPerSide: Number(process.env.REQUEST_SLOTS ?? DEFAULT_REQUEST_RULES.slotsPerSide) };
      const pending = await pendingRequests(asset);
      if (!pending.length) continue;
      const live = (await marketsWhere(`asset=eq.${asset}&end_ts=eq.${endTs}`)).filter((m) => m.listed !== false);
      const plan = planRequests(
        pending.map((r) => ({ id: r.id, direction: r.direction, barrier: Number(r.barrier), createdTs: Date.parse(r.created_at) / 1000 })),
        ref.price,
        live.map((m) => ({ marketPda: m.market_pda, direction: m.direction, barrier: m.barrier })),
        now,
        rules,
      );
      for (const d of plan) {
        if (d.action === "wait") continue;
        if (d.action === "skip") await updateRequests(d.ids, { status: "skipped", note: d.note });
        else if (d.action === "merge") await updateRequests(d.ids, { status: "merged", market_pda: d.marketPda, note: `matched the $${d.barrier} rung` });
        else {
          if (!(await ensureSeed(conn, keypair.publicKey, mint, deposit, tried))) {
            console.error(`requests: not enough mUSDC for $${d.barrier}; left pending for the next fill run`);
            break;
          }
          const rung = { asset, barrier: d.barrier, direction: d.direction, openTs: now, endTs, referencePrice: ref.price };
          const name = encodeMarketName(rung);
          const fair = touchProbability({ spot: ref.price, barrier: d.barrier, sigma, remainingSecs: endTs - now });
          const initialPriceBps = Math.min(9900, Math.max(100, Math.round(fair * 10_000)));
          const { marketPda, signature } = await client.send.createMarket({ name, durationSecs: endTs - now, initialPriceBps, depositUsdc: deposit });
          await insertMarket({
            market_pda: marketPda, name, asset, barrier: d.barrier, direction: d.direction,
            open_ts: now, end_ts: endTs, reference_price: ref.price, sigma, initial_price_bps: initialPriceBps,
            create_sig: signature, status: "open",
          });
          await updateRequests(d.ids, { status: "listed", market_pda: marketPda, note: `${d.ids.length} request(s)` });
          console.log(`created requested ${name} (${d.ids.length} request(s)) ${marketPda}`);
        }
      }
    } catch (e) {
      console.error("requests step failed; standard ladder unaffected:", e);
    }
  }
}

if (require.main === module) {
  need("SUPABASE_URL");
  main().catch((e) => { console.error(e); process.exit(1); });
}
