// Server-side snapshot of the live ladder for share images: barriers from
// Supabase, odds from each pool on-chain, spot from the latest Pyth sample.
import { Connection, PublicKey } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { CLUSTER } from "../cluster";
import { latestPrice, recentMarkets } from "../data";
import { fetchMarkets, marketState } from "../pm/pm-amm-helpers";

export interface OddsRow {
  barrier: number;
  direction: "down" | "up";
  movePct: number;
  odds: number | null;
  touched: boolean;
}

export async function oddsSnapshot() {
  const now = Math.floor(Date.now() / 1000);
  const [spot, rows] = await Promise.all([latestPrice("SOL"), recentMarkets(now)]);
  const live = rows.filter((r) => r.asset === "SOL" && r.end_ts > now && r.listed !== false);
  const conn = new Connection(process.env.DEVNET_RPC_URL || CLUSTER.rpc, "confirmed");
  const reader = PmAmmClient.readOnly(conn, CLUSTER.programId, CLUSTER.usdcMint);
  const accts = live.length ? await fetchMarkets(reader, live.map((r) => new PublicKey(r.market_pda))).catch(() => []) : [];
  const out: OddsRow[] = live.map((r, i) => {
    const a = accts[i];
    const st = a ? marketState(a, now) : null;
    return {
      barrier: r.barrier,
      direction: r.direction,
      movePct: spot ? (r.barrier / spot.price - 1) * 100 : 0,
      odds: st ? st.price : null,
      touched: r.status !== "open",
    };
  });
  out.sort((a, b) => b.barrier - a.barrier);
  return { spot: spot?.price ?? null, endTs: live.length ? Math.min(...live.map((r) => r.end_ts)) : null, rows: out };
}
