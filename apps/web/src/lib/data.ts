// Public reads from Supabase (anon key, RLS allows select only).
import type { Asset } from "@tripwire/core";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ltaobtiyijqcmqivkmcm.supabase.co";
// Publishable key: safe in the browser, RLS limits it to reads.
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_MOdssRXgNtgn7zkeQklAIA_syf3od4O";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${URL}/rest/v1/${path}`, { headers: { apikey: KEY }, cache: "no-store" });
  if (!res.ok) throw new Error(`supabase ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

export interface MarketRow {
  market_pda: string;
  name: string;
  asset: Asset;
  barrier: number;
  direction: "down" | "up";
  open_ts: number;
  end_ts: number;
  reference_price: number;
  sigma: number;
  initial_price_bps: number;
  create_sig: string;
  status: "open" | "touched" | "held" | "resolved_yes" | "resolved_no";
  touch_price: number | null;
  touch_ts: number | null;
  resolve_sig: string | null;
  listed: boolean;
}

export interface Sample {
  asset: Asset;
  ts: number;
  price: number;
  conf: number;
}

/** Markets still live or resolved in the last 3 days (claims stay visible). */
export function recentMarkets(nowSecs: number, days = 3): Promise<MarketRow[]> {
  return get(`markets?select=*&end_ts=gte.${nowSecs - days * 86_400}&order=end_ts.desc,barrier.desc`);
}

export async function latestPrice(asset: Asset): Promise<Sample | null> {
  const rows = await get<Sample[]>(`price_samples?select=asset,ts,price,conf&asset=eq.${asset}&order=ts.desc&limit=1`);
  return rows[0] ?? null;
}

/**
 * Lowest Pyth sample since `fromTs`. The keeper marks touches every 10 min;
 * the app checks this itself so it stops selling cover the minute a barrier
 * is hit, not up to 10 minutes later.
 */
export async function lowSince(asset: Asset, fromTs: number): Promise<Sample | null> {
  const rows = await get<Sample[]>(
    `price_samples?select=asset,ts,price,conf&asset=eq.${asset}&ts=gte.${fromTs}&order=price.asc&limit=1`,
  );
  return rows[0] ?? null;
}

export interface TradeStats {
  traders: number;
  cover_buys: number;
  trades: number;
  volume_usdc: number;
  fees_usdc: number;
  paid_out_usdc: number;
  last_trade_ts: number | null;
}

export interface Trade {
  signature: string;
  market_pda: string;
  kind: "buy" | "sell" | "claim";
  side: "yes" | "no" | null;
  trader: string;
  usdc: number;
  shares: number;
  fee: number;
  ts: number;
  internal: boolean;
}

export async function tradeStats(): Promise<TradeStats> {
  const rows = await get<TradeStats[]>("trade_stats?select=*");
  return rows[0]!;
}

/** Newest trades. Outside traders only unless `withInternal` (then ours are flagged `internal`). */
export function recentTrades(limit = 50, withInternal = false): Promise<Trade[]> {
  return get(`trades?select=*${withInternal ? "" : "&internal=eq.false"}&order=ts.desc&limit=${limit}`);
}

/** Every claim (ours included) on these markets: the payout leg of settlement. */
export function claimsOn(pdas: string[]): Promise<Trade[]> {
  if (!pdas.length) return Promise.resolve([]);
  return get(`trades?select=*&kind=eq.claim&market_pda=in.(${pdas.join(",")})&order=ts.asc`);
}

export async function internalTradeCount(): Promise<number> {
  const rows = await get<{ signature: string }[]>("trades?select=signature&internal=eq.true");
  return rows.length;
}

export interface EvidenceRow extends MarketRow {
  evidence: {
    rule: string;
    decision: { status: string; touchPrice?: number; touchTs?: number; windowMin?: number; reason?: string };
    decidedAt: string;
    sampleCount?: number;
    candleCount?: number;
    windowExtreme?: number | null;
    manualOverride?: { reason: string };
  } | null;
  resolved_at: string | null;
}

export function evidenceMarkets(sinceTs: number): Promise<EvidenceRow[]> {
  return get(`markets?select=*&end_ts=gte.${sinceTs}&order=end_ts.desc,direction.asc,barrier.desc`);
}

/** Lowest or highest Pyth sample in [fromTs, toTs]. */
export async function extremeBetween(asset: Asset, fromTs: number, toTs: number, dir: "down" | "up"): Promise<Sample | null> {
  const rows = await get<Sample[]>(
    `price_samples?select=asset,ts,price,conf&asset=eq.${asset}&ts=gte.${fromTs}&ts=lte.${toTs}&order=price.${dir === "down" ? "asc" : "desc"}&limit=1`,
  );
  return rows[0] ?? null;
}

export async function sampleCount(asset: Asset, fromTs: number, toTs: number): Promise<number> {
  const res = await fetch(`${URL}/rest/v1/price_samples?select=ts&asset=eq.${asset}&ts=gte.${fromTs}&ts=lte.${toTs}`, {
    headers: { apikey: KEY, prefer: "count=exact", range: "0-0" },
    cache: "no-store",
  });
  const total = res.headers.get("content-range")?.split("/")[1];
  return total ? Number(total) : 0;
}

/** Recent Pyth samples for the chart (newest 1,000, about 16 hours), oldest first. */
export async function priceHistory(asset: Asset, fromTs: number): Promise<{ ts: number; price: number }[]> {
  const rows = await get<{ ts: number; price: number }[]>(
    `price_samples?select=ts,price&asset=eq.${asset}&ts=gte.${fromTs}&order=ts.desc&limit=1000`,
  );
  return rows.reverse();
}

/** Markets by address, any age (for a wallet's history after its markets leave the ladder). */
export function marketsByPda(pdas: string[]): Promise<MarketRow[]> {
  if (!pdas.length) return Promise.resolve([]);
  return get(`markets?select=*&market_pda=in.(${pdas.join(",")})`);
}

export function tradesBy(trader: string): Promise<Trade[]> {
  return get(`trades?select=*&trader=eq.${trader}&order=ts.desc&limit=200`);
}

export interface BarrierRequest {
  id: number;
  created_at: string;
  direction: "down" | "up";
  barrier: number;
  spot: number;
  status: "pending" | "listed" | "merged" | "skipped";
  market_pda: string | null;
  note: string | null;
}

/** Ask for a barrier in the next daily ladder. RLS only allows pending rows. */
export async function requestBarrier(r: { direction: "down" | "up"; barrier: number; spot: number; wallet: string | null }): Promise<void> {
  const res = await fetch(`${URL}/rest/v1/barrier_requests`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify(r),
  });
  if (!res.ok) throw new Error(`request failed (${res.status})`);
}

/** Requests from the last two days, newest first. */
export function recentRequests(): Promise<BarrierRequest[]> {
  const since = new Date(Date.now() - 2 * 86400_000).toISOString();
  return get(`barrier_requests?select=id,created_at,direction,barrier,spot,status,market_pda,note&created_at=gte.${since}&order=created_at.desc&limit=100`);
}
