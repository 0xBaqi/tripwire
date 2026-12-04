// Every run:
//  1. Mark live markets "touched" as soon as a valid Pyth sample hits the
//     barrier, so the web app stops selling cover that has already paid out.
//  2. Close touched markets: withdraw the keeper's liquidity so nobody can buy
//     YES that has already won. pm-AMM can't halt trading or resolve before
//     expiry, so without this a touched pool stays tradable until 16:00 UTC
//     for anyone calling the program directly. The keeper is the only LP, and
//     a withdrawal hands it its exact share of the reserves, so closing costs
//     nothing; matched YES+NO pairs go straight back to mUSDC and the winning
//     remainder is claimed after resolution (step 4).
//  3. Resolve expired markets by the rule in docs/RESOLUTION.md, store the
//     evidence, and send resolveMarket on devnet. HELD markets wait for a human.
//  4. Recycle the keeper's seed liquidity from recently resolved markets:
//     claimLpResiduals pays the LP share out as YES/NO tokens, then
//     claimWinnings turns the winning side back into mUSDC. Without this the
//     daily seed stays locked in the vault. Idempotent: driven by on-chain state.
//
// Manual override for a HELD market (recorded in the evidence):
//   FORCE=<marketPda>:yes|no REASON="..." pnpm resolve
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError } from "@pm-amm/sdk";
import { DEFAULT_RESOLUTION_CONFIG, resolveMarket, type Resolution } from "@tripwire/core";
import { candlesBetween } from "./candles";
import { marketsWhere, samplesBetween, updateMarket, type MarketRow } from "./db";
import { devnetClient } from "./env";

const SETTLE_DELAY_SECS = 120; // let the last samples land before deciding
const RECLAIM_LOOKBACK_SECS = 3 * 86_400;

type Keeper = Awaited<ReturnType<typeof devnetClient>>;

async function tokenBalance(conn: Keeper["conn"], mint: PublicKey, owner: PublicKey): Promise<bigint> {
  const info = await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner)).catch(() => null);
  return info ? BigInt(info.value.amount) : 0n;
}

async function reclaim(m: MarketRow, { conn, keypair, client }: Keeper) {
  const market = new PublicKey(m.market_pda);
  const onchain = await client.fetchMarket(market);
  if (!onchain?.resolved) return;
  const lp = await client.fetchLpPosition(market, keypair.publicKey);
  const winMint = onchain.winningSide === 1 ? client.yesMint(market) : client.noMint(market);
  const before = await tokenBalance(conn, winMint, keypair.publicKey);
  if (lp && BigInt(lp.shares.toString()) > 0n) {
    try {
      await client.send.claimLpResiduals(market);
    } catch (e) {
      const err = mapAnchorError(e);
      if (err?.name !== "NoResidualsToClaim") console.log(`residuals ${m.name}: ${err?.name ?? String(e).slice(0, 120)}`);
    }
  }
  if ((await tokenBalance(conn, winMint, keypair.publicKey)) > 0n) {
    const sig = await client.send.claimWinnings(market);
    console.log(`reclaimed ${m.name} (${before > 0n ? "winnings + " : ""}LP residuals) ${sig}`);
  }
}

async function markTouched(now: number) {
  const live = await marketsWhere(`status=eq.open&end_ts=gt.${now}`);
  for (const m of live) {
    const r = resolveMarket({ barrier: m.barrier, direction: m.direction, openTs: m.open_ts, endTs: now }, await samplesBetween(m.asset, m.open_ts, now), []);
    if (r.status === "YES") {
      await updateMarket(m.market_pda, { status: "touched", touch_price: r.touchPrice, touch_ts: r.touchTs });
      console.log(`touched ${m.name} at ${r.touchPrice}`);
    }
  }
}

/** Step 2. Idempotent: a closed market has no keeper LP shares left. */
async function closeTouched(now: number, { conn, keypair, client }: Keeper) {
  if ((process.env.CLOSE_TOUCHED ?? "on") === "off") return;
  const touched = await marketsWhere(`status=eq.touched&end_ts=gt.${now}`);
  for (const m of touched) {
    const market = new PublicKey(m.market_pda);
    try {
      const [onchain, lp] = await Promise.all([client.fetchMarket(market), client.fetchLpPosition(market, keypair.publicKey)]);
      if (!onchain || onchain.resolved) continue;
      const shares = lp ? BigInt(lp.shares.toString()) : 0n;
      if (shares === 0n) continue;
      const sig = await client.send.withdrawLiquidity(market, lp!.shares);
      const others = BigInt(onchain.totalLpShares.toString()) - shares;
      console.log(`closed ${m.name}: withdrew keeper liquidity ${sig}${others > 0n ? " (::warning:: other LPs remain; their liquidity stays tradable)" : ""}`);
      const pairs = [await tokenBalance(conn, client.yesMint(market), keypair.publicKey), await tokenBalance(conn, client.noMint(market), keypair.publicKey)].reduce((a, b) => (a < b ? a : b));
      if (pairs > 0n) console.log(`  redeemed ${Number(pairs) / 1e6} pairs to mUSDC ${await client.send.redeemPair(market, Number(pairs))}`);
    } catch (e) {
      console.error(`close ${m.name} failed`, mapAnchorError(e)?.name ?? String(e).slice(0, 160));
    }
  }
}

async function settle(m: MarketRow, r: Resolution, client: Keeper["client"], extra: object = {}) {
  const evidence = { rule: "docs/RESOLUTION.md", config: DEFAULT_RESOLUTION_CONFIG, decision: r, decidedAt: new Date().toISOString(), ...extra };
  if (r.status === "HELD") {
    await updateMarket(m.market_pda, { status: "held", evidence });
    console.log(`HELD ${m.name}: ${r.reason}`);
    return;
  }
  const side = r.status === "YES" ? "yes" : "no";
  const onchain = await client.fetchMarket(new PublicKey(m.market_pda));
  const sig = onchain?.resolved ? null : await client.send.resolveMarket(new PublicKey(m.market_pda), side);
  await updateMarket(m.market_pda, {
    status: side === "yes" ? "resolved_yes" : "resolved_no",
    evidence,
    resolve_sig: sig ?? m.resolve_sig ?? null,
    resolved_at: new Date().toISOString(),
    ...(r.status === "YES" ? { touch_price: r.touchPrice, touch_ts: r.touchTs } : {}),
  });
  console.log(`resolved ${m.name} ${side.toUpperCase()} ${sig ?? "(already resolved on-chain)"}`);
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const keeper = await devnetClient();
  const { client } = keeper;

  const force = process.env.FORCE;
  if (force) {
    const [pda, side] = force.split(":");
    if (!pda || (side !== "yes" && side !== "no") || !process.env.REASON) throw new Error("FORCE=<pda>:yes|no and REASON required");
    const [m] = await marketsWhere(`market_pda=eq.${pda}&status=eq.held`);
    if (!m) throw new Error("market not found or not HELD");
    const r: Resolution = side === "yes" ? { status: "YES", touchPrice: m.barrier, touchTs: m.end_ts } : { status: "NO", windowMin: NaN };
    return settle(m, r, client, { manualOverride: { reason: process.env.REASON, previous: m.evidence } });
  }

  await markTouched(now);
  await closeTouched(now, keeper);

  const due = await marketsWhere(`status=in.(open,touched)&end_ts=lte.${now - SETTLE_DELAY_SECS}`);
  for (const m of due) {
    const samples = await samplesBetween(m.asset, m.open_ts, m.end_ts);
    // Candles only matter if no sample touched; skip the fetch otherwise.
    const quick = resolveMarket({ barrier: m.barrier, direction: m.direction, openTs: m.open_ts, endTs: m.end_ts }, samples, []);
    const candles = quick.status === "YES" ? [] : await candlesBetween(m.asset, m.open_ts, m.end_ts);
    const r = resolveMarket({ barrier: m.barrier, direction: m.direction, openTs: m.open_ts, endTs: m.end_ts }, samples, candles);
    const extreme = samples.length ? (m.direction === "down" ? Math.min(...samples.map((s) => s.price)) : Math.max(...samples.map((s) => s.price))) : null;
    await settle(m, r, client, { sampleCount: samples.length, candleCount: candles.length, windowExtreme: extreme });
  }

  const recent = await marketsWhere(`status=in.(resolved_yes,resolved_no)&end_ts=gt.${now - RECLAIM_LOOKBACK_SECS}`);
  for (const m of recent) {
    await reclaim(m, keeper).catch((e) => console.error(`reclaim ${m.name} failed`, mapAnchorError(e) ?? e));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
