// Index every trade and claim on Tripwire markets from the chain into
// Supabase (`trades`), for the public stats page. Runs after `resolve`.
//
// Each swap is read from token balance changes: the trader's mUSDC and
// YES/NO deltas, and the 2% fee as the DAO's plus the creator's mUSDC gain.
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { devnetClient } from "./env";
import { insertTrades, marketsWhere, tradeSignatures, type TradeRow } from "./db";

/**
 * Tripwire's own wallets: keeper, web gas sponsor and test wallets. Their
 * trades are stored but flagged, so public stats never count our activity.
 * Add more with the INTERNAL_WALLETS repo variable (comma-separated).
 */
const INTERNAL = new Set([
  "HJBsdbcqeEmv5vxcjU4SWJf5EpQCvxwVfkqEHQj3xthe", // gas sponsor
  "E1dP7SoeQ2sCSaUbUyFSjmD5WQn1LrnabaDQtLJWbc4X", // end-to-end test burner, 1 Dec
  "DJMzc3nnV1eELWXRK1ZUzhUtEASuizaJe8FRMgGry76u", // founder's test wallet
  "CCRbJ5hneA2L66Z6yDkYFajRWmBEtfAqwbcUS6rD4bq8", // founder's play wallet
  "5gyTFJ79tzSqcRwvigh31jaDSEu1uv3YDie5JPDimLgE", // founder's phone play wallet
  "Fz8ya7RCk7oa1dVaKzqJ9yab69Fbe5mAieztYUoP32nN", // README screenshot wallet
  "6cgqzEAQHx58rn4nGhXaPjcnZabQwp9EEv66tjkqKDnd", // README demo GIF wallet
  "AG4N7YJaajsDcnNpXypsWCgtNmkJ1NVxVaSvS2G2E8Ai", // demo video wallet (take 1)
  "8TwtiRqhGNaVLr5NjD5ztau8hDosAEBpoheh9gg4mxkX", // demo video wallet (final take)
  "BFVWrmvKJSFyBzRYdFHSgPkBaYEoeHPid5h4DJSB8XTd", // AI review agent's play wallet, 2 Dec
  "pN67iDPGD72KCv1dyJWZbixYUdPNV1zux5wagVftsgq", // founder's play wallet (another browser), 2 Dec
  ...(process.env.INTERNAL_WALLETS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
]);

// Backoff for rate-limited RPC plans.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function withRetry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries - 1 || !/429|Too many requests/i.test(String(e))) throw e;
      await sleep(1000 * 2 ** i);
    }
  }
}

type Delta = Map<string, number>; // `${owner}:${mint}` -> ui amount change

function deltas(tx: ParsedTransactionWithMeta): Delta {
  const d: Delta = new Map();
  const add = (owner: string | undefined, mint: string, amt: number) => {
    if (!owner) return;
    const k = `${owner}:${mint}`;
    d.set(k, (d.get(k) ?? 0) + amt);
  };
  for (const b of tx.meta?.preTokenBalances ?? []) add(b.owner, b.mint, -(b.uiTokenAmount.uiAmount ?? 0));
  for (const b of tx.meta?.postTokenBalances ?? []) add(b.owner, b.mint, b.uiTokenAmount.uiAmount ?? 0);
  return d;
}

export function parseTrade(
  tx: ParsedTransactionWithMeta,
  m: { pda: string; usdcMint: string; yesMint: string; noMint: string; creator: string },
  internal: Set<string>,
): TradeRow | null {
  if (!tx.meta || tx.meta.err || !tx.blockTime) return null;
  const logs = tx.meta.logMessages ?? [];
  const isSwap = logs.some((l) => l === "Program log: Instruction: Swap");
  const isClaim = logs.some((l) => l === "Program log: Instruction: ClaimWinnings");
  if (!isSwap && !isClaim) return null;

  const trader = tx.transaction.message.accountKeys[0]!.pubkey.toBase58();
  const d = deltas(tx);
  const get = (owner: string, mint: string) => d.get(`${owner}:${mint}`) ?? 0;
  const usdc = get(trader, m.usdcMint);
  const yes = get(trader, m.yesMint);
  const no = get(trader, m.noMint);
  const base = { signature: tx.transaction.signatures[0]!, market_pda: m.pda, trader, ts: tx.blockTime, slot: tx.slot, internal: internal.has(trader) };
  const round = (x: number) => Math.round(x * 1e6) / 1e6;

  if (isClaim) {
    if (usdc <= 0) return null;
    return { ...base, kind: "claim", side: yes < 0 ? "yes" : no < 0 ? "no" : null, usdc: round(usdc), shares: round(-(yes + no)), fee: 0 };
  }
  if (usdc === 0) return null; // YES<->NO swap: no USDC leg, no fee, not cover activity
  const fee = Math.max(0, get(PROTOCOL_DAO.toBase58(), m.usdcMint)) + (m.creator === trader ? 0 : Math.max(0, get(m.creator, m.usdcMint)));
  const side = yes !== 0 ? "yes" : no !== 0 ? "no" : null;
  const shares = Math.abs(side === "yes" ? yes : no);
  return usdc < 0
    ? { ...base, kind: "buy", side, usdc: round(-usdc), shares: round(shares), fee: round(fee) }
    : { ...base, kind: "sell", side, usdc: round(usdc), shares: round(shares), fee: round(fee) };
}

async function main() {
  const { keypair, client } = await devnetClient();
  // Transaction history needs an archival node. OrbitFlare's devnet endpoint
  // refuses getSignaturesForAddress ("Transaction history is not available"),
  // so history is read from the public devnet RPC. Read-only, nothing signed.
  const conn = new Connection(process.env.HISTORY_RPC_URL || "https://api.devnet.solana.com", "confirmed");
  const internal = new Set([...INTERNAL, keypair.publicKey.toBase58()]);
  const now = Math.floor(Date.now() / 1000);
  const markets = await marketsWhere(`end_ts=gte.${now - 4 * 86_400}`);
  let total = 0;

  for (const row of markets) {
    const pda = new PublicKey(row.market_pda);
    const acct = await client.fetchMarket(pda);
    if (!acct) continue;
    const meta = {
      pda: row.market_pda,
      usdcMint: client.collateralMint.toBase58(),
      yesMint: acct.yesMint.toBase58(),
      noMint: acct.noMint.toBase58(),
      creator: acct.authority.toBase58(),
    };
    const known = await tradeSignatures(row.market_pda);
    const sigs = (await conn.getSignaturesForAddress(pda, { limit: 1000 }, "confirmed"))
      .filter((s) => !s.err && !known.has(s.signature))
      .map((s) => s.signature);

    const rows: TradeRow[] = [];
    // One transaction per call: batched JSON-RPC is often refused on free plans.
    for (const sig of sigs) {
      const tx = await withRetry(() => conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
      const t = tx && parseTrade(tx, meta, internal);
      if (t) rows.push(t);
      await sleep(150);
    }
    if (rows.length) await insertTrades(rows);
    total += rows.length;
    if (rows.length) console.log(`${row.name}: +${rows.length} trades`);
  }
  console.log(`indexed ${total} new trades across ${markets.length} markets`);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
