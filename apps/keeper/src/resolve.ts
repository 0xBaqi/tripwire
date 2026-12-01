// Every run:
//  1. Mark live markets "touched" as soon as a valid Pyth sample hits the
//     barrier, so the web app stops selling cover that has already paid out.
//  2. Resolve expired markets by the rule in docs/RESOLUTION.md, store the
//     evidence, and send resolveMarket on devnet. HELD markets wait for a human.
//
// Manual override for a HELD market (recorded in the evidence):
//   FORCE=<marketPda>:yes|no REASON="..." pnpm resolve
import { PublicKey } from "@solana/web3.js";
import { DEFAULT_RESOLUTION_CONFIG, resolveMarket, type Resolution } from "@tripwire/core";
import { candlesBetween } from "./candles";
import { marketsWhere, samplesBetween, updateMarket, type MarketRow } from "./db";
import { devnetClient } from "./env";

const SETTLE_DELAY_SECS = 120; // let the last samples land before deciding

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

async function settle(m: MarketRow, r: Resolution, client: Awaited<ReturnType<typeof devnetClient>>["client"], extra: object = {}) {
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
  const { client } = await devnetClient();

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
}

main().catch((e) => { console.error(e); process.exit(1); });
