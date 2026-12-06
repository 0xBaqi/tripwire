// The keeper as market maker. pm-AMM pools only move when someone trades, and
// nobody arbitrages devnet pools, so prices drift away from the model: one buy
// left a rung at 31% against a 0% model, and a fall in SOL left another at 1%
// against an 11% model. Every run, for each live, untouched rung outside the
// band the app calls "fair", the keeper buys the side that moves the pool back
// toward the model, with a capped budget. Its winning tokens come back through
// resolve.ts (claimWinnings); losing ones are the cost of keeping prices honest.
//
// Runs after `resolve` (which marks touches first). Knobs:
//   REBALANCE=off               skip entirely
//   REBALANCE_POOL_CAP=50       max mUSDC per pool per run
//   REBALANCE_RUN_CAP=150       max mUSDC per run
//   REBALANCE_FLOOR=400         keep at least this much mUSDC for tomorrow's seeds
//   DRY_RUN=1                   print the plan, sign nothing (needs no key)
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, PmAmmClient, type MarketAccount } from "@pm-amm/sdk";
import { planRebalance, touchProbability } from "@tripwire/core";
import { latestSample, marketsWhere } from "./db";
import { devnetClient, need } from "./env";
import { marketState, minOutput, priceAfterBuy, quoteSwap, sizeToTarget } from "./pm-math";

const MICRO = 1_000_000;
const STALE_SPOT_SECS = 300; // no fresh Pyth sample, no trading
const END_BUFFER_SECS = 15 * 60; // leave the last 15 minutes alone
const FAUCET = "https://pm-amm-devnet.vercel.app/api/faucet"; // 1,000 mUSDC, once per hour
const MIN_TRADE = 0.5; // mUSDC; smaller moves aren't worth a transaction

const num = (name: string, d: number) => {
  const v = Number(process.env[name] ?? d);
  return Number.isFinite(v) ? v : d;
};

async function main() {
  if ((process.env.REBALANCE ?? "on") === "off") return console.log("rebalance: off");
  const dry = process.env.DRY_RUN === "1";
  const poolCap = num("REBALANCE_POOL_CAP", 50);
  const runCap = num("REBALANCE_RUN_CAP", 150);
  const floor = num("REBALANCE_FLOOR", 400);
  const now = Math.floor(Date.now() / 1000);

  const programId = new PublicKey(need("PMAMM_PROGRAM_ID"));
  const mint = new PublicKey(need("PMAMM_COLLATERAL_MINT"));
  let conn: Connection;
  let client: PmAmmClient;
  let owner: PublicKey;
  if (dry) {
    conn = new Connection(need("DEVNET_RPC_URL"), "confirmed");
    client = PmAmmClient.readOnly(conn, programId, mint);
    owner = new PublicKey(process.env.KEEPER_PUBKEY ?? "3aEcVD6osQAt9dPjSFHYZYzUpxbpXYqwK9KzZ3egqCmw");
  } else {
    const k = await devnetClient();
    ({ conn, client } = k);
    owner = k.keypair.publicKey;
  }

  const live = (await marketsWhere(`status=eq.open&end_ts=gt.${now + END_BUFFER_SECS}&order=barrier.asc`)).filter((m) => m.listed !== false);
  if (!live.length) return console.log("rebalance: no live rungs");

  const ata = getAssociatedTokenAddressSync(mint, owner);
  let bal = await conn.getTokenAccountBalance(ata).catch(() => null);
  // Out of trading money: the pools drift away from the model and users see
  // bad prices. Top up from the faucet (1,000 mUSDC, once an hour) first.
  if (!dry && (bal?.value.uiAmount ?? 0) - floor < runCap) {
    const res = await fetch(FAUCET, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: owner.toBase58() }) }).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({}))) as { signature?: string; error?: string }) : {};
    if (res?.ok && body.signature) {
      await conn.confirmTransaction(body.signature, "confirmed");
      console.log("rebalance: topped up 1,000 mUSDC from the faucet");
      bal = await conn.getTokenAccountBalance(ata).catch(() => null);
    } else console.log(`rebalance: faucet refused (${body.error ?? res?.status ?? "no response"})`);
  }
  let budget = Math.min(runCap, Math.max(0, (bal?.value.uiAmount ?? 0) - floor));
  if (budget < runCap / 3) console.log(`::warning::rebalance budget low (${budget.toFixed(2)} mUSDC): pools can drift from the model`);
  console.log(`rebalance: ${live.length} rungs, balance ${bal?.value.uiAmount ?? 0}, budget ${budget.toFixed(2)}${dry ? " (dry run)" : ""}`);

  // Plan every rung first, then trade the worst-priced first: in barrier order
  // the run cap went to pools a cent off the model while others sat 80¢ off.
  const todo: { m: (typeof live)[number]; acct: MarketAccount; plan: NonNullable<ReturnType<typeof planRebalance>>; tag: string; gap: number }[] = [];
  const byAsset = new Map<string, Awaited<ReturnType<typeof latestSample>>>();
  for (const m of live) {
    if (!byAsset.has(m.asset)) byAsset.set(m.asset, await latestSample(m.asset));
    const spot = byAsset.get(m.asset);
    if (!spot || now - spot.ts > STALE_SPOT_SECS) {
      console.log(`skip ${m.name}: no fresh ${m.asset} sample`);
      continue;
    }
    // resolve.ts marks touches from samples; also refuse if spot is already past.
    if (m.direction === "down" ? spot.price <= m.barrier : spot.price >= m.barrier) {
      console.log(`skip ${m.name}: spot ${spot.price} is past the barrier`);
      continue;
    }
    const acct = (await client.fetchMarket(new PublicKey(m.market_pda))) as MarketAccount | null;
    if (!acct) continue;
    const st = marketState(acct, now);
    if (st.resolved || st.expired) continue;
    const fair = touchProbability({ spot: spot.price, barrier: m.barrier, sigma: m.sigma, remainingSecs: m.end_ts - now });
    const plan = planRebalance(st.price, fair);
    const tag = `${m.name}: pool ${(st.price * 100).toFixed(1)}% vs model ${(fair * 100).toFixed(1)}%`;
    if (!plan) {
      console.log(`ok   ${tag}`);
      continue;
    }
    todo.push({ m, acct, plan, tag, gap: Math.abs(st.price - fair) });
  }

  todo.sort((a, b) => b.gap - a.gap);
  for (const { m, acct, plan, tag } of todo) {
    const cap = Math.min(poolCap, budget);
    if (cap < MIN_TRADE) {
      console.log(`skip ${tag}: budget spent`);
      continue;
    }
    const dir = plan.buy === "yes" ? "usdcToYes" : "usdcToNo";
    const amountIn = sizeToTarget(acct, dir, plan.target, Math.floor(cap * MICRO), now);
    if (amountIn / MICRO < MIN_TRADE) {
      console.log(`skip ${tag}: move too small`);
      continue;
    }
    const q = quoteSwap(acct, dir, amountIn, now);
    const line = `buy ${plan.buy.toUpperCase()} ${(amountIn / MICRO).toFixed(2)} mUSDC → pool ${(priceAfterBuy(acct, dir, amountIn, now) * 100).toFixed(1)}% (target ${(plan.target * 100).toFixed(1)}%) · ${tag}`;
    if (dry) {
      console.log(`plan ${line}`);
      budget -= amountIn / MICRO;
      continue;
    }
    try {
      const sig = await client.send.swap(new PublicKey(m.market_pda), dir, amountIn, minOutput(q, 100));
      budget -= amountIn / MICRO;
      console.log(`done ${line} ${sig}`);
    } catch (e) {
      console.log(`fail ${line}: ${mapAnchorError(e)?.name ?? String(e).slice(0, 160)}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
